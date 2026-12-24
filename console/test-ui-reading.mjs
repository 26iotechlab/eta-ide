// Test: the 1.3.0 reading layer of the panel: text size, contrast, live drawing, following new output, small motion (2026-12-24).
// NO model, NO GPU, NO internet. Own engine on port 8894 with a temp home folder, one headless browser.
import fs from "fs"; import os from "os"; import path from "path"; import { spawn } from "child_process"; import { fileURLToPath } from "url";
import { createRequire } from "module";
const here = path.dirname(fileURLToPath(import.meta.url)), pw = createRequire(import.meta.url)("playwright-core");
let pass = 0, fail = 0; const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + JSON.stringify(g)?.slice(0, 600) + ")"}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "eta-read-")), PORT = "8894", BASE = "http://127.0.0.1:" + PORT;
const child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT, USERPROFILE: T, HOME: T, ETA_TOKEN: "", ETA_MODELS_DIR: path.join(T, "models") }, stdio: "ignore", windowsHide: true });
const exe = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((x) => fs.existsSync(x));
let br = null;
try {
  if (!exe) { console.log("SKIPPED: no Chrome or Edge found"); process.exitCode = 0; throw new Error("skip"); }
  let up = false; for (let i = 0; i < 80 && !up; i++) { await sleep(250); up = await fetch(BASE + "/api/health").then((r) => r.ok, () => false); }
  ok(up, "the engine started without a model");
  br = await pw.chromium.launch({ executablePath: exe, headless: true });
  const open = async (o = {}) => { const ctx = await br.newContext({ viewport: { width: o.w || 440, height: 800 }, reducedMotion: o.reduced ? "reduce" : "no-preference" }); const pg = await ctx.newPage(); pg.errs = []; pg.on("pageerror", (e) => pg.errs.push(String(e))); pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) pg.errs.push(m.text()); });
    await pg.goto(BASE + "/?embed=1", { waitUntil: "load" }); await pg.waitForFunction(() => typeof tmeter === "function"); await pg.waitForTimeout(400);
    await pg.addStyleTag({ content: "html.embed #right.disconnected #chatlog{display:block!important} html.embed #right.disconnected #chatin{display:flex!important} html.embed #right.disconnected #connect{display:none!important}" });
    await pg.evaluate(() => { window.send = (o) => sse.onmessage({ data: JSON.stringify(o) }); window.cur = () => chats.get(undefined); window.frames2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60)))); }); return pg; };
  const pg = await open();

  // ---- live answer: the page must end up the same as drawing the whole answer once
  const live = await pg.evaluate(async () => {
    const F = "```", texts = [
      "One line.\n\n## Head\n\n- a\n- b\n\n1. x\n2. y\n\nText with `code` and **bold** src/a.py:12 end.",
      "Before\n" + F + "py\nif x:\n\n    y()\n\n- not a list\n" + F + "\nafter\n\n" + F + "\nopen box\n\nstill inside",
      "தமிழ் எழுத்து\n\n中文 😀 text\n\n\n\n<img src=x onerror=window.__xss=1>\n\n* star\n* two\n\nend\n", "\n\n\n", "a", "x\r\n\r\ny\r\n- l\r\n"];
    const bad = []; let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    for (const t of texts) for (let k = 0; k < 6; k++) {
      send({ type: "chatStart" }); const b = cur(); let i = 0;
      while (i < t.length) { const n = 1 + rnd(9); send({ type: "chatDelta", delta: t.slice(i, i + n) }); i += n; chatPaint(cur()); const w = document.createElement("div"); w.innerHTML = mdBlock(noEmoji(t.slice(0, i))); if (w.textContent !== b.textContent.replace(/Copy/g, "")) { bad.push(["mid", t.slice(0, i), b.textContent]); break; } }
      send({ type: "chatEnd" }); const ref = chatMsg("eta", t); if (ref.innerHTML !== b.innerHTML) bad.push(["end", ref.innerHTML, b.innerHTML]); if (b.classList.contains("live")) bad.push("caret stays");
    }
    return { bad: bad.slice(0, 2), xss: !!window.__xss };
  });
  ok(live.bad.length === 0, "a live answer shows the same as the finished answer, for 36 random ways of cutting the text", live.bad);
  ok(!live.xss, "HTML in an answer stays text while it is being written");
  const keep = await pg.evaluate(async () => { send({ type: "chatStart" }); send({ type: "chatDelta", delta: "First part.\n\nSecond" }); chatPaint(cur()); const p = cur().querySelector("p"); for (let i = 0; i < 20; i++) { send({ type: "chatDelta", delta: " word" }); chatPaint(cur()); } const same = p.isConnected && p === cur().querySelector("p"); send({ type: "chatEnd" }); return same; });
  ok(keep, "finished parts are not drawn again while the answer grows");
  const th = await pg.evaluate(async () => { send({ type: "chatStart" }); const b = cur(), t = b.textContent, mv = getComputedStyle(b.querySelector(".act .eta-logo")).animationName; send({ type: "chatDelta", delta: "Hi" }); await new Promise((r) => setTimeout(r, 80)); const after = b.textContent, caret = getComputedStyle(b.querySelector("p"), "::after").animationName; send({ type: "chatEnd" }); send({ type: "chatStart" }); const c = cur(); send({ type: "chatEnd" }); return { t, mv, after, caret, end: getComputedStyle(b.querySelector("p"), "::after").content, empty: c.textContent }; });
  ok(th.t === "Thinking" && th.mv === "eta-breathe", "before the first word the answer shows Thinking, with motion", th);
  ok(th.after === "Hi" && th.caret === "eta-caret" && th.end === "none", "a caret shows while the text is written, and goes away at the end", th);
  ok(th.empty === "", "an answer without text does not stay on Thinking", th.empty);
  const gen = await pg.evaluate(async () => { runs.g = { id: "g", started: Date.now(), files: [] }; taskCard("g"); send({ type: "start", runId: "g", ts: Date.now() }); let all = ""; for (let i = 0; i < 400; i++) { const d = i % 7 ? "ab<" + i : "\n"; all += d; send({ type: "gen", runId: "g", file: "a.py", delta: d }); } await frames2(); const pre = document.querySelector(".livecode"); const r = { same: pre.textContent === all, nodes: pre.childNodes.length }; send({ type: "gen", runId: "g", file: "a.py", delta: "late" }); send({ type: "filewrite", runId: "g", file: "a.py", content: "x", lines: 1 }); await frames2(); r.gone = !document.querySelector(".livecode"); return r; });
  ok(gen.same && gen.nodes < 20, "400 pieces of live code: every character is there, drawn in a few steps", gen); ok(gen.gone, "the live code box goes away when the file is written");

  // ---- status mark follows what Eta does
  const ph = await pg.evaluate(() => { const f = document.querySelector("#chatlog .wst"), g = () => f.dataset.ph, o = {}; liveMeter({ phase: "reading" }); o.r = g(); liveMeter({ phase: "writing", perSec: 9, written: 5 }); o.w = g(); liveMeter({ phase: "waiting" }); o.o = g(); liveMeter({ phase: "" }); send({ type: "tool", runId: "g", name: "read_file", args: { path: "a" }, callId: "q" }); paintLive("g"); o.t = g(); const a = f.querySelector(".act"); liveMeter({ phase: "writing" }); o.same = a === f.querySelector(".act"); return o; });
  ok(ph.r === "think" && ph.w === "write" && ph.o === "wait" && ph.t === "work" && ph.same, "the status mark has its own look for thinking, writing, working and waiting", ph);

  // ---- follow new output until the user scrolls up
  const fo = await pg.evaluate(async () => { const l = document.getElementById("chatlog"), near = () => l.scrollHeight - l.scrollTop - l.clientHeight <= 60, j = () => { const b = document.getElementById("jumpbtn"); return !!b && getComputedStyle(b).display !== "none"; }, o = {}; toBottom(); await frames2();
    send({ type: "filewrite", runId: "g", file: "big.py", content: Array(40).fill("line").join("\n"), lines: 40 }); send({ type: "narration", runId: "g", text: "next" }); await frames2(); o.follows = near() && !j(); l.scrollTop = 0; send({ type: "narration", runId: "g", text: "more" }); await frames2(); o.stays = l.scrollTop < 5 && j(); toBottom(); send({ type: "narration", runId: "g", text: "again" }); await frames2(); o.back = near() && !j(); return o; });
  ok(fo.follows, "a tall block does not stop the panel from following (BUG-036)", fo); ok(fo.stays, "after the user scrolls up, the panel stays there and offers the jump button", fo); ok(fo.back, "at the end again, it follows again", fo);

  // ---- the reader's own scrolling and clicks win (BUG-040): real mouse wheel, small steps like a touchpad, while code is written
  const box = await pg.evaluate(() => { const r = document.getElementById("chatlog").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 40 }; }); await pg.mouse.move(box.x, box.y);
  const gap = () => pg.evaluate(() => { const l = document.getElementById("chatlog"); return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight); });
  await pg.evaluate(() => { toBottom(); window._iv = setInterval(() => send({ type: "gen", runId: "g", file: "s.py", delta: "y = 2\n" }), 15); }); await pg.waitForTimeout(200);
  for (let i = 0; i < 12; i++) { await pg.mouse.wheel(0, -30); await pg.waitForTimeout(30); } await pg.waitForTimeout(300); const up1 = await gap();
  await pg.mouse.wheel(0, 5000); await pg.waitForTimeout(400); const dn = await gap(); await pg.evaluate(() => clearInterval(window._iv));
  ok(up1 >= 300, "slow scrolling up works while code is written", up1); ok(dn <= 2, "scrolled back to the end, it follows again", dn);
  const opn = await pg.evaluate(async () => { const o = {}, l = document.getElementById("chatlog"), Y = (b) => Math.round(b.getBoundingClientRect().top);
    runs.d = { id: "d", started: Date.now(), files: [] }; taskCard("d"); send({ type: "start", runId: "d" }); for (let i = 0; i < 40; i++) { send({ type: "tool", runId: "d", name: "read_file", args: { path: "f" + i }, callId: "c" + i }); send({ type: "toolResult", runId: "d", name: "read_file", result: "x", callId: "c" + i, ms: 1, ok: true, summary: "x" }); }
    const b = cards.d.querySelector(".wdet"); if (/^Hide/.test(b.textContent)) b.click(); toBottom(); await frames2(); let y = Y(b); b.click(); await frames2(); o.details = Math.abs(Y(b) - y); o.label = b.textContent;
    send({ type: "done", runId: "d", canRevert: true }); toBottom(); await frames2(); const of = window.fetch; window.fetch = (u, x) => String(u).startsWith("/api/run-changes") ? new Promise((r) => setTimeout(() => r({ json: async () => ({ ok: true, files: Array.from({ length: 30 }, (_, i) => ({ file: "f" + i + ".py", status: "added", hunks: [] })) }) }), 150)) : of(u, x);
    const w = cards.d.querySelector(".wrv") || document.querySelector(".wrv"); y = Y(w); w.click(); await new Promise((r) => setTimeout(r, 450)); o.review = Math.abs(Y(w) - y); o.grew = l.scrollHeight - l.scrollTop - l.clientHeight > 60; window.fetch = of; toBottom(); return o; });
  ok(opn.details <= 2, "Show details at the end does not scroll the view away", opn); ok(opn.review <= 2 && opn.grew, "Review changes opens below the button and the view stays", opn);
  // ---- nothing looks busy after the end (BUG-041), two answers at once stay apart (BUG-042)
  const stp = await pg.evaluate(async () => { const o = {}; for (const t of ["cancelled", "error", "done"]) { const id = "z" + t; runs[id] = { id, started: Date.now(), files: [] }; taskCard(id); send({ type: "start", runId: id }); send({ type: "gen", runId: id, file: "q.py", delta: "abc" }); send({ type: t, runId: id, text: "x" }); await frames2(); const c = cards[id]; o[t] = { spin: c.querySelectorAll(".gen .spin").length, text: c.querySelector(".livecode")?.textContent, run: c.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && a.effect.getTiming().iterations === Infinity).length }; } return o; });
  ok(Object.values(stp).every((x) => x.spin === 0 && x.run === 0 && x.text === "abc"), "after stop, problem or done no card keeps moving, and its text stays", stp);
  const two = await pg.evaluate(async () => { send({ type: "chatStart", cid: "a" }); send({ type: "chatStart", cid: "b" }); const a = chats.get("a"), b = chats.get("b"); for (const x of ["1", "2", "3"]) { send({ type: "chatDelta", cid: "a", delta: "A" + x }); send({ type: "chatDelta", cid: "b", delta: "B" + x }); } send({ type: "chatEnd", cid: "a" }); send({ type: "chatDelta", cid: "b", delta: "B4" }); send({ type: "chatEnd", cid: "b" }); return [a.textContent, b.textContent, chats.size]; });
  ok(two[0] === "A1A2A3" && two[1] === "B1B2B3B4" && two[2] === 0, "two answers at the same time stay in their own bubbles", two);
  const gone = await pg.evaluate(async () => { send({ type: "chatStart", cid: "e" }); const b = chats.get("e"); sse.dispatchEvent(new Event("error")); const t = b.textContent, th = !!b.querySelector(".thk"); send({ type: "chatDelta", cid: "e", delta: "Back" }); await frames2(); send({ type: "chatEnd", cid: "e" }); return { t, th, after: b.textContent }; });
  ok(!gone.th && /connection/.test(gone.t) && gone.after === "Back", "when the engine goes away, Thinking ends and says why; later text still arrives", gone);

  // ---- old chats do not slide in, new lines do
  const nw = await pg.evaluate(() => { runs.h = { id: "h", started: 1, files: [] }; taskEvent({ type: "start", runId: "h" }, true); taskEvent({ type: "narration", runId: "h", text: "old" }, true); const old = cards.h.querySelectorAll("[data-new]").length; taskEvent({ type: "narration", runId: "g", text: "new" }, false); return { old, now: cards.g.querySelectorAll("[data-new]").length > 0, q: quiet }; });
  ok(nw.old === 0 && nw.now && nw.q === false, "only new lines slide in, lines from an old chat do not", nw);

  // ---- readable: size and contrast of every visible text
  const measure = () => { // runs in the page
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); const rgba = (s) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])); const small = [], weak = []; let n = 0;
    const w = document.createTreeWalker(document.getElementById("right"), NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) { if (!t.nodeValue.trim()) continue; const e = t.parentElement; if (e.closest(".sr,script,style,option,:disabled") || !e.offsetParent) continue; const r = document.createRange(); r.selectNodeContents(t); if (!r.getClientRects().length) continue; const cs = getComputedStyle(e); if (cs.visibility === "hidden") continue; n++;
      const id = (e.className || e.tagName) + ": " + t.nodeValue.trim().slice(0, 30); if (parseFloat(cs.fontSize) < 11.9) small.push(id + " " + cs.fontSize);
      const chain = []; let op = 1; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); chain.push(rgba(s.backgroundColor)); if (!x.hasAttribute("data-new")) op *= +s.opacity; } let bg = [6, 6, 6]; for (const c of chain.reverse()) bg = over(c, bg);
      const fg = rgba(cs.color); fg[3] *= op; const f = over(fg, bg), a = lum(f), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (k < 4.5) weak.push(id + " " + k.toFixed(1)); }
    return { n, small: [...new Set(small)].slice(0, 12), weak: [...new Set(weak)].slice(0, 12) }; };
  await pg.evaluate(() => { chatMsg("user", "Question"); LS.set("eta.details", "1"); const id = "k"; runs.k = { id, started: Date.now(), files: [] }; taskCard(id); for (const e of [{ type: "start" }, { type: "agent", role: "planner" }, { type: "plan_steps", steps: ["a", "b", "c"], done: [0] }, { type: "plan_step", index: 1, total: 3, text: "b", status: "working" }, { type: "narration", text: "I will change `x` now" }, { type: "tool", name: "read_file", args: { path: "a.py" }, callId: "1" }, { type: "toolResult", name: "read_file", result: "x", callId: "1", ms: 3, ok: true, summary: "x" }, { type: "tool", name: "edit_file", args: { path: "a.py" }, callId: "2" }, { type: "toolResult", name: "edit_file", result: "Edit failed: no", callId: "2", ms: 3, ok: false, summary: "Edit failed: no" }, { type: "diff", file: "a.py", start: 3, removed: ["a"], added: ["b"], addedTotal: 1, removedTotal: 1 }, { type: "tool", name: "run_command", args: { command: "npm test" }, callId: "3" }, { type: "toolResult", name: "run_command", result: "1 passed", callId: "3", ms: 9, ok: true }, { type: "gate", file: "a.py", ok: true }, { type: "answer", text: "All done." }]) taskEvent({ runId: id, ...e }, false); });
  await pg.waitForTimeout(500); let m = await pg.evaluate(measure);
  ok(m.n > 25 && !m.small.length, `chat and work card: no text under 12 px (${m.n} texts checked)`, m.small); ok(!m.weak.length, "chat and work card: every text has a contrast of 4.5 to 1 or more", m.weak);
  const p0 = await br.newContext({ viewport: { width: 440, height: 900 } }).then((c) => c.newPage()); await p0.goto(BASE + "/?embed=1"); await p0.waitForTimeout(1800); const m0 = await p0.evaluate(measure);
  ok(m0.n > 12 && !m0.small.length && !m0.weak.length, `first-start page: size and contrast (${m0.n} texts checked)`, m0);
  const fit = await p0.evaluate(() => { const b = document.getElementById("cn-reco-go"); return b.offsetParent ? { over: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 } : { hidden: true }; }); ok(!fit.over, "the download button holds its text", fit);
  for (const w of [340, 440, 1200]) { const q = await open({ w }); const r = await q.evaluate(() => { const b = document.getElementById("chatin").getBoundingClientRect(), R = document.getElementById("right").getBoundingClientRect(); return { off: Math.abs(b.left - R.left - (R.right - b.right)), wide: document.documentElement.scrollWidth > innerWidth + 1 }; }); ok(r.off < 2 && !r.wide, `width ${w}: the message box is in the middle and nothing sticks out`, r); await q.context().close(); }
  for (const t of ["skill", "agent", "mcp", "models", "proj"]) { await p0.evaluate((t) => { if (getComputedStyle(document.getElementById("cust")).display === "none") document.getElementById("cust-open").click(); document.querySelector('#cust .ctabs [data-t="' + t + '"]').click(); }, t); await p0.waitForTimeout(900); const c = await p0.evaluate(measure); ok(c.n > 5 && !c.small.length && !c.weak.length, "tab " + t + ": size and contrast (" + c.n + " texts checked)", c); }
  // ---- code lines: no empty line between two lines, and the copy text is right
  const cl = await pg.evaluate(() => { taskEvent({ type: "diff", runId: "g", file: "src/very/long/folder/name.py", start: 3, removed: ["a"], added: ["b", "", "c"], addedTotal: 3, removedTotal: 1 }, false); const cv = [...cards.g.querySelectorAll(".codeview")].pop(), d = [...cv.querySelectorAll(".dl")], y = d.map((x) => x.getBoundingClientRect()); return { gaps: y.slice(1).map((r, i) => Math.round(r.top - y[i].bottom)), h: Math.round(y[2].height), h0: Math.round(y[0].height), txt: cv.textContent }; });
  ok(cl.gaps.every((g) => g === 0) && cl.h === cl.h0 && cl.txt === "- a\n+ b\n+ \n+ c\n", "changed lines stand directly under each other, an empty line keeps its height (BUG-037)", cl);
  const end = await pg.evaluate(async () => { toBottom(); send({ type: "narration", runId: "g", text: "z" }); await frames2(); const l = document.getElementById("chatlog"); return l.scrollHeight - l.scrollTop - l.clientHeight; }); ok(end <= 2, "the status line at the end is fully visible", end);
  // ---- less motion when the user asked the system for it
  const rm = await open({ reduced: true }); const mo = await rm.evaluate(async () => { send({ type: "chatStart" }); send({ type: "chatDelta", delta: "Hi" }); await frames2(); runs.g = { id: "g", started: Date.now(), files: [] }; taskCard("g"); send({ type: "start", runId: "g" }); liveMeter({ phase: "writing" }); await frames2(); return document.getAnimations().filter((a) => a.playState === "running").length; });
  ok(mo === 0, "with less motion asked for, nothing moves", mo); ok(pg.errs.length === 0 && rm.errs.length === 0, "no page errors", [...pg.errs, ...rm.errs]);
} catch (e) { if (String(e.message) !== "skip") ok(false, "the test ran to the end", String(e.stack || e).slice(0, 500)); }
finally { try { await br?.close(); } catch {} child.kill(); await sleep(300); try { fs.rmSync(T, { recursive: true, force: true }); } catch {} }
if (exe) console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
