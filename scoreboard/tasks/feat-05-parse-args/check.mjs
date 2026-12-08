import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
const { parseArgs } = await load("src/args.mjs");
assert.deepEqual(
  parseArgs(["build", "--out=dist", "--no-color", "-vq", "--", "--x", "y"]),
  { _: ["build", "--x", "y"], out: "dist", color: false, v: true, q: true });
assert.deepEqual(parseArgs(["--name=a=b"]), { _: [], name: "a=b" });
assert.deepEqual(parseArgs(["--verbose", "file.txt"]), { _: ["file.txt"], verbose: true });
assert.deepEqual(parseArgs(["-5", "x"]), { _: ["-5", "x"] });
assert.deepEqual(parseArgs([]), { _: [] });
