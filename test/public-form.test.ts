// What may get into the day's public files: a folder with all that may be in there passes, and anything put beside it doesn't.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { strange } from "../scripts/public-check.ts";
import { jsonFile, tableFile } from "../scripts/daily-files.ts";

const DAY = "2026-12-23", FILING = "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/a.htm";
const period = { start: "2026-07-01", end: "2026-09-30", eps: 1.2, sales: null, epsChange: 20, epsFromLoss: true, salesChange: null, margin: 12.5, common: 7e6, epsDerived: false, salesDerived: true, announced: null };
const sum = { end: "2026-09-30", now: 4, then: 2, years: 3 }, short = { end: ["2024-09-30"], days: [91], announced: [null], eps: [1], sales: [null], epsChange: [null], salesChange: [2], margin: [3], marks: [4] };
const company = () => ({
  symbol: "AAA", sic: "3674", industry: "Semiconductors & Related Devices", currency: "EUR", quarters: [period], years: [{ ...period, start: "" }], trailing: { eps: sum, sales: null }, trailing5: { eps: null, sales: null },
  annuals: [{ end: "2025-12-31", netIncome: 5, equity: null }], shares: 1e8, counts: [{ from: "2026-10-30", shares: 1e8 }],
  annual: { netIncome: 1, grossProfit: null, operatingIncome: 1, equity: 1, operatingCashFlow: 1, longTermDebt: null },
});
const older = () => ({ quarters: short, years: short, missing: [{ end: "2020-03-31", filed: "2020-05-01", form: "10-Q" }, { end: "", filed: "2003-08-08", form: "40-F" }] });
const months = { months3: 80, months6: null, months12: 99 };
const ratings = () => ({
  day: DAY,
  prices: { date: DAY, ranked: 1, counts: { months3: 1, months6: 1, months12: 1 }, ratings: { "BRK.B": months }, prior: [{ date: null, ranks: { AAA: 4 } }] },
  grades: { ranks: { AAA: { earnings: null, business: "A" } }, counts: { earnings: 0, business: 1 }, unrated: { AAA: "there are no earlier earnings to compare with" }, strength: { date: DAY, industry: { AAA: 5 }, combined: { AAA: null }, count: 0 } },
  groups: { groups: [{ name: "Chips", rank: 1, before: null }], of: { AAA: 0 } },
  found: { splits: [{ symbol: "AAA", date: DAY, ratio: 0.1, jump: 9.8 }], open: [{ symbol: "AAA", date: DAY, jump: 2, until: "" }] },
  adjusted: { AAA: { asOf: DAY, splits: [], quarters: [["2026-09-30", "2026-10-30", 1.5, null, FILING]], older: [], years: [], growth: ["2026-09-30", 5, 3] } },
});

