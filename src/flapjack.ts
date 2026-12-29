import type { MarkerInfo, MatrixRow } from "./ggtTemplates";

type FlapjackGenotype = { markerNames: string[]; rows: { sample: string; alleles: string[] }[] };

const isCommentLine = (line: string): boolean => /^\s*#/.test(line);

// 連続するタブは空欄を表す。まとめて区切りとみなすと、空欄の後ろの列が左へずれる。
const splitCols = (line: string, tabbed = line.includes("\t")): string[] =>
  tabbed ? line.split("\t").map((v) => v.trim()) : line.trim().split(/\s+/g);

const assertUnique = (names: string[], label: string): void => {
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) throw new Error(`${label} が重複しています: ${name}`);
    seen.add(name);
  }
};

export const parseFlapjackMap = (text: string): MarkerInfo[] => {
  const lines = text.split(/\r?\n/g);
  const markers: MarkerInfo[] = [];
  for (const line of lines) {
    if (isCommentLine(line)) continue;
    const cols = splitCols(line);
    if (cols.length < 3) continue;
    const name = cols[0];
    const chr = cols[1];
    if (!name || !chr) continue;
    const pos = cols[2] ? Number(cols[2]) : Number.NaN;
    markers.push({ name, chr, pos: Number.isFinite(pos) ? pos : undefined });
  }
  if (!markers.length) throw new Error("Flapjack MAP が空/不正です（marker chr pos のTSVを貼ってください）。");
  assertUnique(markers.map((m) => m.name), "MAP のマーカー名");
  return markers;
};

export const parseFlapjackGenotype = (text: string): FlapjackGenotype => {
  const lines = text.split(/\r?\n/g).map((v) => v.replace(/\r/g, "")).filter((v) => v.trim().length > 0);
  const data = lines.filter((l) => !isCommentLine(l));
  if (data.length < 2) throw new Error("Flapjack GENOTYPE はヘッダ+1行以上が必要です。");

  const tabbed = data[0].includes("\t");
  const header = splitCols(data[0], tabbed);
  while (header.length > 1 && !header[header.length - 1]) header.pop();
  if (header.length < 2) throw new Error("Flapjack GENOTYPE ヘッダが不正です（1列目=サンプル名、以降=marker）。");
  const markerNames = header.slice(1);
  if (markerNames.some((v) => !v)) throw new Error("GENOTYPE のマーカー名が空欄です。");
  assertUnique(markerNames, "GENOTYPE のマーカー名");

  const rows = data.slice(1).map((line) => {
    const cols = splitCols(line, tabbed);
    const sample = (cols[0] || "").trim();
    if (!sample) throw new Error(`Flapjack GENOTYPE の行にサンプル名がありません: ${line.slice(0, 60)}`);
    const alleles = cols.slice(1);
    while (alleles.length > markerNames.length && !alleles[alleles.length - 1]) alleles.pop();
    if (alleles.length !== markerNames.length) {
      throw new Error(
        `Flapjack GENOTYPE の列数が合いません: ${sample} の遺伝子型は ${alleles.length} 列、ヘッダのマーカーは ${markerNames.length} 個です。欠測は空欄のままタブを残すか「-」を入れてください。`,
      );
    }
    return { sample, alleles: alleles.map((v) => v || "-") };
  });
  assertUnique(rows.map((r) => r.sample), "GENOTYPE のサンプル名");
  return { markerNames, rows };
};

const chrSortKey = (chr: string): { kind: "num" | "str"; n: number; s: string } => {
  const cleaned = chr.trim().replace(/^chr/i, "");
  const n = Number.parseInt(cleaned, 10);
  if (Number.isFinite(n)) return { kind: "num", n, s: "" };
  return { kind: "str", n: Number.POSITIVE_INFINITY, s: cleaned };
};

const parseAlleleSet = (raw: string): Set<string> => {
  const s = raw.trim().toUpperCase();
  const parts = s.replace(/\s+/g, "").split(/[\/|]/g);
  if (parts.some((v) => ["", "-", "NA", "N", "NN", ".", "0"].includes(v))) return new Set();
  return new Set(parts);
};

