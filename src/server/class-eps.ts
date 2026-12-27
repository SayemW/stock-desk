// Earnings per share that a company files for each of its classes of shares and not for all of them together.
// SEC's collected data has none of these; the report's own file does.
import type { CompanyFacts, Fact } from "./facts.ts";
import { blocks, inside, periodsOf, unitsOf } from "./filing-facts.ts";
import type { Report } from "./financials.ts";

/** Which class trades under which symbol by the report's cover, and the figures of each class: both by `kindOf`. */
export interface Classes { cover: Record<string, string>; facts: Record<string, CompanyFacts> }

/** What names a class of shares, or of a partnership's units. */
const AXES = /:(?:StatementClassOfStockAxis|CapitalUnitsByClassAxis|LimitedPartnersCapitalAccountByClassAxis|ClassesOfShareCapitalAxis)$/;
const PER_SHARE = /<(us-gaap|ifrs-full):(EarningsPerShare(?:Diluted|BasicAndDiluted|Basic)|NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted|(?:Diluted|BasicAndDiluted|Basic)EarningsLossPerShare)\s([^>]*[^>/])>\s*(-?[\d.]+)\s*</g;

/**
 * The class that a title or a name speaks of: "Class A Common Stock" and "CommonClassAMember" are "A", "Common Stock" is
 * "common", a receipt for shares abroad "ADS". Null for preferred shares and notes, and for two classes in one.
 */
export function kindOf(words: string): string | null {
  if (/preferred|preference|\bnotes?\b|debenture|warrant|\brights?\b/i.test(words)) return null;
  if (/american\s?deposit|\bAD[SR]s?\b|:AdrMember/i.test(words)) return "ADS";
  const letters = new Set([...words.matchAll(/(?:[Cc]lass|CLASS|[Ss]eries|SERIES)[\s-]*([A-Z])[\s-]?(\d?)(?![a-z])/g)].map(([, letter, number]) => letter! + number!));
  return letters.size > 1 ? null : [...letters][0] ?? "common";
}

/** "BRK-B", "CRD/B" and "BRK.B" are one symbol. */
const plain = (symbol: string) => symbol.trim().toUpperCase().replace(/[-/ ]/g, ".");
const refOf = (attributes: string, name: string) => new RegExp(`\\b${name}="([^"]+)"`).exec(attributes)?.[1] ?? "";
const inWords = (text: string) => text.replace(/&#(?:160|xA0);|&nbsp;/gi, " ");

/** The class a part of the file is of, by its name there; "" if of the company as a whole, null if it's of anything else besides. */
function classOf(context: string): string | null {
  const all = [...context.matchAll(/<(?:\w+:)?(explicit|typed)Member\s[^>]*?\bdimension="([^"]+)"[^>]*>\s*([^<\s]*)/g)], [only] = all;
  if (!only) return "";
  return all.length === 1 && only[1] === "explicit" && AXES.test(only[2]!) ? only[3]! : null;
}

/** The class of each symbol on the cover, by the title that stands with it. */
function coverOf(xml: string): Record<string, string> {
  const said = (tag: string) => [...xml.matchAll(new RegExp(`<dei:${tag}\\s([^>]*[^>/])>\\s*([^<]+?)\\s*<`, "g"))].map(([, attributes, text]) => [refOf(attributes!, "contextRef"), text!] as const);
  const titles = new Map([...said("Security12gTitle"), ...said("Security12bTitle")]);
  return Object.fromEntries(said("TradingSymbol").flatMap(([where, symbol]) => {
    const kind = kindOf(inWords(titles.get(where) ?? "preferred"));
    return kind ? [[plain(symbol), kind] as const] : [];
  }));
}

/** The earnings per share in a report's own file, by class. */
export function classesIn(xml: string, cik: number, { accn, form, filed }: Pick<Report, "accn" | "form" | "filed">): Classes {
  const names = new Map(blocks(xml, "context").flatMap(([id, text]) => (Number(inside(text, "identifier")) === cik ? [[id, classOf(text)] as const] : [])));
  const periods = periodsOf(xml, cik, (text) => Boolean(classOf(text))), units = unitsOf(xml), byName: Record<string, NonNullable<CompanyFacts["facts"]>> = {};
  for (const [, taxonomy, tag, attributes, text] of xml.matchAll(PER_SHARE)) {
    const where = refOf(attributes!, "contextRef"), when = periods.get(where), unit = units.get(refOf(attributes!, "unitRef"));
    if (!when || !unit) continue;
    const fact: Fact = { ...when, val: Number(text), accn, form, filed };
    ((((byName[names.get(where)!] ??= {})[taxonomy!] ??= {})[tag!] ??= { units: {} }).units[unit] ??= []).push(fact);
  }
  const kinds = Object.keys(byName).map((name) => [name, kindOf(name)] as const);
  // Two of one kind: nothing tells which is meant.
  const told = kinds.filter(([, kind]) => kind && kinds.filter((other) => other[1] === kind).length === 1);
  return { cover: coverOf(xml), facts: Object.fromEntries(told.map(([name, kind]) => [kind!, { facts: byName[name]! }])) };
}

/**
 * The figures of the class that trades under `symbol`, from the newest report on: all of one class, as another one may earn
 * many times as much a share. Of a report whose cover gives the symbol another class there are none.
 */
export function ofSymbol(reports: readonly Classes[], symbol: string): CompanyFacts[] {
  const kindIn = ({ cover }: Classes) => cover[plain(symbol)], kind = reports.map(kindIn).find(Boolean);
  return kind ? reports.flatMap((one) => (kindIn(one) === kind && one.facts[kind] ? [one.facts[kind]] : [])) : [];
}
