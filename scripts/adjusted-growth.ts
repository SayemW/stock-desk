// Why companies with adjusted earnings have no growth of them over three years: held back, since two figures
// speak against each other, or not there to be read. Only our own words go into a log, none of a release.
import { named } from "./adjusted-behind.ts";
import { daysBetween } from "../src/shared/periods.ts";

/** Up to here a missing sum is of the newest quarters, and beyond of those three years before. */
const TWO_YEARS = 730;
/** "four quarters: none; 12 months to 2025-12-31: no release": what the growth lacks. */
const LACKS = /^four quarters: none; \d+ months to (\d{4}-\d\d-\d\d): ([^;]*)/;

function lackOf(how: string): string {
  if (/^not sure: /.test(how)) return "not sure";
  if (/^(?:no release|no exhibit)/.test(how)) return "no release found";
  return /^no (?:adjusted )?EPS in its tables/.test(how) ? "gave none" : "without the year before";
}

function reasonOf({ newest, how }: { newest: string; how: string }): string {
  const lacks = LACKS.exec(how);
  if (lacks) return `${Math.abs(daysBetween(lacks[1]!, newest)) > TWO_YEARS ? "three years before" : "newest quarters"}: ${lackOf(lacks[2]!)}`;
  return how.startsWith("not sure: ") ? `held back: ${how.slice("not sure: ".length)}` : how || "no reason kept";
}

export function growthSummary(all: readonly { symbol: string; newest: string; how: string; eight: boolean }[]): string {
  const by = [...Map.groupBy(all, reasonOf)].sort((a, b) => b[1].length - a[1].length);
  const eight = (of: typeof all) => of.filter((one) => one.eight).map((one) => one.symbol);
  const lines = by.map(([why, of]) => `  ${why}: ${of.length}, with all eight quarters ${named(eight(of))}`);
  return [`Adjusted earnings without a growth over three years: ${all.length} companies, ${eight(all).length} with all eight quarters`, ...lines].join("\n");
}
