// What is kept of each company's releases, with made-up filings in place of SEC's.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Pair } from "../src/shared/release-eps.ts";
import type { Company, Period, Split } from "../src/shared/types.ts";

const { adjustedOf, allAdjusted, bringUpToDate, growthRows, outcomes, quarterRows, withoutGrowth, READER } = await import("../src/server/adjusted.ts");
const { db } = await import("../src/server/db.ts");
beforeEach(() => { db.exec("DELETE FROM adjusted; DELETE FROM prices"); });

const DAY = 86_400_000, dayBefore = (day: string, n: number) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
/** The ends of the last quarters, oldest first; the last is the newest fiscal year's. */
const now = new Date(), newest = new Date(Date.UTC(now.getUTCFullYear(), Math.floor((now.getUTCMonth() - 1) / 3) * 3, 0));
const ends = Array.from({ length: 18 }, (_, i) => new Date(Date.UTC(newest.getUTCFullYear(), newest.getUTCMonth() + 1 - 3 * (17 - i), 0)).toISOString().slice(0, 10));
const long = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

const official = (i: number) => 1 + i / 10, period = (i: number, eps: number | null = official(i)): Period => ({ start: dayBefore(ends[i]!, 90), end: ends[i]!, eps, sales: 1, epsChange: null, salesChange: null, margin: null, epsDerived: false, salesDerived: false, announced: null });
const sum = (i: number, f: (i: number) => number) => [0, 1, 2, 3].reduce((all, back) => all + f(i - back), 0);
const adjusted = (i: number) => official(i) + 0.5, two = (x: number) => x.toFixed(2);

/** A release of quarter `i` with the quarter's figures, and the year's. */
const release = (i: number) => `<table><tr><td></td><td colspan="2">Three Months Ended</td><td colspan="2">Year Ended</td></tr>
  <tr><td></td>${[i, i - 4, i, i - 4].map((q) => `<td>${ends[q] ? long(ends[q]) : "January 1, 1999"}</td>`).join("")}</tr>
  <tr><td>Diluted earnings per share</td>${[official(i), official(i - 4), sum(i, official), sum(i - 4, official)].map((x) => `<td>${two(x)}</td>`).join("")}</tr>
  <tr><td>Adjusted diluted earnings per share</td>${[adjusted(i), adjusted(i - 4), sum(i, adjusted), sum(i - 4, adjusted)].map((x) => `<td>${two(x)}</td>`).join("")}</tr></table>`;
const INDEX = `<table><tr><td>2</td><td><a href="/x">release.htm</a></td><td>EX-99.1</td></tr></table>`;

/** A company whose newest release is of quarter `last`, which SEC has the figures of only if `known`. */
function company(last: number, known = true) {
  const asked: string[] = [], splits: Split[] = [];
  const filings = Array.from({ length: last - 3 }, (_, i) => ({ accn: `0000000001-00-${String(last - i).padStart(6, "0")}`, filed: dayBefore(ends[last - i]!, -20) }));
  return {
    asked, splits,
    source: {
      state: async () => ({ cik: 1, latest: `${last} ${known}` }), splits: async () => splits,
      filings: async () => { asked.push("filings"); return filings; },
      figures: async () => ({ quarters: ends.slice(0, last + 1).map((_, i) => period(i, i === last && !known ? null : official(i))), years: ends.flatMap((_, i) => (i % 4 === 1 && i <= last ? [period(i, sum(i, official))] : [])) }),
      text: async (url: string) => { if (!url.endsWith("index.htm")) asked.push(url.split("/").at(-2)!.slice(-2)); return url.endsWith("index.htm") ? INDEX : release(Number(url.split("/").at(-2)!.slice(-6))); },
    },
  };
}

test("the newest quarters and the growth over three years are kept, and nothing is asked without a new filing", async () => {
  const one = company(17);
  assert.equal(await bringUpToDate("ONE", one.source), "read");
  const { quarters, growth } = adjustedOf("ONE")!;
  assert.deepEqual(quarters.map(({ end, now, before }) => [end, now, before]), [17, 16, 15, 14].map((i) => [ends[i], Number(two(adjusted(i))), Number(two(adjusted(i - 4)))]));
  assert.equal(quarters[0]!.how, "Adjusted diluted earnings per share");
  assert.deepEqual([growth!.now, growth!.then], [Number(two(sum(17, adjusted))), Number(two(sum(5, adjusted)))]);

  one.asked.length = 0;
  assert.equal(await bringUpToDate("ONE", one.source), "read");
  assert.deepEqual(one.asked, []);
  assert.deepEqual([...allAdjusted().keys()], ["ONE"]);
});

