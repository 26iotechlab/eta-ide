import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (f) => import(pathToFileURL(path.resolve(f)).href);
import fs from "node:fs";
const m = await load("src/pricing.mjs");
const ref = (f) => (base, qty) => { let t = base * qty * f; if (qty >= 10) t = t * 0.95; return Math.round(t * 100) / 100; };
const cases = [[19.99, 1], [19.99, 10], [3.33, 25], [100, 9], [0.1, 3]];
for (const [b, q] of cases) {
  assert.equal(m.priceForRetail(b, q), ref(1)(b, q));
  assert.equal(m.priceForWholesale(b, q), ref(0.8)(b, q));
  assert.equal(m.priceForVip(b, q), ref(0.7)(b, q));
  assert.equal(m.calculatePrice(b, q, "vip"), ref(0.7)(b, q));
  assert.equal(m.calculatePrice(b, q, "retail"), ref(1)(b, q));
}
assert.throws(() => m.calculatePrice(1, 1, "gold"), Error);
const src = fs.readFileSync("src/pricing.mjs", "utf8");
assert.equal((src.match(/qty >= 10/g) || []).length, 1, "bulk rule must appear once");
for (const name of ["priceForRetail", "priceForWholesale", "priceForVip"]) {
  const body = src.split("function " + name)[1].split("export function")[0];
  assert.ok(body.includes("calculatePrice("), name + " must call calculatePrice");
}
