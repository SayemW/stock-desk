// What managers of funds call their adjusted earnings per share, and what sounds like it but is only a part.
import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseEps } from "../src/shared/release-eps.ts";
import { isOfFunds, rowKind, shortened } from "../src/shared/release-periods.ts";

const table = (...rows: string[]) => `<table>${rows.map((row) => `<tr>${row.split("|").map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table>`;
const read = (...rows: string[]) => releaseEps(table("|Q3 2026|Q3 2025", "Diluted EPS|0.83|0.80", ...rows), { end: "2026-09-30", official: { now: 0.83, before: 0.8 }, number: 3 }).adjusted;

test("distributable earnings, adjusted net income and after-tax realized income per share count, also by their short names", () => {
  for (const label of [
    "Distributable earnings per share", "Distributable Earnings per Adjusted Share", "After-tax Distributable Earnings, per common share", "DE per Common Share",
    "After-tax DE per share", "ANI per share", "ANI per Adjusted Share", "Adjusted net income per share", "After-tax Realized Income per share of Class A and non-voting common stock",
  ]) assert.deepEqual(read(`${label}|1.32|1.52`), { now: 1.32, before: 1.52 }, label);
});

test("a part of them, what's before taxes, per unit or paid out doesn't", () => {
  for (const label of [
    "Fee-Related Earnings per Adjusted Share", "FRE per Share", "SRE per share", "TOE per Adjusted Share", "Pre-tax Distributable Earnings per share", "Realized Income per share", "Distributable earnings per unit",
    "Distributions per share", "Distributable cash flow per share", "Dividend per common share", "Undistributed earnings per share", "Animal health EPS impact", "de per share",
  ]) assert.notEqual(rowKind(label)?.basis, "adjusted", label);
});

test("what leaves out losses counts only where there's no plain one", () => {
  const without = "Distributable earnings per share prior to realized losses|0.30|0.40";
  assert.deepEqual(read(without), { now: 0.3, before: 0.4 });
  assert.deepEqual(read(without, "Distributable earnings per share|0.20|0.35"), { now: 0.2, before: 0.35 });
});

test("a figure that's called adjusted goes before one of these names, in a table, a text and a sentence", () => {
  const funds = "Distributable earnings per share|1.32|1.52", adjusted = { now: 1, before: 0.9 };
  assert.deepEqual(read("Adjusted EPS|1.00|0.90", funds), adjusted);
  assert.deepEqual(read(funds, "Adjusted EPS excluding a gain|1.00|0.90"), adjusted);
  const known = { end: "2026-09-30", official: { now: 0.83, before: 0.8 }, number: 3 };
  assert.deepEqual(releaseEps("<div>Diluted EPS $ 0.83 $ 0.80 4 Adjusted EPS $ 1.00 $ 0.90 11 Distributable earnings per share $ 1.32 $ 1.52 9 end</div>", known).adjusted, adjusted);
  const said = "<p>EPS was $0.83; distributable earnings per share were $1.32.</p>";
  assert.deepEqual(releaseEps(said + table("|Q3 2026|Q3 2025", "Diluted EPS|0.83|0.80", "Adjusted EPS|1.00|0.90"), known).adjusted, adjusted);
});

test("a long label is cut to its end, but not in the middle of such a name", () => {
  const name = "After-tax Realized Income per share of Class A and non-voting common stock4";
  assert.equal(shortened(`Net income 1 2 3 ${name}`), name);
  assert.equal(shortened("ANI per share"), "ANI per share");
  assert.equal(shortened(`${"x".repeat(80)} Adjusted EPS`).length, 60);
  assert.deepEqual([isOfFunds(name), isOfFunds("Adjusted EPS")], [true, false]);
});

test("a sentence with a figure that's called adjusted goes before one of these names in a table", () => {
  const known = { end: "2026-09-30", official: { now: 0.83, before: 0.8 }, number: 3 };
  const of = (said: string, name: string) => releaseEps(`<p>EPS was $0.83, and adjusted EPS was $${said}.</p>${table("|Q3 2026|Q3 2025", "Diluted EPS|0.83|0.80", `${name}|1.32|1.52`)}`, known).adjusted;
  assert.deepEqual(of("1.00", "Distributable earnings per share"), { now: 1, before: null });
  assert.deepEqual(of("1.32", "Distributable earnings per share"), { now: 1.32, before: 1.52 });
  assert.deepEqual(of("1.00", "Adjusted diluted EPS"), { now: null, before: null });
});
