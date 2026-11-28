import assert from "node:assert/strict";
import test from "node:test";
import { hammingDistance, sortRowsBySimilarity } from "../src/matrixOps.ts";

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