const classifyAbh = (alleles: Set<string>, parentA: Set<string>, parentB: Set<string>): string => {
  if (!alleles.size) return "-";
  // 同じアレルを両親に数えたり、未知のアレルを無視して片親型にしない。
  if (parentA.size !== 1 || parentB.size !== 1) return "-";
  let hasA = false;
  let hasB = false;
  for (const allele of alleles) {
    if (parentA.has(allele) === parentB.has(allele)) return "-";
    if (parentA.has(allele)) hasA = true;
    else hasB = true;
  }
  if (hasA && hasB) return "H";
  if (hasA) return "A";
  if (hasB) return "B";
  return "-";
};

export const makeAbhMatrixFromFlapjack = (args: {
  mapText: string;
  genotypeText: string;
  parentA?: string;
  parentB?: string;
}): { markers: MarkerInfo[]; rows: MatrixRow[]; sampleNames: string[]; parentA: string; parentB: string } => {
  const mapMarkers = parseFlapjackMap(args.mapText);
  const geno = parseFlapjackGenotype(args.genotypeText);

  const genoIndex = new Map<string, number>();
  for (let i = 0; i < geno.markerNames.length; i += 1) genoIndex.set(geno.markerNames[i], i);

  const common = mapMarkers.filter((m) => genoIndex.has(m.name));
  if (!common.length) throw new Error("MAP と GENOTYPE のマーカーが一致しません（同じ marker 名が必要です）。");

  const markers = common
    .map((m): MarkerInfo => ({ ...m }))
    .sort((a, b) => {
      const ca = a.chr || "ZZ";
      const cb = b.chr || "ZZ";
      const ka = chrSortKey(ca);
      const kb = chrSortKey(cb);
      if (ka.kind !== kb.kind) return ka.kind === "num" ? -1 : 1;
      if (ka.kind === "num" && ka.n !== kb.n) return ka.n - kb.n;
      if (ka.kind === "str" && ka.s !== kb.s) return ka.s.localeCompare(kb.s);
      if (ca !== cb) return ca.localeCompare(cb);
      const pa = Number.isFinite(a.pos ?? Number.NaN) ? (a.pos as number) : Number.POSITIVE_INFINITY;
      const pb = Number.isFinite(b.pos ?? Number.NaN) ? (b.pos as number) : Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });

  const markerOrder = markers.map((m) => genoIndex.get(m.name) as number);
  const alleleRows = geno.rows.map((r) => ({
    sample: r.sample,
    alleles: markerOrder.map((idx) => r.alleles[idx] || "-"),
  }));

  const sampleNames = alleleRows.map((r) => r.sample);
  const parentA = args.parentA || sampleNames[0];
  const parentB = args.parentB || sampleNames[1];
  if (parentA && parentA === parentB) throw new Error("親Aと親Bには異なるサンプルを指定してください。");
  if (!parentA || !parentB) throw new Error("GENOTYPE に親（2サンプル）を含めるか、親A/親Bを指定してください。");

  const rowA = alleleRows.find((r) => r.sample === parentA);
  const rowB = alleleRows.find((r) => r.sample === parentB);
  if (!rowA || !rowB) throw new Error("指定した親が GENOTYPE に見つかりません。「解析」を押し、親を選び直してください。");

  const parentASets = rowA.alleles.map(parseAlleleSet);
  const parentBSets = rowB.alleles.map(parseAlleleSet);

  const rows: MatrixRow[] = alleleRows.map((r) => {
    const codes = r.alleles.map((v, i) => classifyAbh(parseAlleleSet(v), parentASets[i], parentBSets[i]));
    // 親A自身をAと判定できない列では、両隣からも親型を補わない。
    if (r === rowA) codes.forEach((code, i) => {
      if (code !== "A") markers[i].uninformative = true;
    });
    return { sample: r.sample, codes };
  });

  return { markers, rows, sampleNames, parentA, parentB };
};