test("of a company without adjusted earnings the release of the year before the newest is kept too, as it alone has the oldest of three fourth quarters", async () => {
  const plain = (last: number) => { const one = company(last), { text } = one.source; return { ...one, source: { ...one.source, text: async (url: string) => (await text(url)).replace(/<tr><td>Adjusted.*<\/tr>/, "") } }; };
  const kept = () => Object.values((JSON.parse(String(db.prepare("SELECT data FROM adjusted WHERE symbol = 'PLAIN'").get()!.data)) as { said: Record<string, { end: string; official: Pair }> }).said).map((r) => [ends.indexOf(r.end), r.official.before]);
  const third = plain(16), fourth = plain(17);
  assert.equal(await bringUpToDate("PLAIN", third.source), "no adjusted EPS");
  assert.deepEqual(kept().map(([i]) => i), [16, 15, 14, 13]);
  await bringUpToDate("PLAIN", fourth.source);
  assert.deepEqual(kept(), [17, 16, 15, 14, 13].map((i) => [i, Number(two(official(i - 4)))]));
  assert.deepEqual(fourth.asked, ["filings", "17"], "it was read when it was new");
});

test("a new release is read by itself, and the others aren't again", async () => {
  await bringUpToDate("ONE", company(16).source);
  const next = company(17);
  await bringUpToDate("ONE", next.source);
  assert.deepEqual(next.asked, ["filings", "17"]);
  assert.equal(adjustedOf("ONE")!.quarters.length, 4);
});

const pairs = (rows: readonly { end: string; now: number; before: number | null }[]) => rows.map(({ end, now, before }) => [end, now, before]);

test("with the releases of the two years before there are 12 quarters and four years in a row", async () => {
  await bringUpToDate("ONE", company(17).source);
  const { quarters, older, years } = adjustedOf("ONE")!, pair = (i: number) => [ends[i], Number(two(adjusted(i))), Number(two(adjusted(i - 4)))];
  assert.deepEqual(pairs([...quarters, ...older]), [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6].map(pair));
  assert.deepEqual(pairs(years), [17, 13, 9, 5].map((i) => [ends[i], Number(two(sum(i, adjusted))), Number(two(sum(i - 4, adjusted)))]));
  // In the middle of a fiscal year the years are the full ones before it.
  await bringUpToDate("TWO", company(16).source);
  assert.deepEqual(adjustedOf("TWO")!.years.map((y) => y.end), [ends[13], ends[9], ends[5]]);
});

test("what was kept before the older ones were read gets them once, and the rest isn't read again", async () => {
  await bringUpToDate("ONE", company(17).source);
  const whole = adjustedOf("ONE"), kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted").get()!.data)) as Record<string, unknown> & { said: Record<string, unknown> };
  delete kept.older;
  delete kept.years;
  for (const key of Object.keys(kept.said)) if (/00000[6-9] /.test(key)) delete kept.said[key];
  db.prepare("UPDATE adjusted SET data = ?").run(JSON.stringify(kept));
  assert.equal(outcomes().has("ONE"), false);
  assert.deepEqual([adjustedOf("ONE")!.older, adjustedOf("ONE")!.quarters], [[], whole!.quarters]);
  const { asked, source } = company(17);
  await bringUpToDate("ONE", source);
  assert.deepEqual(asked, ["filings", "09", "08", "07", "06"]);
  assert.deepEqual([adjustedOf("ONE"), outcomes().get("ONE")], [whole, "read"]);
});

