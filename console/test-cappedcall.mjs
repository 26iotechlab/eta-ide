// AUDIT 2026-12-07: cappedcall.mjs - a model call can never be a silent wait. Fake stream functions, no model, no GPU.
import { cappedStreamCall, speedNote, serverSpeed, progressCap } from "./cappedcall.mjs";
// A steady clock for these timing checks: inside WSL the system clock was measured to jump about 2 s forward every 30 s (2026-12-22), which failed a random check.
{ const base = Date.now() - performance.now(); Date.now = () => Math.round(base + performance.now()); }

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 400) : "")); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = { messages: [{ role: "user", content: "x" }], model: "m", numCtx: 1000, maxTokens: 100 };

// a fake stream function: `steps` is a list of [delayMs, action]; it honors the abort signal like chatStream does (rejects with AbortError)
function fakeStream(steps, { honorSignal = true, result = { finish: "stop", timings: null }, endHang = false } = {}) {
  const calls = { n: 0, signals: [], temps: [] };
  const fn = (messages, onDelta, model, numCtx, maxTokens, opts) => {
    calls.n++; calls.signals.push(opts.signal); calls.temps.push(opts.temperature);
    return new Promise((resolve, reject) => {
      let stopped = false;
      if (honorSignal) opts.signal.addEventListener("abort", () => { stopped = true; const e = new Error("aborted"); e.name = "AbortError"; reject(e); });
      (async () => {
        for (const [d, a] of steps) {
          await sleep(d); if (stopped) return;
          if (typeof a === "string") onDelta(a); else if (a && a.think) opts.onReasoning(a.think); else if (a && a.throw) return reject(new Error(a.throw));
        }
        if (!endHang) resolve(result);
      })();
    });
  };
  fn.calls = calls; return fn;
}

// ---------- 1. a normal call ----------
{
  const f = fakeStream([[10, "hello "], [10, "world"]], { result: { finish: "stop", timings: { predicted_per_second: 21.46, prompt_per_second: 140.2 } } });
  const r = await cappedStreamCall(f, { ...base, capMs: 3000, temperature: 0.4 });
  ok(r.text === "hello world" && r.cut === "" && r.finish === "stop" && !r.error && r.attempts === 1, "a normal call returns all text, no cut, one attempt", r);
  ok(f.calls.temps[0] === 0.4 && f.calls.signals[0] && typeof f.calls.signals[0].aborted === "boolean", "temperature and an abort signal are passed to the stream function");
  ok(/^model speed: 21\.5 tokens per second while writing, and 140 tokens per second while reading the prompt \(reported by the model server\)$/.test(r.speed), "the server's own speed numbers are used when it sent them", r.speed);
  ok(r.timeToFirstMs !== null && r.timeToFirstMs >= 0 && r.timeToFirstMs < 1000, "time to first text is measured", r.timeToFirstMs);
}

// ---------- 2. the model never answers: the call ends at the cap, it does not wait ----------
{
  const f = fakeStream([], { endHang: true });
  const t0 = Date.now();
  const r = await cappedStreamCall(f, { ...base, capMs: 300 });
  const ms = Date.now() - t0;
  ok(r.cut === "time" && r.text === "" && ms >= 250 && ms < 2000, "no answer at all: cut by the time cap, and quickly", { cut: r.cut, ms });
  ok(f.calls.signals[0].aborted === true, "the connection is told to stop (abort signal)");
  ok(r.attempts === 1 && !r.error, "a cut call is not retried and is not an error", r);
}

// ---------- 3. a stream function that ignores the signal still cannot hold the run ----------
{
  const f = fakeStream([], { endHang: true, honorSignal: false });
  const t0 = Date.now();
  const r = await cappedStreamCall(f, { ...base, capMs: 250 });
  ok(r.cut === "time" && Date.now() - t0 < 2000, "a provider that ignores the abort signal: the call is still given up on time", { cut: r.cut, ms: Date.now() - t0 });
}

// ---------- 4. slow model: the text written so far is kept ----------
{
  const f = fakeStream([[10, "def test_a():\n    assert 1\n\n"], [10, "def test_b():\n    assert"]], { endHang: true });
  const r = await cappedStreamCall(f, { ...base, capMs: 400 });
  ok(r.cut === "time" && r.text === "def test_a():\n    assert 1\n\ndef test_b():\n    assert", "a call cut by time keeps everything written so far", r);
  ok(r.finish === "", "a cut call has no finish reason");
}

// ---------- 5. a stalled server (text, then silence) is cut by the idle limit, long before the cap ----------
{
  const f = fakeStream([[10, "abc"], [30, "def"]], { endHang: true });
  const t0 = Date.now();
  const r = await cappedStreamCall(f, { ...base, capMs: 5000, idleMs: 250 });
  const ms = Date.now() - t0;
  ok(r.cut === "idle" && r.text === "abcdef" && ms < 1500, "text then silence: cut by the idle limit, text kept", { cut: r.cut, text: r.text, ms });
}

