// How ratings are compared and written down for the reference script.

/** From the worst to the best. */
export const STEPS = ["E", "D-", "D", "D+", "C-", "C", "C+", "B-", "B", "B+", "A-", "A", "A+"];
export const stepOf = (letter: string) => STEPS.indexOf(letter);

/** Always the same half for a symbol: formulas are fitted on the one and judged on the other. */
export function isFitted(symbol: string): boolean {
  let hash = 7;
  for (const c of symbol) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return ((hash ^ (hash >>> 7)) & 1) === 0;
}

export interface Pair { symbol: string; ours: number; theirs: number }

export function pairs(ours: ReadonlyMap<string, number | null>, theirs: ReadonlyMap<string, number>, keep: (symbol: string) => boolean = () => true): Pair[] {
  return [...theirs].flatMap(([symbol, value]) => {
    const own = ours.get(symbol);
    return own == null || !keep(symbol) ? [] : [{ symbol, ours: own, theirs: value }];
  });
}

const share = (list: readonly Pair[], test: (p: Pair) => boolean) => (list.length ? `${Math.round((100 * list.filter(test).length) / list.length)}%` : "-");
export const within = (list: readonly Pair[], most: number) => share(list, (p) => Math.abs(p.ours - p.theirs) <= most);
export const meanGap = (list: readonly Pair[]) => list.reduce((sum, p) => sum + Math.abs(p.ours - p.theirs), 0) / list.length;
/** Above 0 where ours are higher. */
const lean = (list: readonly Pair[]) => list.reduce((sum, p) => sum + p.ours - p.theirs, 0) / list.length;
export const fixed = (value: number, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : "-");

export const GAP_HEAD = ["stocks", "same", "within 1", "within 5", "mean gap", "ours higher by"];
export const gapCells = (list: readonly Pair[]) => [String(list.length), within(list, 0), within(list, 1), within(list, 5), fixed(meanGap(list)), fixed(lean(list))];

/** Columns under each other: the first to the left, the others to the right. */
export function table(rows: readonly (readonly string[])[]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => (row[i] ?? "").length)));
  return rows.map((row) => row.map((cell, i) => (i ? cell.padStart(widths[i]!) : cell.padEnd(widths[i]!))).join("  ").trimEnd()).join("\n");
}

/** The stocks furthest off, as "SYMBOL ours/theirs". */
export function furthest(list: readonly Pair[], show: (value: number) => string = String, count = 20): string {
  const worst = list.filter((p) => p.ours !== p.theirs).sort((a, b) => Math.abs(b.ours - b.theirs) - Math.abs(a.ours - a.theirs) || a.symbol.localeCompare(b.symbol)).slice(0, count);
  const cells = worst.map((p) => `${p.symbol} ${show(p.ours)}/${show(p.theirs)}`);
  const lines = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => "  " + cells.slice(i * 7, i * 7 + 7).join("  "));
  return ["Furthest off, ours/theirs:", ...lines].join("\n");
}

/** Each variant judged on both halves; the one with the smallest gap on the first is marked. */
export function variants(tried: readonly (readonly [name: string, ours: ReadonlyMap<string, number | null>])[], theirs: ReadonlyMap<string, number>,
  keep: (symbol: string) => boolean = () => true): string {
  const rows = tried.map(([name, ours]) => ({ name, fit: pairs(ours, theirs, (s) => keep(s) && isFitted(s)), other: pairs(ours, theirs, (s) => keep(s) && !isFitted(s)) }));
  if (rows.every((r) => !r.fit.length || !r.other.length)) return "Too few stocks to say anything.";
  const best = rows.reduce((a, b) => (meanGap(b.fit) < meanGap(a.fit) ? b : a));
  return table([["", "gap on half 1", ...GAP_HEAD.map((h) => (h === "stocks" ? "half 2: stocks" : h))],
    ...rows.map((r) => [`${r === best ? "* " : "  "}${r.name}`, fixed(meanGap(r.fit), 2), ...gapCells(r.other)])]);
}
