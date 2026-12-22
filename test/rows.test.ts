import assert from "node:assert/strict";
import { test } from "node:test";
import type { Company } from "../src/shared/types.ts";

const { aboutCompany } = await import("../src/server/stock.ts");
const company = (more: Partial<Company>) => ({ symbol: "A", industry: "Semiconductors", shares: 2e9, ...more }) as Company;

test("a row has the company's market value and business before all stocks are measured", () => {
  assert.deepEqual(aboutCompany(company({}), 150), { marketValue: 3e11, description: "Semiconductors" });
});

test("what isn't known of a company is blank, and nothing is said of one that isn't stored", () => {
  assert.deepEqual(aboutCompany(company({ shares: null, industry: "" }), 150), { marketValue: null, description: null });
  assert.equal(aboutCompany(company({}), 150, true).marketValue, null);
  assert.deepEqual(aboutCompany(undefined, 150), {});
});