// ---------- 6. thinking counts as life: a model that thinks for a while and then writes is not cut as idle ----------
{
  const f = fakeStream([[10, { think: "hmm" }], [120, { think: "hmm" }], [120, { think: "hmm" }], [120, "answer"]], { result: { finish: "stop" } });
  const r = await cappedStreamCall(f, { ...base, capMs: 5000, idleMs: 250 });
  ok(r.cut === "" && r.text === "answer" && r.thinkChars === 9, "thinking tokens keep the call alive and are counted", r);
}

// ---------- 7. no text at all by firstMs ----------
{
  const f = fakeStream([[2000, "late"]], { endHang: true });
  const r = await cappedStreamCall(f, { ...base, capMs: 5000, firstMs: 200 });
  ok(r.cut === "nofirst" && r.text === "", "no first text by firstMs: cut as nofirst", r);
}

// ---------- 8. the user presses stop ----------
{
  let stop = false; setTimeout(() => { stop = true; }, 150);
  const f = fakeStream([[10, "x"]], { endHang: true });
  const t0 = Date.now();
  const r = await cappedStreamCall(f, { ...base, capMs: 5000, stopWhen: () => stop });
  ok(r.cut === "stopped" && Date.now() - t0 < 1500, "a stop request ends the call", { cut: r.cut, ms: Date.now() - t0 });
}

// ---------- 9. an instant failure is retried, a real failure is reported ----------
{
  let n = 0;
  const f = (m, d, mo, nc, mt, o) => { n++; if (n === 1) return Promise.reject(new Error("LLM provider 503: model loading")); d("ok"); return Promise.resolve({ finish: "stop" }); };
  const r = await cappedStreamCall(f, { ...base, capMs: 5000, retryWaitMs: 20 });
  ok(r.text === "ok" && r.attempts === 2 && !r.error, "an instant failure with no text is retried and then works", r);
  const g = () => Promise.reject(new Error("LLM provider 500"));
  const r2 = await cappedStreamCall(g, { ...base, capMs: 5000, retryWaitMs: 20, retries: 1 });
  ok(r2.error && /500/.test(r2.error.message) && r2.attempts === 2 && r2.text === "", "a failure that stays is reported after the retries", { err: String(r2.error), attempts: r2.attempts });
  const h = () => { throw new Error("sync boom"); };
  const r3 = await cappedStreamCall(h, { ...base, capMs: 5000, retryWaitMs: 5, retries: 0 });
  ok(r3.error && /sync boom/.test(r3.error.message), "a stream function that throws at once is caught", String(r3.error));
  const f4 = fakeStream([[10, "partial"], [10, { throw: "terminated" }]]);
  const r4 = await cappedStreamCall(f4, { ...base, capMs: 5000, retryWaitMs: 5 });
  ok(r4.text === "partial" && r4.error && /terminated/.test(r4.error.message) && r4.attempts === 1 && r4.cut === "", "a connection that breaks after some text is not retried: the text is kept, the error is reported", r4);
}

// ---------- 10. the progress line ----------
{
  const lines = [];
  const f = fakeStream([[250, "first text"]], { endHang: true });
  const r = await cappedStreamCall(f, { ...base, capMs: 900, beatMs: 100, emit: (e) => lines.push(e), label: "tests-of-existing" });
  ok(lines.length >= 3 && lines.every((e) => e.type === "log" && /^tests-of-existing: /.test(e.text)), "a progress line is sent about every beat, with the label", lines);
  ok(lines.some((e) => /waiting for the model \(\d+s so far, no text yet\)/.test(e.text)) && lines.some((e) => /still writing \(\d+s so far, 10 characters\)/.test(e.text)), "before the first text it says it is waiting, after it says it is writing", lines.map((e) => e.text));
}

// ---------- 11. speed sentences ----------
{
  ok(speedNote({ chars: 100, ms: 20000 }) === "" && speedNote({ chars: 5000, ms: 1000 }) === "", "a call that is too small or too short gives no speed sentence");
  const e = speedNote({ chars: 700, ms: 70000, cut: "time" });
  ok(/^model speed: about 10 characters per second, which is about 2\.9 tokens per second \(our own count over 70s, the call was cut; an estimate\)$/.test(e), "the cut-call estimate says that it is an estimate and counts the time", e);
  ok(/an estimate/.test(speedNote({ chars: 1000, ms: 10000 })) && !/the call was cut/.test(speedNote({ chars: 1000, ms: 10000 })), "an estimate for a call that ended by itself does not say it was cut");
  ok(speedNote({ chars: 5, ms: 5, server: { genTps: 22.72, promptTps: 0 } }) === "model speed: 22.7 tokens per second while writing (reported by the model server)", "only the writing speed when the server sent no reading speed");
  ok(serverSpeed(null) === null && serverSpeed({}) === null && serverSpeed({ predicted_per_second: "x" }) === null, "serverSpeed: nothing usable gives null");
  const s = serverSpeed({ predicted_per_second: 12.5, prompt_per_second: 0 });
  ok(s && s.genTps === 12.5 && s.promptTps === 0, "serverSpeed: reads the writing speed", s);
}

