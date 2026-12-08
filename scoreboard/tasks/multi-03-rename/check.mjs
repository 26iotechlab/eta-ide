import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
import fs from "node:fs";
const cart = await load("src/cart.mjs");
const { invoiceLine } = await load("src/invoice.mjs");
const { averageOrder } = await load("src/report.mjs");
assert.equal(typeof cart.computeTotal, "function");
assert.equal(cart.calcTotal, undefined);
const o1 = [{ price: 2.5, qty: 2 }, { price: 1, qty: 3 }];
assert.equal(cart.computeTotal(o1), 8);
assert.equal(invoiceLine(o1), "Total: 8.00");
assert.equal(averageOrder([o1, [{ price: 4, qty: 1 }]]), 6);
assert.equal(averageOrder([]), 0);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + "/" + e.name) : [d + "/" + e.name]);
for (const f of walk(".")) {
  if (/check\.|node_modules|\.git\//.test(f)) continue;
  assert.ok(!fs.readFileSync(f, "utf8").includes("calcTotal"), "old name still in " + f);
}
assert.ok(fs.readFileSync("docs/notes.md", "utf8").includes("computeTotal"), "docs must mention computeTotal");
