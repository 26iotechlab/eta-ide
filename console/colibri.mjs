// Colibri engine adapter (https://github.com/JustVugg/colibri, Apache-2.0, v2.1.0). It runs big Mixture-of-Experts
// models on small PCs by keeping the always-used part in memory and streaming the experts from disk with a cache.
// Eta runs it as a local server (127.0.0.1 only) and talks to it like any OpenAI-style server.
// Measured on the dev PC (8.3 GB memory, RTX 3060 12 GB, Qwen3.8-35B-A3B IQ3_M 16.3 GB file, 2026-11-09):
//   processor only 2.4 to 3.4 words/s, with the card through Vulkan 15 words/s. llama.cpp (mmap) gave 1.7 on the same model.
import { spawn, spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Python 3 is needed only for Colibri's launcher/gateway script (the engines are plain programs).
// UPGRADE E1 (2026-11-13): the installer now ships its own small Python (console/python/python.exe, the Windows
// "embeddable" package), so a PC without Python no longer fails on the first start. Order: ETA_PYTHON (a choice made by
// the user) -> the bundled Python -> any Python already on the PC. Pure function, tested in test-python.mjs.
export function pythonCandidates(env = process.env, bundled = path.join(HERE, "python", "python.exe"), exists = fs.existsSync) {
  if (env.ETA_PYTHON) return [[env.ETA_PYTHON, []]];
  const list = [];
  if (exists(bundled)) list.push([bundled, []]);
  list.push(["python", []], ["python3", []], ["py", ["-3"]]);
  return list;
}
export function findPython() {
  const tries = pythonCandidates();
  for (const [cmd, pre] of tries) {
    try { const r = spawnSync(cmd, [...pre, "-I", "-c", "import sys; print(sys.version_info[0])"], { encoding: "utf8", timeout: 8000, windowsHide: true }); if (r.status === 0 && String(r.stdout).trim() === "3") return { cmd, pre }; } catch {}
  }
  return null;
}

// ---------- processors without AVX2 (2026-12-09) ----------
// The engine is built for x86-64-v3 (AVX2 + FMA + BMI2 + MOVBE). On an older or cheap processor (many Celeron/Pentium
// laptops, Intel before 2013) that program cannot start at all. Eta ships a second build, qwen36-compat(.exe), made for
// x86-64-v2 (about 2009 and newer), and picks it ONLY when the processor clearly lacks AVX2. Unknown = the normal build.
// ETA_ENGINE_COMPAT=1 forces the compat build, =0 forbids it.
export function lacksV3(cpuinfoFlags) { // pure: the "flags" text of /proc/cpuinfo -> true / false / null (unknown)
  const f = String(cpuinfoFlags || "").toLowerCase().split(/\s+/);
  if (f.length < 5) return null;
  return !["avx2", "fma", "bmi2", "movbe"].every((x) => f.includes(x));
}
let _avx2 = undefined;
export function cpuHasAvx2() { // true / false / null (could not tell); asked once per process
  if (_avx2 !== undefined) return _avx2;
  _avx2 = null;
  try {
    if (process.arch !== "x64") return _avx2;
    if (process.platform === "linux") {
      const m = fs.readFileSync("/proc/cpuinfo", "utf8").match(/^flags\s*:\s*(.*)$/m); const l = m ? lacksV3(m[1]) : null;
      if (l !== null) _avx2 = !l;
    } else if (process.platform === "win32") { // kernel32 IsProcessorFeaturePresent(40 = PF_AVX2_INSTRUCTIONS_AVAILABLE)
      const ps = "Add-Type -Name P -Namespace EtaCpu -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern bool IsProcessorFeaturePresent(int f);'; [EtaCpu.P]::IsProcessorFeaturePresent(40)";
      const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")], { encoding: "utf8", timeout: 20000, windowsHide: true });
      const t = String(r.stdout || "").trim();
      if (t === "True") _avx2 = true; else if (t === "False") _avx2 = false;
    }
  } catch {}
  return _avx2;
}
export function compatEnginePath(dir, hasAvx2 = cpuHasAvx2(), env = process.env, exists = fs.existsSync) {
  const p = path.join(dir, process.platform === "win32" ? "qwen36-compat.exe" : "qwen36-compat");
  if (env.ETA_ENGINE_COMPAT === "0") return null;
  if (env.ETA_ENGINE_COMPAT !== "1" && hasAvx2 !== false) return null;
  return exists(p) ? p : null;
}

export function findColibri() {
  const dir = process.env.ETA_ENGINE_DIR || process.env.ETA_COLIBRI_DIR || [path.join(HERE, "engine"), path.join(HERE, "colibri")].find((d) => fs.existsSync(path.join(d, "coli"))) || path.join(HERE, "engine");
  if (!fs.existsSync(path.join(dir, "coli")) || !fs.existsSync(path.join(dir, "qwen36.exe")) && !fs.existsSync(path.join(dir, "qwen36"))) return null;
  const py = findPython(); if (!py) return { dir, python: null };
  return { dir, python: py };
}

// Memory plan from the PC. ram = what Colibri may use; cap = expert slots per layer (256 experts per layer in the Qwen 35B model).
// Measured on 8.3 GB: cap 32 and 48 gave 2.4 words/s, cap 64 ran out of memory and fell to 0.6. So stay low on small PCs.
// A built-in graphics chip (AMD Radeon 780M, "Radeon(TM) Graphics", Vega 8) reports memory that Windows set aside from normal
// memory. It is NOT a graphics card: count it as 0 so the screen never promises card speed. The first start still tests the chip.
export function isIntegratedGpu(gpu) {
  const n = String(gpu?.name || "");
  if (gpu?.vendor === "amd") return /radeon\(tm\)\s*graphics|radeon graphics|vega\s*\d+|\b\d{3}m\b/i.test(n) && !/\brx\b|radeon pro/i.test(n);
  return false;
}
export function cardVramGB(hw) {
  return hw?.gpu && ["nvidia", "amd"].includes(hw.gpu.vendor) && !isIntegratedGpu(hw.gpu) ? (hw.gpu.vramGB || 0) : 0;
}
// OPT-IN speed experiment (2026-12-07). ETA_COLI_RAM_GB changes how much memory Colibri may use: a number of GB (3 or more), or "auto"
// (0: the engine's own plan, 88% of the memory that is FREE when it starts). Not set = the plan below, unchanged.
// Why it exists: in the real run 06:28 the free memory fell to 3 MB while the model gave about 4 tokens per second (the stored best case
// is 22.7), and this plan is sized from the TOTAL memory, not from the free memory. A speed experiment needs a way to try a smaller
// plan without editing code. Returns null (no override), 0 (auto) or a whole number of GB. A bad value is ignored.
export function colibriRamOverride(raw = process.env.ETA_COLI_RAM_GB) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s === "auto" || s === "0") return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 3 ? Math.floor(n) : null;
}
export function colibriPlan(hw) {
  const ramGB = hw?.ramGB || 8;
  const vram = cardVramGB(hw);
  // kvSlots: each conversation (hashed from its system + first user message) keeps its own saved prompt state, so the agent's
  //   growing work loop re-reads only the new part. With one slot, the agent's other calls overwrote it (measured: no reuse).
  //   This model can only resume a prompt that CONTINUES the saved one (875 words: 32 s fresh, 4-5 s continued).
  // route: prefer experts already in memory when the router's choice is close (CACHE_ROUTE=1). Measured without a card:
  //   edit task 121-126 s down to 94 s, same answer. It can change answers a little, so only where the disk is the slow part.
  // gpuAny: any graphics chip Vulkan may use, also a built-in one (Intel, AMD iGPU). Colibri's own numbers: Radeon 780M
  //   iGPU 10-11 words/s with Vulkan against 6 on the processor. Not measured by us, so the Host measures both once and keeps the faster.
  // route is on everywhere: on this PC the card never held the experts (they ran on the processor), so the disk is the slow part there too.
  const gpuAny = !!(hw?.gpu && ["nvidia", "amd", "intel"].includes(hw.gpu.vendor));
  let ram = Math.max(3, Math.floor(ramGB - 1.5));
  const ov = colibriRamOverride(); // OPT-IN only (see above); null when not set
  if (ov !== null) ram = ov === 0 ? 0 : Math.min(ov, Math.max(3, Math.floor(ramGB)));
  return { ram, cap: ramGB <= 9 ? 32 : ramGB <= 16 ? 64 : 128, vulkan: vram >= 6, ctx: 16384,
    kvSlots: 1, route: true, gpuAny };
  // kvSlots stays 1 for now: with 3 slots the card could not hold the experts ("expert batch: scratch failed", 2.6 words/s
  // instead of 15), and the agent still got no reuse because its calls are different prompts, not one growing conversation.
}

