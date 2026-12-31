// The equity that belongs to a company's owners, which its profit is held against. Partnerships and LLCs have labels of their own for it.
import { credible, type CompanyFacts, type Fact } from "./facts.ts";

const OWN = ["us-gaap:StockholdersEquity", "ifrs-full:EquityAttributableToOwnersOfParent"];
const PARTNERS = ["us-gaap:PartnersCapital"];
/** Behind all others: beside a whole it can be what the members had before the company went public. */
const MEMBERS = ["us-gaap:MembersEquity"];
/** With what others hold of its subsidiaries. */
const WHOLE = [
  "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "ifrs-full:Equity",
  "us-gaap:PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest",
];
const OTHERS = [
  "us-gaap:MinorityInterest", "ifrs-full:NoncontrollingInterests",
  "us-gaap:PartnersCapitalAttributableToNoncontrollingInterest", "us-gaap:MembersEquityAttributableToNoncontrollingInterest",
];

const newest = (facts: readonly Fact[]) => facts.reduce<Fact | undefined>((a, b) => (a && a.filed > b.filed ? a : b), undefined);

/**
 * On the last day of a fiscal year: as filed, or else the whole less the part of others, both out of one report. Where no
 * report gives that part, it's what partners hold, or the whole: most such companies have no part of others.
 */
export function ownersEquity(data: CompanyFacts, currency: string, end: string | undefined): number | null {
  const on = (tags: readonly string[]) => credible(data, tags, currency).map((list) => list.filter((f) => f.end === end && !f.start)).find((list) => list.length) ?? [];
  const whole = on(WHOLE), others = credible(data, OTHERS, currency).flat().filter((f) => f.end === end && !f.start);
  const partIn = (f: Fact) => others.find((o) => o.accn === f.accn && o.filed === f.filed);
  const less = whole.flatMap((f) => { const part = partIn(f); return part ? [{ ...f, val: f.val - part.val }] : []; });
  const found = [on(OWN), less, on(PARTNERS), whole, on(MEMBERS)].find((list) => list.length);
  return found ? newest(found)!.val : null;
}
