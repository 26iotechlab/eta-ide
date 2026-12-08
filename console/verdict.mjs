// VERDICT1 (2026-12-08, root-cause report reports\verdict-rootcause-20261208.md section 6). ONE function makes the final answer.
// Before this, about 25 checks could each say "not complete" with the same power ("Done = no check objected"). Measured on 152 saved runs:
// the outcome judge was wrong 13 of 14 times, the "command still failing" rule 5 of 6, the reviewer 2 of 4, the model's own red tests 8 of 23,
// while hard and plain facts were wrong 0 of 40 times. Now every check adds one piece of evidence with its kind, and the kind decides its power:
//   hard, plain, count            facts a plain program measured          -> "Not complete" (status not-done)
//   own, rule, cover, mutation>=50%  the model's own tests say no         -> "Probably not complete" (status not-done)
//   proof                         a test that fails on the old code and passes now (see the callers) -> "Done" (proven)
//   guess, absence, mutation<50%  weak signals or missing evidence       -> they only stop "proven": "Done, not proven" + what to check
//   opinion                       a model's judgement (judge, reviewer)  -> a note only, never changes the answer
// Pure: no file system, no model. The callers collect the evidence.

export const FACT_KINDS = new Set(["hard", "plain", "count"]);
// CRASH1 (2026-12-08 real run, task 01): "crash" = a command the agent ran ended in a Python error raised inside a non-test file this run changed.
// Not measured on old runs (their command outputs were not saved), so it only makes the answer "probably not complete", never a hard fact.
export const GUESS_BLOCK_KINDS = new Set(["own", "rule", "cover", "crash"]);

// CRASH1: from one command's output, the crash lines that point into a changed, non-test source file.
// out: the command output; changed: relative paths changed this run; root: the project folder. Returns [{ file, line, error }].
export function crashesInChanged(out, changed, root = "") {
  const text = String(out || "");
  if (!/Traceback \(most recent call last\)/.test(text)) return [];
  const norm = (p) => String(p || "").replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
  const rootN = norm(root).replace(/\/+$/, "");
  const isTest = (p) => /(^|\/)tests?\/|(^|\/)test_[^/]*\.py$|_test\.py$|(^|\/)conftest\.py$/i.test(p);
  const ch = new Set([...(changed || [])].map(norm).filter((p) => /\.py$/i.test(p) && !isTest(p)));
  if (!ch.size) return [];
  const lines = text.split(/\r?\n/);
  const err = [...lines].reverse().find((l) => /^\s*[A-Za-z_][\w.]*(Error|Exception|Exit|Interrupt|Warning)\b/.test(l) && !/^\s*File "/.test(l)) || "";
  if (/^\s*(SystemExit|KeyboardInterrupt)\b/.test(err)) return [];
  let last = null;
  for (const l of lines) {
    const m = /^\s*File "([^"]+)", line (\d+)/.exec(l);
    if (!m) continue;
    let p = norm(m[1]);
    if (rootN && p.startsWith(rootN + "/")) p = p.slice(rootN.length + 1);
    const hit = [...ch].find((c) => p === c || p.endsWith("/" + c));
    if (hit) last = { file: hit, line: Number(m[2]), error: err.trim().slice(0, 160) };
  }
  return last ? [last] : [];
}
export const LEVELS = ["proven", "unproven", "probably-not", "not-complete"];

// a write-tests task: the tests miss at least half of the small automatic code changes (replay: below half was a wrong "no" 1 of 1, at or above half right 4 of 4; only 5 rows)
export function mutationBlocks(survived, total) { return Number(total) > 0 && Number(survived) * 2 >= Number(total); }

function blocksAsGuess(e) { return GUESS_BLOCK_KINDS.has(e.kind) || (e.kind === "mutation" && mutationBlocks(e.survived, e.total)); }
function isSoft(e) { return e.kind === "guess" || e.kind === "absence" || (e.kind === "mutation" && !mutationBlocks(e.survived, e.total)); }

// evidence: [{ kind, text }]. Returns { level, status, outcome, facts, guesses, soft, proof, notes }.
export function decideVerdict(evidence = []) {
  const ev = (evidence || []).filter((e) => e && e.kind && String(e.text || "").trim());
  const seen = new Set(); const uniq = [];
  for (const e of ev) { const k = e.kind + "\u0000" + String(e.text).trim(); if (!seen.has(k)) { seen.add(k); uniq.push(e); } }
  const facts = uniq.filter((e) => FACT_KINDS.has(e.kind));
  const guesses = uniq.filter(blocksAsGuess);
  const soft = uniq.filter(isSoft);
  const proof = uniq.filter((e) => e.kind === "proof");
  const notes = uniq.filter((e) => e.kind === "opinion");
  let level;
  if (facts.length) level = "not-complete";
  else if (guesses.length) level = "probably-not";
  else if (proof.length && !soft.length) level = "proven";
  else level = "unproven";
  const status = level === "proven" || level === "unproven" ? "done" : "not-done";
  const outcome = { proven: "done", unproven: "done-unproven", "probably-not": "probably-not-complete", "not-complete": "not-complete" }[level];
  return { level, status, outcome, facts, guesses, soft, proof, notes };
}