// Make a Colibri model folder from a GGUF file. Nothing is copied: Colibri reads the GGUF in place.
export function colibriImport(c, gguf, outDir) {
  if (fs.existsSync(path.join(outDir, "config.json"))) return { ok: true, already: true };
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  const r = spawnSync(c.python.cmd, [...c.python.pre, "-I", "coli", "import", "--out", outDir, "--mode", "link", gguf], { cwd: c.dir, encoding: "utf8", timeout: 180000, windowsHide: true });
  if (r.status !== 0 || !fs.existsSync(path.join(outDir, "config.json"))) throw new Error("Eta Engine could not read this model file. " + String(r.stderr || r.stdout || "").trim().slice(-200));
  return { ok: true };
}

// PACKED FORMAT (measured 2026-11-14, reports\sim\SUMMARY-20261114.md): "coli import --mode copy" writes one standalone file
// with every expert in one aligned piece (one read each). Card off, 8 GB profile, 2 of 2 alternating rounds: prompt reading
// ~30% faster (35 s -> 24 s), answers ~30% faster (1.6 -> 2.1 words/s). The packed folder runs without the original GGUF.
// Runs WITHOUT blocking (a 15 GB copy took 0.8 min here; slower disks take longer), into "<out>.tmp", renamed only when
// complete, so a crash never leaves a half-written model. Resolves { ok, error }. Never throws.
export const PACKED_MARK = "eta-packed.json";
export function packedReady(outDir) {
  try { const mk = JSON.parse(fs.readFileSync(path.join(outDir, PACKED_MARK), "utf8")); return !!(mk && mk.bytes > 0 && fs.statSync(path.join(outDir, mk.file)).size === mk.bytes && fs.existsSync(path.join(outDir, "config.json"))); } catch { return false; }
}
export function colibriPack(c, gguf, outDir, timeoutMs = 3600000) {
  return new Promise((resolve) => {
    const tmp = outDir + ".tmp";
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    let err = "", done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    const p = spawn(c.python.cmd, [...c.python.pre, "-I", "coli", "import", "--out", tmp, "--mode", "copy", gguf], { cwd: c.dir, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    p.stderr?.on("data", (d) => { err = (err + String(d)).slice(-400); });
    const timer = setTimeout(() => { try { if (process.platform === "win32") spawnSync("taskkill", ["/F", "/T", "/PID", String(p.pid)], { stdio: "ignore", windowsHide: true }); else p.kill("SIGKILL"); } catch {} finish({ ok: false, error: "packing took too long" }); }, timeoutMs);
    p.on("error", (e) => finish({ ok: false, error: String(e.message || e) }));
    p.on("exit", (code) => {
      if (done) return;
      try {
        const g = JSON.parse(fs.readFileSync(path.join(tmp, "gguf.json"), "utf8"));
        const file = g.gguf; const bytes = fs.statSync(path.join(tmp, file)).size;
        if (code !== 0 || g.mode !== "copy" || !(bytes > 0) || !fs.existsSync(path.join(tmp, "config.json"))) throw new Error("import exit " + code + " " + err.trim().slice(-200));
        fs.writeFileSync(path.join(tmp, PACKED_MARK), JSON.stringify({ file, bytes, source: path.basename(gguf), at: new Date().toISOString() }));
        try { fs.rmSync(outDir, { recursive: true, force: true }); } catch {}
        fs.renameSync(tmp, outDir);
        finish({ ok: true });
      } catch (e) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} finish({ ok: false, error: String(e.message || e) }); }
    });
  });
}

