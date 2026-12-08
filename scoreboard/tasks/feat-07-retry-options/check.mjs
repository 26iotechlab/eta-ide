import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
const { retry } = await load("src/retry.mjs");
let n = 0;
assert.equal(await retry(async () => { if (++n < 3) throw new Error("x"); return "ok"; }, 3), "ok");
n = 0;
const seen = [];
const r = await retry(async () => { if (++n < 3) throw new Error("e" + n); return "ok"; },
  { retries: 3, onRetry: (err, k) => seen.push(err.message + ":" + k) });
assert.equal(r, "ok");
assert.deepEqual(seen, ["e1:1", "e2:2"]);
n = 0;
await assert.rejects(() => retry(async () => { n++; throw new Error("last" + n); }, { retries: 2 }), /last3/);
assert.equal(n, 3);
n = 0;
await assert.rejects(() => retry(async () => { n++; throw new Error("fatal"); },
  { retries: 5, shouldRetry: (e) => e.message !== "fatal" }), /fatal/);
assert.equal(n, 1);
const t0 = Date.now();
await assert.rejects(() => retry(async () => { throw new Error("slow"); }, { retries: 2, delayMs: 20 }), /slow/);
const dt = Date.now() - t0;
assert.ok(dt >= 50 && dt < 2000, "delay was " + dt + " ms, expected about 60");
