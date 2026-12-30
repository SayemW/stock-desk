// The number of shares on the cover of a report that gives it for each class of shares alone. SEC's collected data has
// none of these; the report's own file does.
import type { CompanyFacts, Fact } from "./facts.ts";
import { classOf, type Classes } from "./class-eps.ts";
import { blocks, inside, periodsOf } from "./filing-facts.ts";
import type { Report } from "./financials.ts";

const COVER = /<dei:EntityCommonStockSharesOutstanding\s([^>]*[^>/])>\s*([\d.]+)\s*</g;

/**
 * Whether one share of each class earns the same. Where the report says otherwise, as Berkshire's does, a sum of the
 * classes is a number of nothing.
 */
export function earnAlike({ facts }: Pick<Classes, "facts">): boolean {
  const said = new Map<string, number>();
  for (const { facts: names } of Object.values(facts)) {
    for (const [tag, { units }] of Object.values(names ?? {}).flatMap(Object.entries) as [string, { units: Record<string, Fact[]> }][]) {
      for (const f of Object.values(units).flat()) {
        const what = `${tag} ${f.start} ${f.end}`, other = said.get(what);
        if (other !== undefined && other !== f.val) return false;
        said.set(what, f.val);
      }
    }
  }
  return true;
}

/** All classes on the cover added, as one fact of the company; none where the cover has the whole, or where the classes don't earn the same. */
export function coverSum(xml: string, cik: number, classes: Pick<Classes, "facts">, { accn, form, filed }: Pick<Report, "accn" | "form" | "filed">): CompanyFacts {
  const names = new Map(blocks(xml, "context").flatMap(([id, text]) => (Number(inside(text, "identifier")) === cik ? [[id, classOf(text)] as const] : [])));
  const days = periodsOf(xml, cik, () => true), latest = new Map<string, { end: string; val: number }>();
  for (const [, attributes, text] of xml.matchAll(COVER)) {
    const where = /\bcontextRef="([^"]+)"/.exec(attributes!)?.[1] ?? "", name = names.get(where), end = days.get(where)?.end;
    if (name === "") return {};
    if (name && end && end >= (latest.get(name)?.end ?? "")) latest.set(name, { end, val: Number(text) });
  }
  if (!latest.size || !earnAlike(classes)) return {};
  const each = [...latest.values()], end = each.map((one) => one.end).sort().at(-1)!;
  return { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end, val: each.reduce((sum, { val }) => sum + val, 0), accn, form, filed }] } } } } };
}

/** The newest report, if SEC's data has no number of shares from its cover. */
export function withoutCover(data: CompanyFacts, reports: readonly Report[]): Report[] {
  const newest = reports.filter((r) => r.form.startsWith("10-")).sort((a, b) => b.filed.localeCompare(a.filed))[0];
  const given = data.facts?.dei?.EntityCommonStockSharesOutstanding?.units.shares ?? [];
  return newest && !given.some((f) => f.accn === newest.accn) ? [newest] : [];
}
