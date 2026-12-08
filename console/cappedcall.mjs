// cappedcall.mjs - one place that makes a model call safe against a silent wait.
//
// AUDIT 2026-12-07 (short real run, task 07): the "write tests for existing code" path sent ONE model call with no time limit.
// The run then showed nothing for 14 minutes and ended with no tests and no message. Nobody could tell a stuck server from a slow one.
// A call made through here always has:
//   - a hard time cap (capMs);
//   - an idle limit: no new text for idleMs AFTER the first text means the server is stuck, not slow (a slow model still sends text);
//   - a progress line (heartbeat) every beatMs, so a person watching sees the call is alive;
//   - the text written so far is ALWAYS returned, so finished parts are never thrown away;
//   - a quick retry when the call fails at once with no text (a short server hiccup, for example a model reload);
//   - one plain sentence about the real speed of the model (the server's own numbers when it sends them).
// The stream function is passed in (chatStream of agent.mjs), so this file has no imports and is easy to test with a fake.
// The stream function gets (messages, onDelta, model, numCtx, maxTokens, { signal, temperature, extra, onReasoning }) and returns
// (a promise of) { finish, timings } - the same shape chatStream returns. A function that ignores the signal still works: the call
// is given up on time, only the connection stays open until the server ends it.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function oneAttempt(streamFn, o, leftMs) {
  return new Promise((resolve) => {
    const idleMs = o.idleMs ?? 180000, beatMs = o.beatMs ?? 60000;
    const ac = new AbortController();
    const s = { text: "", think: 0, firstAt: 0, lastAt: 0, finish: "", cut: "", error: null, timings: null };
    const startAt = Date.now();
    let settled = false, timer = null, lastBeat = startAt;
    const done = () => {
      if (settled) return; settled = true; clearInterval(timer);
      resolve({ text: s.text, finish: s.finish, cut: s.cut, thinkChars: s.think, error: s.error, timings: s.timings, timeToFirstMs: s.firstAt ? s.firstAt - startAt : null, writeMs: s.firstAt ? Date.now() - s.firstAt : 0 });
    };
    const stop = (why) => { if (settled) return; s.cut = why; try { ac.abort(); } catch {} done(); };
    const touch = () => { s.lastAt = Date.now(); if (!s.firstAt) s.firstAt = s.lastAt; };
    let p;
    try {
      p = streamFn(o.messages, (t) => { s.text += t; touch(); }, o.model, o.numCtx, o.maxTokens,
        { signal: ac.signal, temperature: o.temperature, extra: o.extra, onReasoning: (t) => { s.think += String(t || "").length; touch(); } });
    } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then((r) => { s.finish = (r && r.finish) || ""; s.timings = (r && r.timings) || null; done(); }, (e) => { if (!s.cut) s.error = e; done(); });
    const tick = Math.max(10, Math.min(1000, Math.floor(Math.min(leftMs, idleMs, beatMs) / 4)));
    timer = setInterval(() => {
      if (settled) return;
      const now = Date.now();
      try { if (o.stopWhen && o.stopWhen()) return stop("stopped"); } catch {}
      if (now - startAt >= leftMs) return stop("time");
      if (s.firstAt && now - s.lastAt >= idleMs) return stop("idle");
      if (!s.firstAt && o.firstMs && now - startAt >= o.firstMs) return stop("nofirst");
      if (o.emit && now - lastBeat >= beatMs) {
        lastBeat = now;
        const secs = Math.round((now - startAt) / 1000);
        const text = s.firstAt
          ? `${o.label || "model call"}: the model is still writing (${secs}s so far, ${s.text.length} characters${s.think ? `, ${s.think} characters of thinking` : ""})`
          : `${o.label || "model call"}: waiting for the model (${secs}s so far, no text yet${s.think ? `; it is thinking: ${s.think} characters` : ""})`;
        try { o.emit({ type: "log", text }); } catch {}
      }
    }, tick);
  });
}