export function colibriArgs(modelDir, port, plan) {
  return ["-I", "coli", "serve", "--model", modelDir, "--ram", String(plan.ram), "--cap", String(plan.cap), "--ctx", String(plan.ctx || 16384),
    "--gpu", "none", "--host", "127.0.0.1", "--port", String(port), "--no-think", "--model-id", "eta-engine",
    // security audit: the engine's default browser allow-list includes common dev ports (5173, 8000), so any dev web page
    // could use the model. Eta calls it from Node (no browser), so allow no browser origin at all.
    "--cors-origin", "http://127.0.0.1:1", "--kv-slots", String(plan.kvSlots || 1)];
}

// 2026-12-07 (run 4): the engine can start with the graphics card NOT holding the experts ("vkAllocateMemory failed: -2",
// "expert batch: scratch of 4.2 MiB failed", "no expert batch on this device ... the experts stay on the CPU"). The model then
// runs about 5 times slower (3 to 4 tokens per second measured, instead of about 20) and nobody was told. This reads the engine's
// own output and returns a plain sentence for the user, or "" when the output shows no such failure.
export function engineTierNote(text) {
  const t = String(text || "");
  if (!/no expert batch on this device|the experts stay on the CPU|expert batch: scratch of [0-9.]+ MiB failed/i.test(t)) return "";
  return "The graphics card is not holding the model's experts this time, so the model runs on the processor and is much slower (measured 3 to 4 tokens per second instead of about 20). A likely cause is another program holding graphics memory, for example a browser; this is not confirmed. Closing other programs and restarting the model may bring the speed back.";
}

