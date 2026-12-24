import assert from "node:assert/strict";
import test from "node:test";
import { makeAbhMatrixFromFlapjack, parseFlapjackGenotype, parseFlapjackMap } from "../src/flapjack.ts";

const MAP = "# fjFile = MAP\nM1\t1\t1\nM2\t1\t2\nM3\t1\t3\nM4\t1\t4\n";
const genotype = (...rows) => ["# fjFile = GENOTYPE", "\tM1\tM2\tM3\tM4", "PA\tA\tA\tA\tA", "PB\tT\tT\tT\tT", ...rows].join("\n");
const codes = (text, sample) => {
  const { markers, rows } = makeAbhMatrixFromFlapjack({ mapText: MAP, genotypeText: text, parentA: "PA", parentB: "PB" });
  assert.deepEqual(markers.map((m) => m.name), ["M1", "M2", "M3", "M4"]);
  return rows.find((r) => r.sample === sample).codes;
};

test("a blank genotype is missing and does not shift later markers", () => {
  assert.deepEqual(codes(genotype("S1\tA\t\tT\tA"), "S1"), ["A", "-", "B", "A"]);
  assert.deepEqual(codes(genotype("S1\tA\t\t\tT"), "S1"), ["A", "-", "-", "B"]);
  assert.deepEqual(codes(genotype("S1\t\tT\tA\tT"), "S1"), ["-", "B", "A", "B"]);
  assert.deepEqual(codes(genotype("S1\tT\tA\tT\t"), "S1"), ["B", "A", "B", "-"]);
});

test("a completely blank sample stays missing", () => {
  assert.deepEqual(codes(genotype("S1\t\t\t\t"), "S1"), ["-", "-", "-", "-"]);
});

test("a row whose column count differs from the header is rejected with its sample name", () => {
  assert.throws(() => parseFlapjackGenotype(genotype("S1\tA\tT\tA")), /S1.*3 列.*4 個/);
  assert.throws(() => parseFlapjackGenotype(genotype("S1\tA\tT\tA\tA\tT")), /S1.*5 列.*4 個/);
});

test("trailing tabs do not add columns", () => {
  assert.deepEqual(parseFlapjackGenotype("\tM1\tM2\t\nS1\tA\tT\t\t\n"),
    { markerNames: ["M1", "M2"], rows: [{ sample: "S1", alleles: ["A", "T"] }] });
});

test("a single tab-delimited marker and space-delimited input are still accepted", () => {
  const single = { markerNames: ["M1"], rows: [{ sample: "S1", alleles: ["A"] }] };
  assert.deepEqual(parseFlapjackGenotype("\tM1\nS1\tA\n"), single);
  assert.deepEqual(parseFlapjackGenotype("sample M1\nS1 A\n"), single);
  // 角の見出しが無い空白区切りは、マーカー名が 1 つずれるため受け付けない
  assert.throws(() => parseFlapjackGenotype("  M1 M2\nS1 A T\n"), /列数/);
});

test("blank map cells do not shift the chromosome or position", () => {
  assert.deepEqual(parseFlapjackMap("M1\t1\t5\nM2\t\t7\textra\nM3\t2\t\textra\n"),
    [{ name: "M1", chr: "1", pos: 5 }, { name: "M3", chr: "2", pos: undefined }]);
});
