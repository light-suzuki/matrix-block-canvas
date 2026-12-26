import assert from "node:assert/strict";
import test from "node:test";
import { hammingDistance, resolveRegionByChrPos, resolveRegionByIndex, sortRowsBySimilarity } from "../src/matrixOps.ts";

test("empty or discontiguous selections never include unrelated markers", () => {
  const markers = [{ chr: "1", pos: 10 }, { chr: "2" }, { chr: "1", pos: 30 }];
  assert.equal(resolveRegionByChrPos(markers, { chr: "1", startPos: 11, endPos: 29 }), null);
  assert.equal(resolveRegionByChrPos(markers, { chr: "1" }), null);
  assert.deepEqual(resolveRegionByChrPos(markers, { chr: "1", startPos: 30, endPos: 30 }), { start: 2, end: 3 });
  assert.deepEqual(resolveRegionByChrPos(markers, { chr: "2" }), { start: 1, end: 2 });
  assert.deepEqual(resolveRegionByIndex({ total: 3, start1: 1, end1: 3 }), { start: 0, end: 3 });
  assert.equal(resolveRegionByIndex({ total: 3, start1: 4, end1: 5 }), null);
  assert.equal(resolveRegionByIndex({ total: 3, start1: 3, end1: 2 }), null);
});

test("only jointly called markers contribute to a distance", () => {
  assert.equal(hammingDistance(["A", "B"], ["B", "A"]), 1);
  assert.equal(hammingDistance(["H", "B"], ["H", "A"]), 0.5);
  assert.equal(hammingDistance(["A", "B"], ["A", "-"]), 0);
  assert.equal(hammingDistance(["A", "-"], ["N", "B"]), null);
  assert.equal(hammingDistance([], []), null);
  assert.equal(hammingDistance(["A"], ["A", "B"]), null);
});

test("unscored samples follow even a complete mismatch and retain their input order", () => {
  const rows = [
    { sample: "ref", codes: ["A", "-"] },
    { sample: "B-missing", codes: ["-", "H"] },
    { sample: "Z-different", codes: ["B", "H"] },
    { sample: "A-missing", codes: ["N", "B"] },
    { sample: "same", codes: ["A", "B"] },
  ];
  assert.deepEqual(sortRowsBySimilarity(rows, "ref").map(r => r.sample),
    ["ref", "same", "Z-different", "B-missing", "A-missing"]);
});
