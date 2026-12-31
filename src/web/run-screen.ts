// Runs a screen, after looking up the lists, reports and other screens that its rules name.
import type { Rule, ScreenResult } from "../shared/measure-types.ts";
import { IN } from "../shared/measures.ts";
import type { Report, Watchlist } from "../shared/types.ts";
import { api, post } from "./api.ts";
import { readFlags } from "./flags.ts";
import { own } from "./keep.ts";
import { goneFrom, readScreens, type SavedScreen } from "./stored-screens.ts";

/** Where the page has it all from; the test has its own. */
export interface From {
  run(asked: { rules: Rule[]; columns: string[]; sets: Record<string, string[]> }): Promise<ScreenResult>;
  ranking(): Promise<boolean>;
  lists(): Promise<Pick<Watchlist, "id" | "symbols">[]>;
  flags(): ReadonlyMap<string, number>;
  report(name: string): Promise<string[]>;
  screens(): Pick<SavedScreen, "id" | "name" | "rules">[];
}

type Active = () => boolean;

const GONE = "A rule names a list or a screen that is gone. Change or remove that rule.";

export function makeRunner(from: From) {
  /** `within` are the screens that asked for this one, by id. */
  async function screenOf(id: string, active: Active, within: string[]): Promise<string[]> {
    const all = from.screens(), found = all.find((s) => s.id === id);
    if (!found) throw new Error(GONE);
    if (within.includes(id)) {
      const names = [...within.slice(within.indexOf(id)), id].map((one) => `“${all.find((s) => s.id === one)?.name ?? "this screen"}”`);
      throw new Error(`These screens go round in a circle: ${names.join(", ")}. Change one of their rules.`);
    }
    if (!found.rules.length) throw new Error(`“${found.name}”: ${goneFrom(found, [])}`);
    return (await run(found.rules, [], active, [...within, id])).rows.map((r) => r.symbol);
  }

  async function symbolsIn(of: string, active: Active, within: string[]): Promise<string[]> {
    const at = of.indexOf(":"), kind = of.slice(0, at), name = of.slice(at + 1);
    if (kind === "flags") return [...from.flags()].flatMap(([symbol, flag]) => (name === "any" || String(flag) === name ? [symbol] : []));
    if (kind === "report") return from.report(name);
    if (kind === "screen") return screenOf(name, active, within);
    const list = (await from.lists()).find(({ id }) => String(id) === name);
    if (!list) throw new Error(GONE);
    return list.symbols;
  }

  /** The stocks of each list, report and screen that the rules name. */
  async function setsOf(rules: Rule[], active: Active, within: string[] = []): Promise<Record<string, string[]>> {
    const named = [...new Set(rules.flatMap((rule) => (rule.measure === IN ? [rule.of!] : [])))];
    return Object.fromEntries(await Promise.all(named.map(async (of) => [of, await symbolsIn(of, active, within)] as const)));
  }

  async function run(rules: Rule[], columns: string[], active: Active, within: string[] = []): Promise<ScreenResult> {
    const sets = await setsOf(rules, active, within);
    // While the app starts, the measures can come after the page.
    for (let attempt = 0; ; attempt++) {
      const result = await from.run({ rules, columns, sets });
      if (result.asOf || attempt >= 8 || !active()) return result;
      if (!(await from.ranking()) || !active()) return result;
      await new Promise((resolve) => setTimeout(resolve, 750));
      if (!active()) return result;
    }
  }
  return { run, setsOf };
}

/** The places of rules on something that is known of hardly any stock. */
export const scarce = ({ known, total }: Pick<ScreenResult, "known" | "total">) => new Set(known.flatMap((n, i) => (total && n < total / 50 ? [i] : [])));

export const { run: evaluateScreen, setsOf } = makeRunner({
  run: (asked) => post<ScreenResult>("screen", asked),
  ranking: async () => (await api<{ ranking: boolean }>("status")).ranking,
  lists: () => api<Watchlist[]>("watch"),
  flags: () => readFlags(own.getItem("stock-flags")),
  async report(name) {
    const { title, rows, complete } = await api<Report>(`reports/${name}`);
    // "Not in" would let through what is only still missing.
    if (!complete) throw new Error(`A rule goes by “${title}”, which isn't complete yet. Try again when the download is further on.`);
    return rows.map((r) => r.symbol);
  },
  screens: readScreens,
});