test("a growth that lacks a release from before the old reach gets it once, and what was read isn't read again", async () => {
  // Without a readable full year it adds up quarters, the first of them 15 before the newest.
  const all = company(17), older = [3, 2].map((i) => ({ accn: `0000000001-00-00000${i}`, filed: dayBefore(ends[i]!, -20) })), filings = [...await all.source.filings(), ...older];
  const from = (list: typeof filings) => ({ ...all.source, filings: async () => { all.asked.push("filings"); return list; }, text: async (url: string) => (await all.source.text(url)).replace("Year Ended", "Six Months Ended") });
  const asked = async (list = filings) => { all.asked.length = 0; await bringUpToDate("ONE", from(list)); return [...all.asked]; };
  const change = (by: (kept: { reach?: number; growth: { how: string } }) => void) => { const kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted").get()!.data)) as Parameters<typeof by>[0]; by(kept); db.prepare("UPDATE adjusted SET data = ?").run(JSON.stringify(kept)); };
  await asked(filings.slice(0, -1));
  assert.equal(adjustedOf("ONE")!.growth, null);
  assert.deepEqual(await asked(), []);
  change((kept) => { delete kept.reach; });
  assert.equal(outcomes().size, 0);
  assert.deepEqual(await asked(), ["filings", "02", "03", "04", "05"]);
  const { now, then } = adjustedOf("ONE")!.growth!;
  assert.deepEqual([now, then], [Number(two(sum(17, adjusted))), Number(two(sum(5, adjusted)))]);
  // One that has its growth, or lacks it for another reason, isn't looked for again.
  change((kept) => { delete kept.reach; });
  assert.deepEqual([outcomes().size, await asked()], [1, []]);
  change((kept) => { kept.growth.how = "no results release of late"; });
  assert.deepEqual([outcomes().size, await asked()], [1, []]);
});

test("a release that comes after its quarter's report is looked for during a week", async () => {
  const { source } = company(17), all = await source.filings(), day = (n: number) => dayBefore(new Date().toISOString().slice(0, 10), -n);
  let filings = all.slice(1), looked = 0;
  const later = { ...source, filings: async () => { looked++; return filings; } };
  await bringUpToDate("ONE", later);
  assert.equal(adjustedOf("ONE")!.quarters[0]!.end, ends[16]);
  await bringUpToDate("ONE", later, day(6));
  // The week isn't begun anew by looking.
  await bringUpToDate("ONE", later, day(8));
  assert.equal(looked, 2);
  await bringUpToDate("TWO", later);
  filings = all;
  await bringUpToDate("TWO", later, day(3));
  assert.equal(adjustedOf("TWO")!.quarters[0]!.end, ends[17]);
  await bringUpToDate("TWO", later, day(4));
  assert.equal(looked, 4);
});

test("read before SEC had the official figure, a release is checked once it has it", async () => {
  await bringUpToDate("ONE", company(17, false).source);
  assert.match(adjustedOf("ONE")!.quarters[0]!.how, /^Unchecked: /);
  const later = company(17);
  await bringUpToDate("ONE", later.source);
  assert.deepEqual(later.asked, ["filings", "17"]);
  assert.doesNotMatch(adjustedOf("ONE")!.quarters[0]!.how, /Unchecked/);
});

test("the earnings rating takes them unless told not to, and the official figure where one side is missing", async () => {
  const { companyGrades } = await import("../src/server/company-grades.ts");
  const stock = (symbol: string): Company => ({
    symbol, sic: "", industry: "", shares: null, quarters: ends.map((_, i) => period(i)), years: [],
    annual: { netIncome: 1, equity: 1, grossProfit: null, operatingIncome: null, operatingCashFlow: null, longTermDebt: null },
  });
  await bringUpToDate("ONE", company(17).source);
  const grade = (uses: boolean) => companyGrades([stock("ONE"), stock("TWO")], undefined, uses).ranks;
  assert.equal(grade(false).ONE!.adjusted, undefined);
  assert.deepEqual([grade(true).ONE!.adjusted, grade(true).TWO!.adjusted], [["latest", "before", "earlier", "years3"], undefined]);
  // Its official growth is from a smaller amount, so faster.
  assert.ok(grade(true).ONE!.earnings! < grade(true).TWO!.earnings!);

  const kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted WHERE symbol = 'ONE'").get()!.data)) as Record<"rows" | "older", { adjusted: { before: number | null } }[]>;
  const save = () => db.prepare("UPDATE adjusted SET data = ? WHERE symbol = 'ONE'").run(JSON.stringify(kept));
  kept.rows[0]!.adjusted.before = null;
  save();
  // Its release says nothing of the year before, but that of a year ago is here.
  assert.deepEqual(grade(true).ONE!.adjusted, ["latest", "before", "earlier", "years3"]);
  kept.older.shift();
  save();
  assert.deepEqual(grade(true).ONE!.adjusted, ["before", "earlier", "years3"]);
});

test("a split puts what is kept on today's shares, once", async () => {
  const one = company(17), today = new Date().toISOString().slice(0, 10);
  await bringUpToDate("ONE", one.source);
  const before = adjustedOf("ONE")!, split = [{ date: today, ratio: 2 }];
  db.prepare("INSERT INTO prices (symbol, outcome, splits, fetched_at) VALUES ('ONE', 'ok', ?, 0)").run(JSON.stringify(split));
  const after = adjustedOf("ONE")!;
  assert.deepEqual([after.quarters[0]!.now, after.growth!.now], [before.quarters[0]!.now / 2, before.growth!.now / 2]);

  // The next update keeps them so, and knows of the split from then on.
  one.splits.push(...split);
  const next = { ...one.source, state: async () => ({ cik: 1, latest: "another" }) };
  await bringUpToDate("ONE", next);
  assert.equal(adjustedOf("ONE")!.quarters[0]!.now, after.quarters[0]!.now);
});

test("a better reader reads everything again; until then a company counts as not read", async () => {
  await bringUpToDate("ONE", company(17).source);
  assert.deepEqual([...outcomes()], [["ONE", "read"]]);
  db.prepare("UPDATE adjusted SET reader = ?").run(0);
  assert.equal(outcomes().size, 0);
  const again = company(17);
  await bringUpToDate("ONE", again.source);
  assert.ok(again.asked.length > 5);
});

/** The same company with adjusted figures `times` as large in its releases. */
const swollen = (times: number) => {
  const one = company(17), figure = /(Adjusted diluted earnings per share<\/td>)(.*)(<\/tr>)/;
  const text = async (url: string) => (await one.source.text(url)).replace(figure, (_, label: string, cells: string, end: string) => label + cells.replace(/[\d.]+/g, (x) => two(Number(x) * times)) + end);
  return { ...one, source: { ...one.source, text } };
};

test("what the reader before this one kept is still good, but for readings in doubt", async () => {
  await bringUpToDate("ONE", company(17).source);
  await bringUpToDate("TWO", company(17).source);
  const sum = JSON.parse(String(db.prepare("SELECT data FROM adjusted WHERE symbol = 'TWO'").get()!.data)) as { said: Record<string, { pair: { now: number } }> };
  Object.values(sum.said)[0]!.pair.now = 55.2;
  db.prepare("UPDATE adjusted SET data = ? WHERE symbol = 'TWO'").run(JSON.stringify(sum));
  assert.equal(outcomes().size, 2);
  db.prepare("UPDATE adjusted SET reader = ?").run(1);
  assert.deepEqual([...outcomes().keys()], ["ONE"]);
  const good = company(17), misread = company(17);
  await bringUpToDate("ONE", good.source);
  await bringUpToDate("TWO", misread.source);
  assert.deepEqual([good.asked, misread.asked.length > 5, [...outcomes().keys()]], [[], true, ["ONE", "TWO"]]);
});

test("of the third reader's a release that was left open is read again, and one read in a text isn't", async () => {
  await bringUpToDate("ONE", company(17).source);
  const as = (reader: number, how: string, now: number | null) => {
    const kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted").get()!.data)) as { said: Record<string, { how: string; official: { now: number | null } }> };
    Object.assign(Object.values(kept.said)[0]!, { how, official: { now, before: null } });
    db.prepare("UPDATE adjusted SET reader = ?, data = ?").run(reader, JSON.stringify(kept));
    return outcomes().size;
  };
  const none = "not sure: it speaks of adjusted EPS but no row was found";
  assert.deepEqual([as(3, none, 1.37), as(3, none, null), as(3, "In the text: Adjusted EPS", 1), as(2, none, null), as(READER, none, 1.37)], [0, 0, 1, 0, 1]);
});

test("what the fourth reader left open is read once more by itself, and shown until then", async () => {
  await bringUpToDate("ONE", company(17).source);
  const kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted").get()!.data)) as { said: Record<string, { how: string; pair: Pair; official: Pair }> };
  const [key, one] = Object.entries(kept.said).find(([name]) => name.includes("-000016 "))!;
  const as = (reader: number, more: Partial<typeof one>) => db.prepare("UPDATE adjusted SET reader = ?, data = ?").run(reader, JSON.stringify({ ...kept, said: { ...kept.said, [key]: { ...one, ...more } } }));
  as(4, {});
  assert.equal(outcomes().size, 1);
  for (const more of [{ how: "not sure: several adjusted figures" }, { how: "One side only: Adjusted EPS" }, { how: "Adjusted: Diluted EPS", pair: one.official }]) {
    as(4, more);
    assert.deepEqual([outcomes().size, adjustedOf("ONE")!.quarters.length], [0, 4]);
    const again = company(17);
    assert.equal(await bringUpToDate("ONE", again.source), "read");
    assert.deepEqual([again.asked, outcomes().size], [["filings", "16"], 1]);
  }
  as(READER, { how: "not sure: several adjusted figures" });
  assert.equal(outcomes().size, 1);
  // Of the fifth's also what a sentence gave, but not what only equals the official figure.
  const open = (how: string, pair = one.pair, reader = 5) => (as(reader, { how, pair }), outcomes().size === 0);
  assert.deepEqual([open("In the text: One side only: a sentence"), open("One side only: Adjusted EPS"), open("not sure: no date"), open("Fee-Related Earnings per Adjusted Share"), open("Adjusted: Diluted EPS", one.official), open("Adjusted diluted EPS")], [true, true, true, true, false, false]);
  // Of the sixth's what a sentence gave and what was left open.
  for (const reader of [6, 7]) assert.deepEqual(["In the text: One side only: a sentence: Adjusted EPS", "not sure: no date", "One side only: Adjusted EPS", "Adjusted diluted EPS"].map((how) => open(how, one.pair, reader)), [true, true, false, false]);
  assert.deepEqual(["not sure: it speaks of adjusted EPS but no row was found", "not sure: several adjusted figures", "In the text: a sentence: Adjusted EPS", "Adjusted diluted EPS"].map((how) => open(how, one.pair, 8)), [true, false, false, false]);
});

test("a manager of funds and a lender kept with nothing adjusted are read once more, whichever reader kept them, with their older quarters", async () => {
  const one = company(17), named = (label: string) => ({ ...one.source, text: async (url: string) => (await one.source.text(url)).replace("Adjusted diluted earnings per share", label) });
  /** As a reader before kept it: the latest four with nothing adjusted, so the older ones never looked at. */
  const keptBy = (reader: number, how: string) => {
    const kept = JSON.parse(String(db.prepare("SELECT data FROM adjusted WHERE symbol = 'ONE'").get()!.data)) as { said: Record<string, object>; rows: object[] }, none = { now: null, before: null };
    const latest = Object.fromEntries(Object.entries(kept.said).filter(([key]) => /-0000(?:17|16|15|14) 3$/.test(key)).map(([key, said]) => [key, { ...said, pair: none, how }]));
    db.prepare("UPDATE adjusted SET reader = ?, data = ? WHERE symbol = 'ONE'").run(reader, JSON.stringify({ ...kept, said: latest, rows: kept.rows.map((row) => ({ ...row, adjusted: none, how })), older: [], years: [], growth: { quarters: { end: null, now: null, then: null }, year: { end: null, now: null, then: null }, filings: [], how: "no adjusted EPS in its latest quarters" } }));
  };
  const lender = "Diluted distributable earnings per share", manager = "DE per Common Share", realized = "After-tax Realized Income per share of Class A and non-voting common stock";
  for (const [label, how] of [[manager, "no adjusted EPS in its tables (distributable earnings only)"], [lender, "no EPS in its tables (distributable earnings only)"], [realized, "no EPS in its tables"]] as const) {
    for (const reader of [8, 7, 6, 5, 4]) {
      await bringUpToDate("ONE", named(label));
      keptBy(reader, how);
      assert.deepEqual([adjustedOf("ONE"), outcomes().size], [null, 0], `${reader} ${how}`);
      assert.equal(await bringUpToDate("ONE", named(label)), "read");
      const { quarters, older, growth } = adjustedOf("ONE")!;
      assert.deepEqual([quarters.length, quarters[0]!.now, older.length, growth!.now, outcomes().size], [4, Number(two(adjusted(17))), 8, Number(two(sum(17, adjusted))), 1]);
    }
  }
  // Where a table has EPS and nothing speaks of another name, nothing new is to be found.
  keptBy(8, "no adjusted EPS in its tables");
  assert.equal(outcomes().size, 1);
});

test("adjusted figures many times the official ones in every quarter aren't taken, and aren't read again for it", async () => {
  assert.equal(await bringUpToDate("ONE", swollen(10).source), "not sure");
  assert.deepEqual([adjustedOf("ONE"), quarterRows()[0]!.how], [null, "not sure: its adjusted figures are many times the official ones"]);
  const again = swollen(10);
  assert.equal(await bringUpToDate("ONE", again.source), "not sure");
  assert.deepEqual(again.asked, []);
  assert.equal(await bringUpToDate("TWO", swollen(3).source), "read");
});

test("a quarter that a release a year later gives with the other sign isn't taken from either", async () => {
  const one = company(17), last = two(adjusted(13));
  const text = async (url: string) => { const html = await one.source.text(url); return url.includes("000017/") ? html.replace(`<td>${last}</td>`, `<td>(${last})</td>`) : html; };
  await bringUpToDate("ONE", { ...one.source, text });
  const { quarters, older, growth } = adjustedOf("ONE")!, there = [...quarters, ...older].map((q) => q.end);
  assert.deepEqual([there.includes(ends[17]!), there.includes(ends[16]!), there.includes(ends[13]!), there.includes(ends[12]!)], [false, true, false, true]);
  assert.equal(growth, null);
  assert.equal(growthRows()[0]!.growth.how, "not sure: a year later it has the other sign");
  assert.deepEqual(withoutGrowth().map((one) => [one.symbol, one.how, one.eight]), [["ONE", "not sure: a year later it has the other sign", false]]);
  await bringUpToDate("TWO", one.source);
  assert.notEqual(adjustedOf("TWO")!.growth, null);
  const row = db.prepare("SELECT data FROM adjusted WHERE symbol = 'TWO'").get()!, kept = JSON.parse(String(row.data)) as { growth: object };
  Object.assign(kept.growth, { quarters: { end: null, now: null, then: null }, how: "no results release of late" });
  db.prepare("UPDATE adjusted SET data = ? WHERE symbol = 'TWO'").run(JSON.stringify(kept));
  assert.deepEqual(withoutGrowth()[1], { symbol: "TWO", newest: ends[17], how: "no results release of late", eight: true });
});

test("what was read in a text gives way where the release a year apart is far from it", async () => {
  const one = company(17), words = (before: number) => `<p>Diluted earnings per share $${two(official(17))} $${two(official(13))} Adjusted diluted earnings per share $${two(adjusted(17))} $${two(before)} Revenue rose.</p>`;
  const withText = (before: number) => async (url: string) => { const html = await one.source.text(url); return url.includes("000017/") && html !== INDEX ? words(before) : html; };
  await bringUpToDate("ONE", { ...one.source, text: withText(adjusted(13) + 0.4) });
  const { quarters, older, growth } = adjustedOf("ONE")!, row = quarterRows().find((r) => r.quarter === ends[17])!;
  assert.deepEqual([quarters[0]!.end, older.some((q) => q.end === ends[13])], [ends[16], true]);
  assert.match(row.how, /^not sure: read in a text, and far from/);
  assert.equal(growth, null);
  await bringUpToDate("TWO", { ...one.source, text: withText(adjusted(13) + 0.02) });
  assert.equal(adjustedOf("TWO")!.quarters[0]!.end, ends[17]);
});

test("figures by a name of managers of funds don't count beside quarters with one that's called adjusted, and do where all have that name", async () => {
  const one = company(17), named = (isNamed: (i: number) => boolean) => ({ ...one.source, text: async (url: string) => {
    const html = await one.source.text(url);
    return isNamed(Number(url.split("/").at(-2)!.slice(-6))) ? html.replace("Adjusted diluted earnings per share", "Distributable earnings per share") : html;
  } });
  await bringUpToDate("ONE", named((i) => i === 17 || i === 12));
  const { quarters, older, growth } = adjustedOf("ONE")!;
  assert.deepEqual([quarters[0]!.end, older.some((q) => q.end === ends[12]), older.some((q) => q.end === ends[11])], [ends[16], false, true]);
  assert.equal(growth, null);
  await bringUpToDate("TWO", named(() => true));
  const all = adjustedOf("TWO")!;
  assert.deepEqual([all.quarters[0]!.end, all.quarters.length, all.older.length, all.growth!.now], [ends[17], 4, 8, Number(two(sum(17, adjusted)))]);
});

test("slides that a sentence bears out keep their figure where the year before was given anew, and lose that alone", async () => {
  const one = company(17), day = long(ends[17]!).slice(0, -5), years = `${ends[17]!.slice(0, 4)} ${ends[13]!.slice(0, 4)}`, figures = `$${two(adjusted(17))} $${two(adjusted(13) - 0.7)}`;
  const slides = (said: string) => `<p>Quarterly diluted earnings per share were $${two(official(17))}, and adjusted diluted earnings per share were $${said}.</p><p>Three months ended ${day} ${years} Net revenues $ 1,201 $ 1,063 Adjusted diluted earnings per share ${figures} end</p>`;
  const withSlides = (said: string) => ({ ...one.source, text: async (url: string) => { const html = await one.source.text(url); return url.includes("000017/") && html !== INDEX ? slides(said) : html; } });
  await bringUpToDate("ONE", withSlides(two(adjusted(17))));
  const [first] = adjustedOf("ONE")!.quarters;
  assert.deepEqual([first!.end, first!.now, first!.before], [ends[17], Number(two(adjusted(17))), null]);
  await bringUpToDate("TWO", withSlides("9.99"));
  assert.equal(adjustedOf("TWO")!.quarters[0]!.end, ends[16]);
});

test("a growth doesn't add up a release that lost its year before, as that was given anew", async () => {
  const one = company(17), day = long(ends[17]!).slice(0, -5), years = `${ends[17]!.slice(0, 4)} ${ends[13]!.slice(0, 4)}`;
  const slides = (before: number) => `<p>Quarterly diluted earnings per share were $${two(official(17))}, and adjusted diluted earnings per share were $${two(adjusted(17))}.</p><p>Three months ended ${day} ${years} Net revenues $ 1,201 $ 1,063 Adjusted diluted earnings per share $${two(adjusted(17))} $${two(before)} end</p>`;
  const withYearBefore = (before: number) => ({ ...one.source, text: async (url: string) => { const html = await one.source.text(url); return url.includes("000017/") && html !== INDEX ? slides(before) : html; } });
  await bringUpToDate("ONE", withYearBefore(adjusted(13)));
  assert.equal(adjustedOf("ONE")!.growth!.now, Number(two(sum(17, adjusted))));
  await bringUpToDate("TWO", withYearBefore(adjusted(13) - 0.7));
  const { quarters, growth } = adjustedOf("TWO")!;
  assert.deepEqual([quarters[0]!.now, quarters[0]!.before, growth], [Number(two(adjusted(17))), null, null]);
});

test("a company without releases is remembered with the reason, and a failure leaves what was there", async () => {
  const none = company(17), failing = { ...none.source, state: async () => ({ cik: 1, latest: "newer" }), text: async () => { throw new Error("no answer"); } };
  assert.equal(await bringUpToDate("TWO", { ...none.source, filings: async () => [] }), "no release");
  assert.equal(await bringUpToDate("THREE", { ...none.source, state: async () => null }), "no release");
  assert.deepEqual([adjustedOf("TWO"), adjustedOf("THREE"), adjustedOf("FOUR")], [null, null, null]);
  assert.deepEqual(quarterRows().map(({ symbol, quarter, how }) => [symbol, quarter, how]), [["THREE", null, "not found at SEC"], ["TWO", null, "no results release in its filings"]]);

  await assert.rejects(bringUpToDate("FOUR", failing));
  assert.equal(outcomes().has("FOUR"), false);
  await bringUpToDate("ONE", company(16).source);
  const before = adjustedOf("ONE");
  await assert.rejects(bringUpToDate("ONE", { ...company(17).source, text: failing.text }));
  assert.deepEqual(adjustedOf("ONE"), before);
});

test("the rows fit the tables that are checked before they're public", async () => {
  const { csvLine } = await import("../scripts/releases-trial.ts"), { growthLine } = await import("../scripts/releases-growth.ts");
  const { COLUMNS, faults, GROWTH_COLUMNS } = await import("../scripts/releases-check.ts");
  await bringUpToDate("ONE", company(17).source);
  await bringUpToDate("TWO", { ...company(17).source, filings: async () => [] });
  const head = (columns: typeof COLUMNS) => columns.map(([name]) => name).join(",");
  assert.deepEqual(faults([head(COLUMNS), ...quarterRows().map(csvLine)].join("\n")), []);
  assert.deepEqual(faults([head(GROWTH_COLUMNS), ...growthRows().map((r) => growthLine(r.symbol, r.growth))].join("\n")), []);
  assert.deepEqual([quarterRows().length, growthRows().length], [13, 2]);
});
