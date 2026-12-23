// The splits on their way to the step that asks SEC: no price goes with them, and with them that step asks Yahoo nothing.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { takeSplits, writeSplits } from "../scripts/split-list.ts";
import { db } from "../src/server/db.ts";
import { everySplit } from "../src/server/old-splits.ts";
import { splitsOf } from "../src/server/adjusted.ts";

const SPLIT = { date: "2024-06-10", ratio: 10 }, LONG_AGO = { date: "2007-07-18", ratio: 1.5 };

test("the list has the splits and the first day, and the store of another machine takes them", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "splits-")), file = join(folder, "splits.json"), put = db.prepare("INSERT INTO prices (symbol, outcome, bars, fetched_at, splits, first_trade, dividends) VALUES (?, 'ok', ?, 1, ?, ?, ?)");
  t.after(() => rmSync(folder, { recursive: true }));
  put.run("AAA", JSON.stringify([{ time: "2026-12-23", close: 123.4567 }]), JSON.stringify([{ ...SPLIT, close: 123.4567 }]), "1999-01-22", JSON.stringify([{ date: "2026-12-01", amount: 7.77 }]));
  put.run("BRK.B", null, "[]", null, null);
  put.run("NONE", null, null, null, null);
  assert.equal(writeSplits(file), 2);
  assert.equal(readFileSync(file, "utf8"), '[{"symbol":"AAA","firstTrade":"1999-01-22","splits":[{"date":"2024-06-10","ratio":10}]},{"symbol":"BRK.B","firstTrade":null,"splits":[]}]');

  // The other machine: from the evenings before it has the splits of long ago.
  db.exec("DELETE FROM prices");
  db.prepare("INSERT INTO old_splits VALUES ('AAA', '1999-01-22', ?, '2026-12-01')").run(JSON.stringify([LONG_AGO]));
  const asked = t.mock.method(globalThis, "fetch", () => Promise.reject(new Error("Nobody is to be asked")));
  assert.equal(takeSplits(file), 2);
  assert.deepEqual([await splitsOf("AAA"), await splitsOf("BRK.B")], [[SPLIT], []]);
  assert.deepEqual(await everySplit("AAA", () => Promise.reject(new Error("Nor for the old ones")), Date.parse("2026-12-24")), { splits: [LONG_AGO, SPLIT] });
  assert.equal(asked.mock.callCount(), 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM prices WHERE bars IS NOT NULL").get()!.n, 0);
});

test("a list of another form is refused as a whole", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "splits-")), file = join(folder, "splits.json"), good = { symbol: "CCC", firstTrade: null, splits: [SPLIT] };
  t.after(() => rmSync(folder, { recursive: true }));
  for (const wrong of [
    [], {}, [good, null], [{ ...good, symbol: "x'; --" }], [{ ...good, close: 1 }], [{ ...good, firstTrade: "1999" }], [{ ...good, splits: [{ ...SPLIT, ratio: 0 }] }],
    [{ ...good, splits: [{ ...SPLIT, ratio: "2" }] }], [{ ...good, splits: [{ ...SPLIT, date: 20240610 }] }], [{ ...good, splits: [{ ...SPLIT, price: 9 }] }], [{ symbol: "CCC", splits: [] }],
  ]) {
    writeFileSync(file, JSON.stringify(wrong));
    assert.throws(() => takeSplits(file), /another form/, JSON.stringify(wrong));
  }
  assert.equal(db.prepare("SELECT 1 FROM prices WHERE symbol = 'CCC'").get(), undefined);
});
