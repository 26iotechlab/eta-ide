// FINAL STATUS GATE (2026-12-07 audit). One rule for every run path (TOE, LEAN1, LEANG, the old full path):
// the run status the UI, the merge buttons, ACP and the benchmark harness read ("done" or "not-done") must agree with what the
// run told the user. Before this, two paths (LEANG, TOE) sent a `done` event without a status, and the other two took the status
// only from the test red gate, so an answer "⚠ Not fully complete" could still end as run status "done" (success).
// Evidence: reality run 20261207-020314 (tasks 03 and 05 answered "Not fully complete", the run status said "done").

// an answer that tells the user the work is NOT complete
export function isHonestAnswer(e) {
  if (!e || e.type !== "answer") return false;
  if (e.honest === true) return true;
  return /^\s*⚠/.test(String(e.text || ""));
}

function firstLine(text) {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = (lines[0] || "").replace(/^⚠\s*/, "");
  const bullet = lines.find((l) => /^[•\-*]\s/.test(l));
  const t = bullet && head.length < 40 ? `${head} ${bullet.replace(/^[•\-*]\s*/, "")}` : head;
  return t.length > 300 ? t.substring(0, 297) + "..." : t;
}

// e: the `done` event the path sent. honestText: the text of a "not complete" answer sent earlier in this run ("" = none).
// Returns the done event to send. A run that said "not complete" can never end as "done"; nothing is ever made rosier.
export function settleDone(e, honestText = "") {
  if (!e || e.type !== "done") return e;
  if (!honestText) return e;
  if (e.status === "not-done") return e;
  const outcome = e.outcome && !/^done/.test(String(e.outcome)) && e.outcome !== "no-tests" && e.outcome !== "unknown" ? e.outcome : "not-complete";
  // VERDICT1: the four-answer level (verdict.mjs) must agree with the status; an earlier "not complete" answer (always a fact or the model's own tests) wins
  const level = e.level && !/^(proven|unproven)$/.test(e.level) ? e.level : (/^\s*⚠\s*Not fully complete - probably/.test(String(honestText)) ? "probably-not" : "not-complete");
  return { ...e, status: "not-done", outcome, level, verdict: e.verdict || firstLine(honestText) };
}