export async function launchColibri(c, modelDir, port, plan, emit = () => {}, readyMs = 240000) {
  const env = { ...process.env, COLI_VULKAN: plan.vulkan ? "1" : "0" };
  if (plan.route) env.CACHE_ROUTE = "1";
  // Cards without Resizable BAR: Colibri's window probe used up the small mapped window, so the expert tier failed
  // ("expert batch: scratch of 4.2 MiB failed") and all experts ran on the processor. Skipping the probe fixed it on the
  // RTX 3060: 57 of 64 expert slots on the card, edit task 22 s instead of 85-110 s (2026-11-09).
  if (plan.vulkan && !process.env.COLI_VK_WINDOW_PROBE_MB) env.COLI_VK_WINDOW_PROBE_MB = "0";
  if (process.env.ETA_COLI_LOG) { env.COLI_PREFIX_LOG = "1"; }
  const compat = compatEnginePath(c.dir); // processor without AVX2: the engine build that can run on it
  if (compat && !process.env.COLI_ENGINE) { env.COLI_ENGINE = compat; emit("this processor has no AVX2, so Eta uses the engine built for older processors (it is slower, but it runs)"); }
  else if (cpuHasAvx2() === false && !compat) emit("this processor has no AVX2 and the engine built for older processors is missing: the engine may not start");
  delete env.ELECTRON_RUN_AS_NODE;
  emit(`starting Eta Engine on :${port} (ram ${plan.ram ? plan.ram + " GB" : "auto"}, ${plan.cap} experts per layer, graphics card ${plan.vulkan ? "on" : "off"})…`);
  const proc = spawn(c.python.cmd, [...c.python.pre, ...colibriArgs(modelDir, port, plan)], { cwd: c.dir, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let tail = "", scan = "", tierNote = ""; const keep = (d) => { tail = (tail + String(d)).slice(-1500); if (!tierNote) { scan = (scan + String(d)).slice(-800); tierNote = engineTierNote(scan); if (tierNote) { try { emit("WARNING: " + tierNote); } catch {} } } if (process.env.ETA_COLI_LOG) try { fs.appendFileSync(process.env.ETA_COLI_LOG, d); } catch {} };
  proc.stdout?.on("data", keep); proc.stderr?.on("data", keep);
  const stop = () => { try { if (process.platform === "win32") spawnSync("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore", windowsHide: true }); else proc.kill(); } catch {} };
  const t0 = Date.now();
  while (Date.now() - t0 < readyMs) {
    if (proc.exitCode != null || proc.signalCode != null) throw new Error("Eta Engine exited early. " + tail.trim().slice(-200));
    try {
      const h = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      if (h.ok) {
        let apiModel = "";
        try { const j = await (await fetch(`http://127.0.0.1:${port}/v1/models`, { signal: AbortSignal.timeout(4000) })).json(); apiModel = j.data?.[0]?.id || ""; } catch {}
        emit(`Eta Engine ready on :${port}`); return { proc, port, apiModel, stop, tierNote: () => tierNote };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1500));
  }
  stop(); throw new Error("Eta Engine did not become ready in time. " + tail.trim().slice(-200));
}

// Speed test: two short answers; the first one warms the cache, so the second one is the honest number.
export async function measureColibriTokPerSec(port, model, opts = {}) {
  let last = { tokPerSec: 0, tokens: 0 };
  for (let i = 0; i < 2; i++) {
    const t0 = Date.now();
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(opts.timeoutMs || 240000),
      body: JSON.stringify({ model, max_tokens: opts.maxTokens || 48, temperature: 0, messages: [{ role: "user", content: "Write a Python function is_prime(n). Only the code." }] }) });
    const j = await r.json(); const n = j.usage?.completion_tokens || 0; const dt = (Date.now() - t0) / 1000;
    last = { tokPerSec: +(n / Math.max(dt, 0.001)).toFixed(2), tokens: n, seconds: +dt.toFixed(1) };
  }
  return last;
}
