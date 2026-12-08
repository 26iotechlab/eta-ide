import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
const { average } = await load("src/stats.mjs");
assert.equal(average([1, 2, 3]), 2);
assert.equal(average([5]), 5);
assert.equal(average([]), 0);
assert.equal(average([1, 2]), 1.5);
