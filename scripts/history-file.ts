// The kept history between the step that has the host's key and the one that asks Yahoo: files in a folder outside
// the checkout, for this run alone. They hold prices.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GivenDay } from "./given-days.ts";
import type { Evening, Kept } from "./history-form.ts";
import { pack, unpack, type Packed } from "../src/server/packed.ts";
import type { RawStock } from "../src/shared/kept.ts";

/** What was there before the evening, and what the evening adds. */
const FILES = { kept: "kept", evening: "evening", given: "given" };

/** A line for each stock, as all in one would be longer than a text may be, and before them one for the rest. */
function save(folder: string, file: string, rest: object, stocks: ReadonlyMap<string, RawStock>): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, file), [rest, ...[...stocks].map(([symbol, stock]) => [symbol, pack(stock)])].map((line) => JSON.stringify(line)).join("\n"), { mode: 0o600 });
}

function load<Rest>(folder: string, file: string): { rest: Rest; stocks: Map<string, RawStock> } | null {
  if (!existsSync(join(folder, file))) return null;
  const [first, ...lines] = readFileSync(join(folder, file), "utf8").split("\n");
  return { rest: JSON.parse(first!) as Rest, stocks: new Map(lines.map((line) => {
    const [symbol, stock] = JSON.parse(line) as [string, Packed];
    return [symbol, unpack(stock)];
  })) };
}

export const saveKept = (folder: string, { stocks, ...rest }: Kept): void => save(folder, FILES.kept, rest, stocks);
export function loadKept(folder: string): Kept | null {
  const all = load<Omit<Kept, "stocks">>(folder, FILES.kept);
  return all && { ...all.rest, stocks: all.stocks };
}

/** Days given from outside, for the evening to put in where they're lacking. */
export function saveGiven(folder: string, days: readonly GivenDay[]): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, FILES.given), JSON.stringify(days), { mode: 0o600 });
}
export const loadGiven = (folder: string) => (existsSync(join(folder, FILES.given)) ? JSON.parse(readFileSync(join(folder, FILES.given), "utf8")) as GivenDay[] : []);

type Rest = Omit<Evening, "whole" | "changed"> & { changed: [string, Evening["changed"] extends ReadonlyMap<string, infer Days> ? Days : never][] };
export const saveEvening = (folder: string, { whole, changed, ...rest }: Evening): void => save(folder, FILES.evening, { ...rest, changed: [...changed] } satisfies Rest, whole);
export function loadEvening(folder: string): Evening | null {
  const all = load<Rest>(folder, FILES.evening);
  return all && { ...all.rest, whole: all.stocks, changed: new Map(all.rest.changed) };
}
