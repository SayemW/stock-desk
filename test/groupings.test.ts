import assert from "node:assert/strict";
import { test } from "node:test";
import { assignGroups, theme } from "../src/shared/groupings.ts";
import { leaders, listingShares, rankGroups } from "../src/shared/groups.ts";

test("codes go to our themes, the narrower range first", () => {
  assert.deepEqual(
    [["A", "3674"], ["B", "3571"], ["C", "1040"], ["D", "6770"], ["N", ""], ["V", "7389"], ["F", "7389"]].map(([s, c]) => theme(s!, c!)),
    ["Chips", "Computers and hardware", "Gold and silver", "", "", "Payments", "Business services"],
  );
});

test("large companies are kept apart only where both sides are well filled", () => {
  const company = (i: number, sic: string, marketValue: number) => ({ symbol: `${sic}-${i}`, sic, marketValue });
  const groups = assignGroups([
    ...Array.from({ length: 5 }, (_, i) => company(i, "2834", 50e9)),
    ...Array.from({ length: 5 }, (_, i) => company(i + 5, "2834", 1e9)),
    company(0, "5411", 50e9), company(1, "5411", 1e9),
  ]);
  assert.equal(groups.get("2834-0"), "Drug makers: large");
  assert.equal(groups.get("2834-5"), "Drug makers: smaller");
  assert.equal(groups.get("5411-0"), "Grocers");
});

test("with no share count, heavy trading counts as large", () => {
  const companies = Array.from({ length: 12 }, (_, i) => ({
    symbol: `S${i}`, sic: "7372", marketValue: i < 5 ? 20e9 : 1e9, traded: 1e6,
  }));
  companies.push({ symbol: "DUAL", sic: "7372", marketValue: null as never, traded: 5e9 });
  assert.equal(assignGroups(companies).get("DUAL"), "Software: large");
});

test("a company's listings are in one group, though only one of them counts as large", () => {
  const companies = Array.from({ length: 12 }, (_, i) => ({ symbol: `S${i}`, sic: "6331", marketValue: i < 5 ? 20e9 : 1e9, traded: 1e6 }));
  const listing = (symbol: string, sic: string, traded: number) => ({ symbol, sic, marketValue: null as never, traded });
  const groups = assignGroups([...companies, listing("BRK.A", "6331", 170e6), listing("BRK.B", "6331", 3e9), listing("BR", "6331", 170e6)]);
  const names = ["BRK.A", "BRK.B", "BR"].map((s) => groups.get(s)!.split(": ")[1]);
  assert.deepEqual(names, ["large", "large", "smaller"]);
});

test("stocks too small to count don't lead their group, and royalty codes have a theme", () => {
  const members = ["TINY", "AAA", "BBB", "CCC"].map((symbol, i) => ({ symbol, industry: "X", score: 10 - i, counts: symbol !== "TINY" }));
  assert.deepEqual(leaders(rankGroups(members, [{ name: "X", score: 0 }])[0]!).map((m) => m.symbol), ["AAA", "BBB", "CCC"]);
  for (const code of ["6792", "6794", "6795", "6799"]) assert.notEqual(theme("Z", code), "");
});

test("two listings of one company share its weight", () => {
  const part = listingShares([
    { symbol: "GOOG", sic: "7370", shares: 100 }, { symbol: "GOOGL", sic: "7370", shares: 100 },
    { symbol: "META", sic: "7370", shares: 25 }, { symbol: "BRK.A", sic: "6331", shares: null }, { symbol: "BRK.B", sic: "6331", shares: null },
  ]);
  assert.deepEqual([...part.values()], [0.5, 0.5, 1, 1, 1]);
  const berkshire = [{ symbol: "BRK.A", sic: "6331", shares: 1_418_900 }, { symbol: "BRK.B", sic: "6331", shares: 1_418_900 * 1500 }];
  assert.deepEqual([...listingShares(berkshire).values()], [0.5, 0.5]);
});
