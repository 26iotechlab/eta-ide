import test from "node:test";
import assert from "node:assert/strict";
import { toRoman, fromRoman } from "../src/roman.mjs";

test("toRoman simple values", () => {
  assert.equal(toRoman(1), "I");
  assert.equal(toRoman(3), "III");
  assert.equal(toRoman(8), "VIII");
});

test("toRoman special cases", () => {
  assert.equal(toRoman(4), "IV");
  assert.equal(toRoman(9), "IX");
  assert.equal(toRoman(40), "XL");
  assert.equal(toRoman(90), "XC");
  assert.equal(toRoman(400), "CD");
  assert.equal(toRoman(900), "CM");
});

test("toRoman big values", () => {
  assert.equal(toRoman(1994), "MCMXCIV");
  assert.equal(toRoman(3999), "MMMCMXCIX");
});

test("toRoman limits", () => {
  assert.throws(() => toRoman(0), RangeError);
  assert.throws(() => toRoman(-1), RangeError);
  assert.throws(() => toRoman(4000), RangeError);
  assert.throws(() => toRoman(1.5), RangeError);
  assert.throws(() => toRoman("5"), RangeError);
});

test("fromRoman simple and special", () => {
  assert.equal(fromRoman("I"), 1);
  assert.equal(fromRoman("III"), 3);
  assert.equal(fromRoman("IV"), 4);
  assert.equal(fromRoman("IX"), 9);
  assert.equal(fromRoman("XL"), 40);
  assert.equal(fromRoman("MCMXCIV"), 1994);
  assert.equal(fromRoman("MMMCMXCIX"), 3999);
});

test("fromRoman rejects bad letters", () => {
  assert.throws(() => fromRoman("Z"));
  assert.throws(() => fromRoman("XIZ"));
});

test("round trip", () => {
  for (let n = 1; n <= 3999; n += 7) assert.equal(fromRoman(toRoman(n)), n);
});