// o: { messages, model, numCtx, maxTokens, temperature, extra, capMs, idleMs, firstMs, beatMs, retries, retryWaitMs, emit, label, stopWhen }
// Returns { text, finish, cut, thinkChars, error, timings, ms, attempts, timeToFirstMs, writeMs, speed }
//   cut: "" (the call ended by itself) | "time" | "idle" | "nofirst" | "stopped"
//   speed: one plain sentence about the real speed of this call, or "" when the call was too short to say
export async function cappedStreamCall(streamFn, o) {
  const t0 = Date.now();
  const capMs = Math.max(1, Number(o.capMs) || 300000);
  const retries = o.retries ?? 2, retryWaitMs = o.retryWaitMs ?? 1500;
  let attempt = 0, last;
  for (;;) {
    last = await oneAttempt(streamFn, o, capMs - (Date.now() - t0));
    const failedAtOnce = last.error && !last.text && !last.thinkChars && !last.cut;
    if (!failedAtOnce || attempt >= retries || Date.now() - t0 + retryWaitMs >= capMs) break;
    attempt++; await sleep(retryWaitMs);
  }
  const ms = Date.now() - t0;
  return { ...last, ms, attempts: attempt + 1, speed: speedNote({ chars: last.text.length + last.thinkChars, ms: last.writeMs || ms, server: serverSpeed(last.timings), cut: last.cut }) };
}

// The model server (llama-server) sends its own numbers in the last chunk of a call that ended by itself: predicted_per_second (writing)
// and prompt_per_second (reading the prompt). Returns { genTps, promptTps } or null when the server sent nothing usable.
export function serverSpeed(t) {
  if (!t || typeof t !== "object") return null;
  const g = Number(t.predicted_per_second), p = Number(t.prompt_per_second);
  if (!(g > 0) && !(p > 0)) return null;
  return { genTps: g > 0 ? g : 0, promptTps: p > 0 ? p : 0 };
}

// One plain sentence about how fast the model was. The server's own numbers are used when it sent them (a call that ended by itself);
// a call that was cut has none, so the characters written per second are counted here (about 3.5 characters make one token of code: an estimate).
export function speedNote({ chars = 0, ms = 0, server = null, cut = "" } = {}) {
  const g = server && Number(server.genTps) > 0 ? Number(server.genTps) : 0;
  const p = server && Number(server.promptTps) > 0 ? Number(server.promptTps) : 0;
  if (g || p) {
    const parts = [];
    if (g) parts.push(`${g.toFixed(1)} tokens per second while writing`);
    if (p) parts.push(`${Math.round(p)} tokens per second while reading the prompt`);
    return `model speed: ${parts.join(", and ")} (reported by the model server)`;
  }
  if (chars < 200 || ms < 4000) return "";
  const cps = chars / (ms / 1000);
  return `model speed: about ${cps.toFixed(0)} characters per second, which is about ${(cps / 3.5).toFixed(1)} tokens per second (our own count over ${Math.round(ms / 1000)}s${cut ? ", the call was cut" : ""}; an estimate)`;
}

// G3 (2026-12-07, run 3: the first draft of task 03 was cut at a fixed 240s after 2780 characters of a healthy, steady answer, and all of it was thrown away;
// at about 14 characters per second a file over about 3300 characters can never finish in 240s). A fixed cut punishes a SLOW model for being slow.
// progressCap fires onCut at capMs only when the call has gone quiet. While text still arrives (a chunk within quietMs) the call may go on, up to hardMs.
//   lastAt: () => time (ms) of the last text or thinking chunk, 0 when nothing came yet. onExtend(ms) is called once when the cap was passed because the call is still writing.
//   hardMs <= capMs means no extension (the old fixed cut). Returns { clear(), extended } - clear() must be called when the call ends.
export function progressCap({ capMs, hardMs = 0, lastAt = () => 0, quietMs = 20000, checkMs = 2000, firstMs = 0, onCut = () => {}, onExtend = () => {} } = {}) {
  const start = Date.now(); let timer = null, done = false, extended = false;
  const check = () => {
    if (done) return;
    const el = Date.now() - start, la = Number(lastAt()) || 0;
    // G5 (2026-12-07, run 4): firstMs > 0 = a call that has written NOTHING yet is also waited for (up to firstMs): a slow engine reads the whole task first. Three rule calls in a row were cut at 90 s with no output at all.
    const live = (la > 0 && Date.now() - la <= quietMs) || (la === 0 && firstMs > 0 && el < firstMs);
    if (el >= hardMs || !live) { done = true; try { onCut(extended, el); } catch {} return; }
    if (!extended) { extended = true; try { onExtend(el); } catch {} }
    timer = setTimeout(check, Math.max(1, Math.min(checkMs, hardMs - el)));
  };
  timer = setTimeout(check, Math.max(1, capMs));
  return { clear() { done = true; clearTimeout(timer); }, get extended() { return extended; } };
}