interface Day { company?: object; older?: object; ratings?: object; manifest?: object; filed?: string; more?: string; file?: string }
/** What is wrong with a day's folder, made as the build makes it, with these things put in. */
async function wrongIn(put: Day = {}): Promise<string[]> {
  const folder = mkdtempSync(join(tmpdir(), "public-test-")), db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE companies (symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL, older TEXT); ${put.more ?? ""}`);
    db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at, older) VALUES ('AAA', 'ok', ?, ?, 1, ?), ('NONE', 'none', NULL, NULL, 1, NULL)")
      .run(put.filed ?? '7 0000000001-26-000001 2026-11-05 [{"date":"2024-06-10","ratio":0.5}]', JSON.stringify({ ...company(), ...put.company }), JSON.stringify({ ...older(), ...put.older }));
    const files = [await tableFile(db, "companies", ["AAA", "NONE"], folder), { kind: "ratings", ...await jsonFile("ratings", { ...ratings(), ...put.ratings }, folder) }];
    writeFileSync(join(folder, "manifest.json"), JSON.stringify({ format: 1, day: DAY, built: `${DAY}T23:30:00.000Z`, counts: { symbols: 2, prices: 2, companies: 1 }, failed: ["BRK.B"], files, ...put.manifest }));
    if (put.file) writeFileSync(join(folder, put.file), "x");
    return strange(folder);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

test("a day as the build makes it may be published, also without what's optional", async () => {
  assert.deepEqual(await wrongIn(), []);
  const { grades } = ratings(), taken = { ...grades, ranks: { AAA: { ...grades.ranks.AAA, adjusted: ["latest", "before", "earlier", "years3"] } } };
  assert.deepEqual(await wrongIn({ ratings: { grades: taken } }), []);
  assert.deepEqual(await wrongIn({ ratings: { groups: undefined }, company: { currency: undefined, counts: undefined }, older: { missing: undefined } }), []);
  const beforeSplit = "2026-12-24", receipt = { isPerShare: true, quarters: [{ ...period, beforeSplit }] };
  assert.deepEqual(await wrongIn({ company: receipt, older: { years: { ...short, beforeSplit: { 0: beforeSplit } } } }), [], "a receipt's earnings from before its split");
});

test("a price or anything else beside what is on the list isn't let through, wherever it is", async () => {
  const { prices, grades, groups, found } = ratings(), price = { close: 187.23 };
  const cases: [Day, string][] = [
    [{ ratings: { closes: { AAA: 187.23 } } }, "ratings.closes isn't on the list"],
    [{ ratings: { prices: { ...prices, ratings: { AAA: { ...months, ...price } } } } }, "ratings.prices.ratings.*.close isn't on the list"],
    [{ ratings: { prices: { ...prices, ratings: { AAA: { ...months, months3: 187.23 } } } } }, "ratings.prices.ratings.*.months3 isn't a rating from 1 to 99"],
    [{ ratings: { grades: { ...grades, strength: { ...grades.strength, combined: { AAA: 18.7 } } } } }, "ratings.grades.strength.combined.* isn't a rating from 1 to 99"],
    [{ ratings: { grades: { ...grades, ranks: { AAA: { ...grades.ranks.AAA, adjusted: [187.23] } } } } }, "ratings.grades.ranks.*.adjusted[] isn't a part of the rating"],
    [{ ratings: { groups: { ...groups, groups: [{ ...groups.groups[0], score: 0.18 }] } } }, "ratings.groups.groups[].score isn't on the list"],
    [{ ratings: { groups: { ...groups, of: { AAA: 0.5 } } } }, "ratings.groups.of.* isn't a count"],
    [{ ratings: { found: { ...found, open: [{ ...found.open[0], before: 187.23 }] } } }, "ratings.found.open[].before isn't on the list"],
    [{ company: price }, "companies.data.close isn't on the list"],
    [{ company: { quarters: [{ ...period, ...price }] } }, "companies.data.quarters[].close isn't on the list"],
    [{ company: { quarters: [{ ...period, beforeSplit: 187.23 }] } }, "companies.data.quarters[].beforeSplit isn't a day"],
    [{ older: { quarters: { ...short, beforeSplit: { 0: 187.23 } } } }, "companies.older.quarters.beforeSplit.* isn't a day"],
    [{ older: { quarters: { ...short, beforeSplit: { AAA: "2026-12-24" } } } }, "companies.older.quarters.beforeSplit has a key that isn't a place"],
    [{ older: { quarters: { ...short, volume: [1] } } }, "companies.older.quarters.volume isn't on the list"],
    [{ manifest: price }, "manifest.close isn't on the list"],
  ];
  for (const [put, says] of cases) assert.deepEqual(await wrongIn(put), [says]);
});

test("nor are a company's own words, another table, another file or an odd text", async () => {
  const release = "Our results this quarter reflect the strength of our business and the hard work of our people around the world.";
  const { grades } = ratings();
  assert.deepEqual(await wrongIn({ company: { industry: release } }), ["companies.data.industry isn't a short name"]);
  assert.deepEqual(await wrongIn({ ratings: { grades: { ...grades, unrated: { AAA: release } } } }), ["ratings.grades.unrated.* isn't a short name"]);
  assert.deepEqual(await wrongIn({ filed: "10 0000000001-26-000001+0000000001-26-000002  []" }), [], "a year's report and a quarter's, from abroad");
  for (const left of [" and older ones", " and older covers", " and older ones and older covers"]) assert.deepEqual(await wrongIn({ filed: `7 0000000001-26-000001 2026-11-05 []${left}` }), []);
  assert.deepEqual(await wrongIn({ filed: "7 0000000001-26-000001 2026-11-05 [] 187.23" }), ["companies.filed isn't a mark of what was read"]);
  assert.deepEqual(await wrongIn({ manifest: { files: [{ kind: "prices", name: "prices.sqlite.gz", size: 1, sha256: "0".repeat(64), rawSize: 1, rawSha256: "0".repeat(64) }] } }),
    ["manifest.files[].kind isn't a kind that may be published", "manifest.files[].name isn't a file's name"]);
  assert.match((await wrongIn({ file: "prices.sqlite.gz" })).join(), /^Not just .* but 4 files$/);
});

test("what it says never holds the value, nor a name that could be one", async () => {
  const said = (await wrongIn({ ratings: { "187.23": 1, day: 187.23 }, company: { "AAA closed at 187.23": 1 }, filed: "187.23" })).join("\n");
  assert.match(said, /a field with an odd name/);
  assert.doesNotMatch(said, /187/);
});
