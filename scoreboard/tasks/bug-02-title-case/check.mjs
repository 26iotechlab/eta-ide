import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
const { titleCase } = await load("src/text.mjs");
assert.equal(titleCase("hello big WORLD"), "Hello Big World");
assert.equal(titleCase("a"), "A");
assert.equal(titleCase(""), "");
assert.equal(titleCase("one  two"), "One  Two");
