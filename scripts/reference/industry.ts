// Question 5: whether a group's letter is off because of its index or because of who is in it.
import { groupLetter } from "../../src/shared/formulas.ts";
import type { Ours } from "./ours.ts";
import { fixed, furthest, GAP_HEAD, gapCells, stepOf, STEPS, table, type Pair } from "./text.ts";

/** From the best to the worst. */
const LETTERS = STEPS.toReversed();
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[(list.length - 1) >> 1]!;

export interface GroupCheck { name: string; stocks: number; ours: string; theirs: string; steps: number; alike: number; cause: "agrees" | "index" | "members" | "too few" }

/** One or two stocks can't tell whether it's the group or its members. */
function causeOf(stocks: number, alike: number, steps: number): GroupCheck["cause"] {
  if (stocks < 3) return "too few";
  if (alike < 0.7) return "members";
  return Math.abs(steps) <= 1 ? "agrees" : "index";
}

/**
 * `groups` are ours with their letter and members, `theirs` the reference's letter by symbol. Where
 * their letters are alike within one of our groups, the group holds together there too and its index is
 * what differs; where they are spread, it is who is in it. `steps` above 0: ours is the better letter.
 */
export function industryCheck(groups: readonly { name: string; letter: string; members: readonly string[] }[], theirs: ReadonlyMap<string, string>) {
  let stocks = 0, close = 0, tested = 0, best = 0;
  const rows: GroupCheck[] = [];
  for (const { name, letter, members } of groups) {
    const own = LETTERS.indexOf(letter);
    const steps = members.flatMap((s) => { const i = LETTERS.indexOf(theirs.get(s) ?? ""); return i < 0 ? [] : [i]; });
    if (own < 0 || !steps.length) continue;
    stocks += steps.length;
    close += steps.filter((i) => Math.abs(i - own) <= 1).length;
    // The most our groups could reach: the letter of the group's other members, tried on each one.
    if (steps.length > 1) steps.forEach((i, at) => { tested++; if (Math.abs(i - middle(steps.toSpliced(at, 1))) <= 1) best++; });
    const mid = middle(steps), alike = steps.filter((i) => Math.abs(i - mid) <= 1).length / steps.length;
    rows.push({ name, stocks: steps.length, ours: letter, theirs: LETTERS[mid]!, steps: mid - own, alike, cause: causeOf(steps.length, alike, mid - own) });
  }
  return { stocks, withinOne: close / stocks, ceiling: best / tested, rows: rows.sort((a, b) => b.stocks * Math.abs(b.steps) - a.stocks * Math.abs(a.steps)) };
}

export function industryReport({ groups }: Ours, theirs: ReadonlyMap<string, string>): string[] {
  const lettered = groups.map((g) => ({ name: g.name, letter: groupLetter(g.rank, g.of), members: g.members.map((m) => m.symbol) }));
  const { stocks, withinOne, ceiling, rows } = industryCheck(lettered, theirs);
  if (!stocks) return ["No stocks in common."];
  const pairs = lettered.flatMap((g) => g.members.flatMap((symbol): Pair[] => (theirs.has(symbol) ? [{ symbol, ours: stepOf(g.letter), theirs: stepOf(theirs.get(symbol)!) }] : [])));
  const count = (cause: GroupCheck["cause"]) => { const those = rows.filter((r) => r.cause === cause); return `${those.length} groups with ${those.reduce((sum, r) => sum + r.stocks, 0)} stocks`; };
  return [
    table([["", ...GAP_HEAD], ["steps from letter to letter", ...gapCells(pairs)]]),
    `Within one step: ${fixed(100 * withinOne)}%. The most our groups could reach with a perfect index: ${fixed(100 * ceiling)}%.`,
    `The letter agrees: ${count("agrees")}. Alike there, but another letter (the index): ${count("index")}. Mixed there (who is in it): ${count("members")}. With under 3 stocks in the file: ${count("too few")}.`,
    "The 25 groups that cost the most. Theirs is the middle letter; alike is the share of its stocks within one step of that:",
    table([["", "stocks", "ours", "theirs", "alike", "cause"], ...rows.filter((r) => r.steps || r.cause !== "agrees").slice(0, 25).map((r) => [r.name, String(r.stocks), r.ours, r.theirs, `${Math.round(100 * r.alike)}%`, r.cause])]),
    furthest(pairs, (step) => STEPS[step]!),
  ];
}
