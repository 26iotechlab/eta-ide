import test from "node:test";
import assert from "node:assert/strict";
import { chunk, unique, flatten } from "../src/arrays.mjs";

test("chunk splits evenly and with a short last chunk", () => {
  assert.deepEqual(chunk([1, 2, 3, 4], 2), [[1, 2], [3, 4]]);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([1, 2, 3], 1), [[1], [2], [3]]);
  assert.deepEqual(chunk([1, 2], 5), [[1, 2]]);
});

test("chunk of empty array is empty", () => {
  assert.deepEqual(chunk([], 3), []);
});

test("chunk rejects bad sizes", () => {
  assert.throws(() => chunk([1], 0), RangeError);
  assert.throws(() => chunk([1], -2), RangeError);
  assert.throws(() => chunk([1], 1.5), RangeError);
  assert.throws(() => chunk([1], "2"), RangeError);
});

test("unique keeps first occurrences in order", () => {
  assert.deepEqual(unique([3, 1, 3, 2, 1]), [3, 1, 2]);
  assert.deepEqual(unique([]), []);
});

test("unique treats NaN as one value", () => {
  assert.deepEqual(unique([NaN, NaN, 1]), [NaN, 1]);
});

test("flatten default depth is 1", () => {
  assert.deepEqual(flatten([1, [2, [3]]]), [1, 2, [3]]);
});

test("flatten with other depths", () => {
  assert.deepEqual(flatten([1, [2, [3, [4]]]], 2), [1, 2, 3, [4]]);
  assert.deepEqual(flatten([1, [2, [3]]], 0), [1, [2, [3]]]);
  assert.deepEqual(flatten([1, [2, [3, [4]]]], Infinity), [1, 2, 3, 4]);
  assert.deepEqual(flatten([]), []);
});
