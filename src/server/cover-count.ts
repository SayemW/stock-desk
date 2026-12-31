// The number of shares on the cover of a report that gives it for each class of shares alone. SEC's collected data has
// none of these; the report's own file does.
import type { CompanyFacts, Fact } from "./facts.ts";
import { classOf, kindOf, type Classes } from "./class-eps.ts";
import { byRow } from "./cover-rows.ts";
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

/** What stands on some covers beside the shares and is none, or stands for shares that are there already. */
const isShare = (name: string) => !/prefer|warrant|Notes|deposit|:Adr/i.test(name);

/** Some covers give the whole beside its parts, under a name of its own: the one number that is the sum of all the others. */
const isWholeAmong = (each: readonly { val: number }[], all: number) => each.length > 2 && each.some(({ val }) => val * 2 === all);

/** A cover that gives one class alone may give one that isn't listed, and leave out the one that is. */
const isOther = (names: readonly string[], listed: Classes["cover"]) => names.length === 1 && Object.values(listed).length > 0 && !Object.values(listed).includes(kindOf(names[0]!) ?? "");

const canAdd = (names: readonly string[], classes: Classes) => names.length > 0 && !isOther(names, classes.cover) && earnAlike(classes);

const factOf = (fact: Fact): CompanyFacts => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ ...fact, byClass: true }] } } } } });

/** All classes on the cover added, as one fact of the company, without receipts, which stand for shares that are in there; none where the cover has the whole, or where the classes don't earn the same. */
export function coverSum(xml: string, cik: number, classes: Classes, { accn, form, filed, end: period }: Pick<Report, "accn" | "form" | "filed" | "end">): CompanyFacts {
  const names = new Map(blocks(xml, "context").flatMap(([id, text]) => (Number(inside(text, "identifier")) === cik ? [[id, classOf(text)] as const] : [])));
  const days = periodsOf(xml, cik, () => true), latest = new Map<string, { end: string; val: number }>();
  for (const [, attributes, text] of xml.matchAll(COVER)) {
    const where = /\bcontextRef="([^"]+)"/.exec(attributes!)?.[1] ?? "", name = names.get(where), end = days.get(where)?.end;
    if (name === "") return {};
    if (name && isShare(name) && end && end >= (latest.get(name)?.end ?? "")) latest.set(name, { end, val: Number(text) });
  }
  const counted = byRow(cik, latest);
  if (!canAdd([...counted.keys()], classes)) return {};
  const each = [...counted.values()], all = each.reduce((sum, { val }) => sum + val, 0), day = each.map((one) => one.end).sort().at(-1)!;
  // Some covers have last year in their day. The number is of after the report's period all the same.
  return factOf({ end: day < period ? filed : day, val: isWholeAmong(each, all) ? all / 2 : all, accn, form, filed });
}

/** As many as there are in two years: what a past day, a year's comparison and the estimates go by. */
const REPORTS = 8;

/** Those of the last two years' reports whose cover has no number of shares in SEC's data, newest first. */
export function withoutCover(data: CompanyFacts, reports: readonly Report[]): Report[] {
  const given = new Set((data.facts?.dei?.EntityCommonStockSharesOutstanding?.units.shares ?? []).map((f) => f.accn));
  return reports.filter((r) => r.form.startsWith("10-")).sort((a, b) => b.filed.localeCompare(a.filed)).slice(0, REPORTS).filter((r) => !given.has(r.accn));
}
