import assert from "node:assert/strict";
import { test } from "node:test";
import { keepingStatements, statementsIn } from "../src/server/release-statements.ts";
import { statementsOf } from "../src/shared/release-statement.ts";
import { db } from "../src/server/db.ts";

const table = (rows: string[][]) => `<table>${rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
const income = table([["", "Three Months Ended", ""], ["Revenue1", "$", "2,313,411", "", "$ 1,181,092"], ["Net income (loss)", "$", "1,134", "", "$ (476)"]]);
const release = `<p>(in thousands)</p>${income}${table([["Total assets", "5", "6"], ["Net income", "1", "2"]])}${table([["Revenue", "soon", "later"], ["Net income", "1", "2"]])}`;
const FOLDER = "https://www.sec.gov/Archives/edgar/data/1/000000000126000007", now = () => new Date("2026-12-23");

test("only tables with sales and profit are taken, and only their filled cells", () => {
  const found = statementsOf(release);
  assert.equal(found.length, 1);
  assert.match(found[0]!.before, /in thousands/);
  assert.deepEqual(found[0]!.rows[1], [[0, 1, "Revenue1"], [1, 2, "$"], [2, 3, "2,313,411"], [4, 5, "$ 1,181,092"]]);
  for (const name of ["Profit of consolidated companies", "PROFIT FOR THE PERIOD", "Loss attributable to shareholders", "Consolidated net earnings"]) {
    assert.equal(statementsOf(table([["Net sales", "1,000", "900"], [name, "10", "9"]])).length, 1, name);
  }
  assert.deepEqual(statementsOf(table([["Net sales", "1,000", "900"], ["Income before taxes", "10", "9"]])), []);
});

test("who to call isn't kept", () => {
  const before = (text: string) => statementsOf(`<p>${text}</p>${income}`)[0]!.before.trim();
  assert.equal(before("Investors: Ann Bell, ann@example.com Media: Ben Cole, press@example.com Statements of Income (in thousands)"), "Statements of Income (in thousands)");
  assert.equal(before("Ann Bell (212) 555-0123 or 212-555-0124 For the quarter ended September 30, 2026"), "For the quarter ended September 30, 2026");
  for (const number of ["+49 89 1234 567", "+44 (0)20 7946 0123"]) assert.equal(before(`Ann Bell ${number} In millions`), "In millions");
  assert.equal(before("In millions, 2026 and 2025"), "In millions, 2026 and 2025");
  const [found] = statementsOf(table([["Sales", "1,000", "900"], ["Ann Bell, ann@example.com"], ["Ben Cole", "212-555-0124"], ["Change", "+4", "+12.5"], ["Net income", "10", "9"]]));
  assert.deepEqual(found!.rows.map((row) => row[0]![2]), ["Sales", "Change", "Net income"]);
});

test("a recent exhibit's tables are kept beside the reading, by its filing", async () => {
  const text = keepingStatements(async () => release, now);
  for (const url of [`${FOLDER}/ex99.htm`, `${FOLDER}/0000000001-26-000007-index.htm`, `${FOLDER.replace("26000007", "24000007")}/ex99.htm`]) assert.equal(await text(url), release);
  assert.equal(db.prepare("SELECT count(*) n FROM release_statements").get()!.n, 1);
  const [kept] = statementsIn(FOLDER);
  assert.deepEqual(kept!.rows[2]!.map((c) => c.text), ["Net income (loss)", "$", "1,134", "$ (476)"]);
  assert.deepEqual(statementsIn(FOLDER.replace("000007", "000008")), []);
});

test("the reading goes on where they can't be kept", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  db.exec("ALTER TABLE release_statements RENAME TO gone");
  assert.equal(await keepingStatements(async () => release, now)(`${FOLDER}/ex99.htm`), release);
  assert.equal(said.mock.callCount(), 1);
  db.exec("ALTER TABLE gone RENAME TO release_statements");
});