const bullet = (e) => "• " + String(e.text).trim();

// up to `max` example commands written in the task text (python/node + a file + its arguments), for "Please check by hand"
export function taskExampleCommands(task, max = 2) {
  const out = [];
  for (const m of String(task || "").matchAll(/(?:^|[\s`"'(])((?:python3?|py|node)\s+(?:-[a-zA-Z]+\s+)*[\w./\\-]+\.(?:py|m?js|cjs)\b[^\n`"')]*)/g)) {
    const STOP = new Set(["shows", "show", "prints", "print", "should", "must", "gives", "returns", "will", "then", "and", "or", "to", "the", "so", "with", "is", "are", "that", "which", "now", "also"]);
    const toks = m[1].replace(/\s+/g, " ").trim().split(" "); const keep = [];
    for (const t of toks) { const w = t.replace(/[.,;:]+$/, ""); if (keep.length >= 2 && (STOP.has(w.toLowerCase()) || !/^[\w./\\=:+-]+$/.test(w) || keep.length >= 8)) break; keep.push(w); if (w !== t) break; }
    const c = keep.join(" ").trim();
    if (c.length <= 120 && !out.includes(c)) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}
// the "Please check by hand" text: real example commands from the task when there are any, else the fallback
export function checkHintFor(task, fallback) {
  const cmds = taskExampleCommands(task);
  return cmds.length ? `run ${cmds.map((c) => "`" + c + "`").join(" and ")} and compare the output with the task text` : fallback;
}

// The answer text for the user. opts.changed: the changed files; opts.head: a path's own first-line detail (e.g. "3/5 tests passing");
// opts.check: what to check by hand when nothing proved the work (plain words, e.g. "run `python tool.py list --open` and compare with the task");
// opts.extra: more text for the end (failure block, drafts). The "⚠" start marks both not-complete answers (finalstatus.mjs reads it).
export function verdictText(v, opts = {}) {
  const changed = opts.changed && opts.changed.length ? `Changed: ${opts.changed.join(", ")}.` : "";
  const extra = opts.extra ? "\n\n" + String(opts.extra).trim() : "";
  const notes = v.notes.length ? `\n\nNotes from a model's opinion (not checked by plain code, they do not change the answer):\n${v.notes.slice(0, 3).map(bullet).join("\n")}` : "";
  const tail = opts.tail || "(This is the result of real runs of the checks.)";
  if (v.level === "not-complete") {
    return `⚠ Not fully complete${opts.head ? " - " + opts.head : ""}.\n${v.facts.slice(0, 6).map(bullet).join("\n")}${v.guesses.length ? "\nAlso, my own tests say:\n" + v.guesses.slice(0, 3).map(bullet).join("\n") : ""}${extra}${notes}\n\n${tail}`;
  }
  if (v.level === "probably-not") {
    const crashOnly = v.guesses.every((g) => g.kind === "crash"), anyCrash = v.guesses.some((g) => g.kind === "crash");
    const why = crashOnly ? "A command I ran crashed inside the code I changed, but I may have called it the wrong way."
      : anyCrash ? "My own tests and a crash in the code I changed say something is wrong, but tests I write myself are often wrong too."
      : "My own tests say something is wrong, but tests I write myself are often wrong too.";
    return `⚠ Not fully complete - probably${opts.head ? " (" + opts.head + ")" : ""}. ${why} Please check these points:\n${v.guesses.slice(0, 6).map(bullet).join("\n")}${v.soft.length ? "\n" + v.soft.slice(0, 3).map(bullet).join("\n") : ""}${extra}${notes}\n\n${tail}`;
  }
  if (v.level === "proven") {
    return `Done: proven by tests. ${v.proof.slice(0, 2).map((e) => String(e.text).trim()).join(" ")} ${changed}`.trim() + `${extra}${notes}\n\n${tail}`;
  }
  const why = v.soft.length ? v.soft.slice(0, 4).map(bullet).join("\n") : "• no test that fails on the old code passes now, so nothing proves the new behaviour";
  const check = opts.check ? `\nPlease check by hand: ${String(opts.check).trim()}` : "";
  return `Done, but NOT proven. ${opts.head ? opts.head + ". " : ""}${changed}\nI could not prove it because:\n${why}${check}${extra}${notes}\n\n${tail}`;
}
