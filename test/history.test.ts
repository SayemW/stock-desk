// The kept history: evenings written into its tables, read back, taken back and cleared away, in a database
// here that takes the same statements as the host's.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEvening, loadKept, saveEvening, saveKept } from "../scripts/history-file.ts";
import { cut } from "../scripts/history-cut.ts";
import { BACK, backSql, eveningSql, together, type Evening, type Piece } from "../scripts/history-form.ts";
import { daysOf, moved } from "../scripts/history-moved.ts";
import type { RawBar, RawStock } from "../src/shared/kept.ts";

const DAYS = Array.from({ length: 28 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
const bar = (time: string, close: number, open: number | null = close): RawBar => ({ time, open, high: close + 0.5, low: close - 0.5, close, volume: 1000 });
const stock = (upTo: number, close = 10): RawStock => ({ bars: DAYS.slice(0, upTo).map((d) => bar(d, close)), splits: [], dividends: [{ date: DAYS[0]!, amount: 0.25 }], firstTrade: "1990-01-02", whole: DAYS[upTo - 1]! });
/** The evening of the day with this number, with these stocks whole and a new day for the others. */
function evening(n: number, whole: Record<string, RawStock>, others: Record<string, RawBar[]> = {}, more: Partial<Evening> = {}): Evening {
  const day = DAYS[n - 1]!;
  return { made: `${day}T22:31`, day, whole: new Map(Object.entries(whole)), changed: new Map(Object.entries(others)), beside: { found: [n] }, symbols: ["AAA", "BRK.B"], ...more };
}

function open() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations-history/0001_history.sql", "utf8"));
  const pieces = () => db.prepare("SELECT * FROM pieces").all() as unknown as Piece[];
  const read = () => together(db.prepare("SELECT made, day FROM evenings").all() as unknown as { made: string; day: string }[], pieces());
  return {
    db, pieces, read,
    write: (e: Evening, before = read()) => db.exec(eveningSql(e, before)),
    back: (made: string) => db.exec(backSql(made)),
  };
}

test("what an evening brings is read back as it was, on top of the evenings before", () => {
  const { write, read } = open();
  assert.equal(read(), null);
  const first = evening(3, { AAA: stock(3), "BRK.B": stock(3, 500.1234) });
  write(first);
  assert.deepEqual(read(), { made: first.made, day: first.day, stocks: first.whole, beside: { found: [3] } });
  // A new day without an open, and an older one with another value.
  write(evening(4, {}, { AAA: [{ ...bar(DAYS[2]!, 10), volume: 1200 }, bar(DAYS[3]!, 11, null)], "BRK.B": [bar(DAYS[3]!, 501)] }));
  const { stocks, beside } = read()!;
  assert.deepEqual(stocks.get("AAA")!.bars.map((b) => [b.time, b.open, b.close, b.volume]), [[DAYS[0], 10, 10, 1000], [DAYS[1], 10, 10, 1000], [DAYS[2], 10, 10, 1200], [DAYS[3], null, 11, 1000]]);
  assert.deepEqual([stocks.get("BRK.B")!.bars.at(-1)!.close, beside], [501, { found: [4] }]);
  // Whole, as after a split: days from before don't come through, and the unknown open is kept as that.
  write(evening(5, { AAA: { ...stock(5, 5), bars: stock(5, 5).bars.with(3, bar(DAYS[3]!, 5.5, null)) } }, { "BRK.B": [bar(DAYS[4]!, 502)] }));
  assert.deepEqual(read()!.stocks.get("AAA")!.bars.map((b) => [b.open, b.close]), [[5, 5], [5, 5], [5, 5], [null, 5.5], [5, 5]]);
});

test("an evening taken back leaves the one before, with a stock's older version", () => {
  const { write, read, back } = open();
  write(evening(3, { AAA: stock(3), "BRK.B": stock(3) }));
  write(evening(4, { AAA: stock(4) }, { "BRK.B": [bar(DAYS[3]!, 20)] }));
  const good = read();
  write(evening(5, { AAA: stock(5, 999) }, { "BRK.B": [bar(DAYS[4]!, 999)] }));
  write(evening(6, {}, { AAA: [bar(DAYS[5]!, 999)] }));
  back(`${DAYS[4]}T22:31`);
  assert.deepEqual(read(), good);
  write(evening(5, {}, { AAA: [bar(DAYS[4]!, 10)] }));
  assert.equal(read()!.stocks.get("AAA")!.bars.length, 5);
});

test("an evening that stopped halfway doesn't count, and one that isn't whole isn't used", () => {
  const { db, write, read, pieces } = open();
  write(evening(3, { AAA: stock(3), "BRK.B": stock(3) }));
  const good = read(), text = eveningSql(evening(4, { AAA: stock(4, 999) }), good);
  db.exec(text.slice(0, text.indexOf("INSERT INTO evenings")));
  assert.deepEqual(read(), good);
  write(evening(5, {}, { AAA: [bar(DAYS[4]!, 10)] }));
  assert.ok(pieces().every((p) => p.made !== `${DAYS[3]}T22:31`), "cleared away by the next");
  db.exec("DELETE FROM pieces WHERE name = 'AAA'");
  assert.throws(read, /lacks 1 of 2 stocks/);
});

test("how far a day's volumes moved is told from each of its evenings to the last, without a price", () => {
  const { db, write, pieces } = open(), last = (volume: number, more: Partial<RawBar> = {}): RawBar => ({ ...bar(DAYS[3]!, 10), volume, ...more });
  write(evening(3, { AAA: stock(3), "BRK.B": stock(3) }));
  write(evening(4, {}, { AAA: [last(1234)] }));
  write(evening(4, {}, { AAA: [last(1500, { high: 11 })], "BRK.B": [last(777)] }, { made: `${DAYS[3]}T23:50` }));
  const known = db.prepare("SELECT made, day FROM evenings ORDER BY made").all() as unknown as { made: string; day: string }[], all = [...daysOf(known, pieces(), DAYS[3]!)];
  assert.deepEqual(all.map(({ made, bars }) => [made.slice(11), [...bars].map(([symbol, b]) => [symbol, b.volume])]), [["22:31", [["AAA", 1234]]], ["23:50", [["AAA", 1500], ["BRK.B", 777]]]]);
  assert.deepEqual(moved(all[0]!.bars, all[1]!.bars), [
    "1 stocks have the day, 2 in the last one, 1 in both", "Whole hundreds: 0 of 1, in the last one 1 of 1", "Volumes: 1 grew, 0 fell (0 of them by 50 shares or less), 0 are the same",
    "By how much: 21.56% in the middle, over 21.56% for one in ten, 21.56% at most; 1 by over 1%, 1 by over 5%, 1 by over 10%, 0 by over 25%", "Other highs: 1, other lows: 0", "Other closes: 0, 0 of them by half a cent or less",
  ]);
  const of = (...volumes: number[]) => new Map(volumes.map((volume, i) => [`S${i}`, last(volume)]));
  assert.match(moved(of(100, 100, 100, 100, 100, 100, 100, 100, 100, 100, -1, 0), of(100, 101, 102, 103, 104, 105, 106, 107, 90, 200, 100, 100))[3]!, /^By how much: 4\.00% in the middle, over 10\.00% for one in ten, 100\.00% at most; /);
  // A last trade between two cents, which Yahoo rounds by the next morning, as it does the volume to whole hundreds.
  const rounded = moved(new Map([["A", last(1240, { close: 0.8251 })], ["B", last(1240)]]), new Map([["A", last(1200, { close: 0.83 })], ["B", last(1100, { close: 10.2 })]]));
  assert.deepEqual([rounded[2], ...rounded.slice(5)], ["Volumes: 0 grew, 2 fell (1 of them by 50 shares or less), 0 are the same", "Other closes: 2, 1 of them by half a cent or less", "By how much: 0.59% in the middle, over 2.00% for one in ten, 2.00% at most; 2 by over 0.1%, 1 by over 1%, 0 by over 5%"]);
});

test("a broken piece throws, without its text, until a later evening has replaced it", () => {
  const { db, write, read } = open(), stocks = { AAA: stock(3), "BRK.B": stock(3) };
  write(evening(3, stocks));
  db.exec("UPDATE pieces SET parts = 2 WHERE name = 'BRK.B'");
  assert.throws(read, /isn't whole/);
  db.exec("UPDATE pieces SET parts = 1, text = 'secret' WHERE name = 'BRK.B'");
  assert.throws(read, (error: Error) => /can't be read/.test(error.message) && !error.message.includes("secret"));
  write(evening(4, { AAA: stock(4), "BRK.B": stock(4) }), null);
  assert.equal(read()!.stocks.get("BRK.B")!.bars.length, 4);
});

test("whatever row is lost or changed, the history isn't used, and a later evening goes onto the latest one", () => {
  const { db, write, read, pieces } = open();
  write(evening(3, { AAA: stock(3), "BRK.B": stock(3) }));
  write(evening(4, {}, { AAA: [bar(DAYS[3]!, 10)], "BRK.B": [bar(DAYS[3]!, 10)] }));
  write(evening(5, { AAA: stock(5) }, { "BRK.B": [bar(DAYS[4]!, 10)] }));
  const good = read()!, needed = ["changes all 4", "changes all 5", "stock AAA 5", "stock BRK.B 3", "beside found 5", "beside sum 5", "beside symbols 5"];
  for (const row of pieces()) {
    db.exec(`BEGIN; DELETE FROM pieces WHERE kind = '${row.kind}' AND name = '${row.name}' AND made = '${row.made}'`);
    const id = `${row.kind} ${row.name} ${Number(row.made.slice(8, 10))}`;
    if (needed.includes(id)) assert.throws(read, id);
    else assert.deepEqual(read(), good, id);
    db.exec("ROLLBACK");
  }
  for (const older of [evening(4, {}), evening(5, {}), evening(6, {}, {}, { day: DAYS[3]! })]) assert.throws(() => eveningSql(older, good), /later evening/);
  // One stock's day of another evening in its place: every row is there and can be read.
  db.exec("UPDATE pieces SET text = (SELECT text FROM pieces n WHERE n.kind = 'changes' AND n.made LIKE '2026-12-05%') WHERE kind = 'changes' AND made LIKE '2026-12-04%'");
  assert.throws(read, /isn't what its latest evening left/);
});

test("what no evening needs any more is cleared away, and the last seven can still be taken back", () => {
  const { db, write, read, back, pieces } = open(), symbols = ["AAA", "BRK.B", "OLD"];
  write(evening(1, { AAA: stock(1), "BRK.B": stock(1), OLD: stock(1) }, {}, { symbols }));
  const seen = [read()];
  for (let n = 2; n <= 20; n++) {
    // AAA whole on even evenings and BRK.B on each fifth; OLD is gone after the third.
    const whole = { ...(n % 2 ? {} : { AAA: stock(n) }), ...(n % 5 ? {} : { "BRK.B": stock(n) }) };
    const others = Object.fromEntries(["AAA", "BRK.B", ...(n <= 3 ? ["OLD"] : [])].filter((s) => !(s in whole)).map((s) => [s, [bar(DAYS[n - 1]!, 10)]]));
    write(evening(n, whole, others, n <= 3 ? { symbols } : {}));
    seen.push(read());
    assert.deepEqual([...read()!.stocks.values()].map((s) => s.bars.length), n <= 3 ? [n, n, n] : [n, n]);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM evenings").get()!.n, BACK + 1);
  assert.ok(pieces().every((p) => p.name !== "OLD"));
  // From the oldest version still needed on, that of BRK.B: all others have a newer one by then.
  assert.equal(pieces().map((p) => p.made).sort()[0], `${DAYS[9]}T22:31`);
  for (let n = 20; n > 20 - BACK; n--) {
    back(`${DAYS[n - 1]}T22:31`);
    assert.deepEqual(read(), seen[n - 2]);
  }
});

test("nothing is kept that isn't a price of a whole day, and no name can end a statement", () => {
  const good = { AAA: stock(3), "BRK.B": stock(3) };
  for (const wrong of [
    evening(3, { ...good, AAA: { ...stock(3), bars: [bar(DAYS[0]!, NaN)] } }), evening(3, good, { AAA: [bar(DAYS[3]!, 10)] }), evening(3, { ...good, CCC: stock(3) }),
    evening(3, good, {}, { symbols: [] }), evening(3, good, {}, { made: "2026-12-03" }), evening(3, good, {}, { beside: { symbols: [] } }),
    evening(3, good, {}, { beside: { "a'b": 1 } }), evening(3, good, {}, { symbols: ["AAA", "BRK.B", "x');"] }),
      evening(3, { ...good, AAA: { ...stock(3), bars: [] } }), evening(3, { ...good, AAA: { ...stock(3), bars: stock(3).bars.toReversed() } }),
    ...[{ close: 0 }, { low: 0 }, { open: 0 }, { high: 9 }, { low: 10.2 }, { volume: -2 }, { time: "2026-12-3" }].map((part) => evening(3, { ...good, AAA: { ...stock(3), bars: [{ ...bar(DAYS[0]!, 10), ...part }] } })),
    evening(3, { AAA: stock(3) }), evening(3, good, {}, { beside: { sum: [] } }),
  ]) assert.throws(() => eveningSql(wrong, null));
  assert.doesNotThrow(() => eveningSql(evening(3, good), null));
  assert.throws(() => backSql("2026' OR '1"));
});

test("the database has no way to it but the tool: no Worker is bound to it", () => {
  const read = (file: string) => readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "");
  for (const file of ["host/wrangler.jsonc", "host/night/wrangler.jsonc"]) assert.doesNotMatch(read(file), /history/i);
  const { workers_dev: address, preview_urls: previews, main, routes } = JSON.parse(read("host/history/wrangler.jsonc")) as Record<string, unknown>;
  assert.deepEqual([address, previews, main, routes], [false, false, undefined, undefined]);
});

test("between two steps of a run it goes through a file as it is", () => {
  const folder = mkdtempSync(join(tmpdir(), "history-test-")), one = evening(3, { AAA: stock(3) }, { "BRK.B": [bar(DAYS[2]!, 10, null)] });
  assert.deepEqual([loadKept(folder), loadEvening(folder)], [null, null]);
  saveEvening(folder, one);
  assert.deepEqual(loadEvening(folder), one);
  const kept = { made: one.made, day: one.day, stocks: new Map(one.whole), beside: { found: { splits: [], open: [] } } };
  saveKept(folder, kept);
  assert.deepEqual(loadKept(folder), kept);
  rmSync(folder, { recursive: true });
});

test("a history cut out of a whole evening is what the evening before would have left", () => {
  const split = { ...stock(28, 5), splits: [{ date: DAYS[2]!, ratio: 3 }, { date: DAYS[27]!, ratio: 2 }] }, fresh = { ...stock(28), bars: [bar(DAYS[27]!, 10)] };
  const jump = (date: string) => ({ symbol: "AAA", date, jump: 0.5, until: DAYS[27]! });
  const kept = cut(evening(28, { AAA: stock(28), BBB: split, CCC: fresh }, {}, { beside: { found: { splits: [], open: [jump(DAYS[20]!), jump(DAYS[27]!)] }, counts: [1] } }));
  assert.equal(kept.day, "2026-12-24");
  assert.deepEqual([...kept.stocks.keys()], ["AAA", "BBB"]);
  assert.deepEqual(kept.stocks.get("AAA")!.bars, stock(28).bars.slice(0, -1));
  const { bars, splits } = kept.stocks.get("BBB")!;
  assert.deepEqual([bars.at(-1), splits], [{ time: DAYS[26], open: 10, high: 11, low: 9, close: 10, volume: 500 }, [{ date: DAYS[2], ratio: 3 }]]);
  assert.deepEqual(kept.beside, { found: { splits: [], open: [jump(DAYS[20]!)] }, counts: [1] });
});
