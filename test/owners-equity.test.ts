import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyFacts } from "../src/server/facts.ts";
import { ownersEquity } from "../src/server/owners-equity.ts";

const END = "2025-12-31";
const WHOLE = "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", PARTNERS_WHOLE = "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest";
type Filed = readonly [val: number, filed?: string, end?: string];
/** Each label with what was filed for it, by default in the year's own report. */
const equity = (labels: Record<string, readonly Filed[]>, taxonomy = "us-gaap") => ownersEquity({ facts: { [taxonomy]: Object.fromEntries(Object.entries(labels).map(([label, list]) =>
  [label, { units: { USD: list.map(([val, filed = "2026-02-20", end = END]) => ({ end, val, filed, accn: filed })) } }])) } } as CompanyFacts, "USD", END);

test("the owners' equity is as filed, else the whole less the part of others", () => {
  assert.equal(equity({ StockholdersEquity: [[900]], [WHOLE]: [[1000]], MinorityInterest: [[80]] }), 900);
  assert.equal(equity({ [WHOLE]: [[1000]], MinorityInterest: [[80]] }), 920);
  assert.equal(equity({ [WHOLE]: [[1000]], MinorityInterest: [[-80]] }), 1080);
  assert.equal(equity({ Equity: [[1000]], NoncontrollingInterests: [[80]] }, "ifrs-full"), 920);
  assert.equal(equity({ [WHOLE]: [[1000]] }), 1000, "most companies without a part of others have none");
  assert.equal(equity({ MinorityInterest: [[80]] }), null);
});

test("the two are of one report and one day", () => {
  // A later report has the whole put right for that day, without the part of others, as in its statement of equity.
  assert.equal(equity({ [WHOLE]: [[1000], [1100, "2027-02-20"]], MinorityInterest: [[80]] }), 920);
  assert.equal(equity({ [WHOLE]: [[1000], [1100, "2027-02-20"]], MinorityInterest: [[80], [90, "2027-02-20"]] }), 1010);
  assert.equal(equity({ [WHOLE]: [[1000]], MinorityInterest: [[80, "2026-02-20", "2024-12-31"]] }), 1000);
});

test("partnerships and LLCs have labels of their own", () => {
  assert.equal(equity({ PartnersCapital: [[700]], [PARTNERS_WHOLE]: [[750]] }), 700);
  assert.equal(equity({ [PARTNERS_WHOLE]: [[750]], PartnersCapitalAttributableToNoncontrollingInterest: [[-50]] }), 800);
  assert.equal(equity({ MembersEquity: [[600]] }), 600);
  // GEN Restaurant Group's: what stands under the members' label isn't what the shareholders have.
  assert.equal(equity({ [WHOLE]: [[26.5]], MinorityInterest: [[14]], MembersEquity: [[1.5]] }), 12.5);
});