// ---------- 12. G3: a call that still writes is not cut at the fixed cap ----------
{
  const sl = (ms) => new Promise((r) => setTimeout(r, ms));
  // a) quiet call: cut at the cap, like before
  { let cut = null, ext = false; const t0 = Date.now(); const h = progressCap({ capMs: 150, hardMs: 1000, lastAt: () => 0, quietMs: 100, checkMs: 20, onCut: (e) => { cut = Date.now() - t0; ext = e; } });
    await sl(400); h.clear(); ok(cut !== null && cut >= 140 && cut < 300 && ext === false, "progressCap: a call with no text is cut at the cap", cut); }
  // b) steady writing: goes on past the cap, cut at the hard limit
  { let cut = null, ext = false, extAt = null, last = 0; const t0 = Date.now(); const iv = setInterval(() => { last = Date.now(); }, 20);
    const h = progressCap({ capMs: 150, hardMs: 500, lastAt: () => last, quietMs: 100, checkMs: 20, onCut: (e) => { cut = Date.now() - t0; ext = e; }, onExtend: (ms) => { extAt = ms; } });
    await sl(800); clearInterval(iv); h.clear();
    ok(cut !== null && cut >= 480 && cut < 700 && ext === true && extAt !== null && extAt >= 140 && extAt < 300, "progressCap: steady writing goes on past the cap and is cut only at the hard limit", { cut, extAt }); }
  // c) writing that stops after the cap: cut when it has been quiet for quietMs
  { let cut = null, last = 0; const t0 = Date.now(); const iv = setInterval(() => { if (Date.now() - t0 < 300) last = Date.now(); }, 20);
    const h = progressCap({ capMs: 150, hardMs: 2000, lastAt: () => last, quietMs: 100, checkMs: 20, onCut: () => { cut = Date.now() - t0; } });
    await sl(800); clearInterval(iv); h.clear();
    ok(cut !== null && cut >= 380 && cut < 560, "progressCap: extended writing that goes quiet is cut after the quiet time", cut); }
  // d) hard limit not above the cap: no extension even while writing
  { let cut = null, ext = true, last = 0; const t0 = Date.now(); const iv = setInterval(() => { last = Date.now(); }, 20);
    const h = progressCap({ capMs: 150, hardMs: 100, lastAt: () => last, quietMs: 100, checkMs: 20, onCut: (e) => { cut = Date.now() - t0; ext = e; } });
    await sl(500); clearInterval(iv); h.clear();
    ok(cut !== null && cut < 300 && ext === false, "progressCap: hard limit not above the cap means the old fixed cut", cut); }
  // e) clear() before the cap: nothing fires
  { let fired = false; const h = progressCap({ capMs: 100, hardMs: 300, lastAt: () => Date.now(), onCut: () => { fired = true; } }); h.clear(); await sl(400); ok(!fired, "progressCap: clear() stops it"); }
}

// ---------- 13. G5: a call that has written NOTHING yet is waited for (the model may still be reading the task) ----------
{
  const sl = (ms) => new Promise((r) => setTimeout(r, ms));
  // a) control (firstMs 0 = old behaviour): silent call is cut at the cap
  { let cut = null; const t0 = Date.now(); const h = progressCap({ capMs: 150, hardMs: 600, firstMs: 0, lastAt: () => 0, quietMs: 100, checkMs: 20, onCut: () => { cut = Date.now() - t0; } });
    await sl(900); h.clear(); ok(cut !== null && cut < 300, "progressCap G5 control: with firstMs 0 a silent call is cut at the cap", cut); }
  // b) firstMs: a silent call goes on past the cap and is cut at the hard limit
  { let cut = null, ext = false, extAt = null; const t0 = Date.now(); const h = progressCap({ capMs: 150, hardMs: 500, firstMs: 500, lastAt: () => 0, quietMs: 100, checkMs: 20, onCut: (e) => { cut = Date.now() - t0; ext = e; }, onExtend: (ms) => { extAt = ms; } });
    await sl(900); h.clear(); ok(cut !== null && cut >= 480 && cut < 700 && ext === true && extAt !== null && extAt < 300, "progressCap G5: a silent call is waited for up to the hard limit", { cut, extAt }); }
  // c) the first output arrives after the cap and goes on steadily: the call is kept
  { let cut = null; const t0 = Date.now(); let last = 0; const iv = setInterval(() => { if (Date.now() - t0 > 300) last = Date.now(); }, 20);
    const h = progressCap({ capMs: 150, hardMs: 700, firstMs: 700, lastAt: () => last, quietMs: 100, checkMs: 20, onCut: () => { cut = Date.now() - t0; } });
    await sl(1000); clearInterval(iv); h.clear(); ok(cut !== null && cut >= 650, "progressCap G5: the first output after the cap keeps the call alive until the hard limit", cut); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
