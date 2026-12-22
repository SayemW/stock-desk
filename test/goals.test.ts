import { build } from "esbuild";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { AS_TODAY, dayCost, PLANNED, shares } from "../scripts/day-cost.ts";
import { faults, FIRST_VISIT, HOST, PARTS, SHARE, zipped, type ReadyFile } from "../scripts/goals.ts";
import { isCopied, PAGE } from "../scripts/page.ts";

/** What isn't fetched on the first visit of someone who is signed in. */
const LATER = new Set(["help.html", "sign-in.html"]);

test("script, styles and page keep to their part of the first visit", async () => {
  const { outputFiles } = await build({ ...PAGE, sourcemap: false, write: false });
  const copied = readdirSync("src/web").filter((f) => isCopied(f) && !LATER.has(f));
  const size = zipped(outputFiles[0]!.contents) + copied.reduce((sum, f) => sum + zipped(readFileSync(`src/web/${f}`)), 0);
  assert.ok(size <= PARTS.page, `${size} bytes zipped, and ${PARTS.page} is the most`);
});

test("the parts of the first visit add up to no more than the whole", () => {
  assert.ok(Object.values(PARTS).reduce((sum, part) => sum + part, 0) <= FIRST_VISIT);
});

test("a day of fifty people stays under half of what is free", () => {
  for (const [what, share] of Object.entries(shares(dayCost(50, PLANNED)))) {
    assert.ok(share <= SHARE.day, `${what}: ${(100 * share).toFixed(1)}%`);
  }
  // As the page asks today it wouldn't, so the plan matters.
  assert.ok(shares(dayCost(50, AS_TODAY)).calls > SHARE.day);
});

test("files that are too many, too large or missing are named", () => {
  const file = (path: string, size: number, bytes = size): ReadyFile => ({ path, bytes, zipped: size });
  const parts = { table: /^table\.json$/, stock: /^stocks\// };
  const good = [file("table.json", PARTS.table), file("stocks/AAPL.json", 9000)];
  assert.deepEqual(faults(good, parts), []);
  assert.deepEqual(faults(good.slice(0, 1), parts), ['no file for "stock"']);
  assert.match(faults([...good, file("stocks/KO.json", PARTS.stock + 1)], parts).join(), /^stocks\/KO\.json has 10241 bytes zipped/);
  assert.match(faults([...good, file("past.json", 9, HOST.fileBytes + 1)], parts).join(), /^past\.json has .* more than the host takes/);
  const many = Array.from({ length: 18_001 }, (_, i) => file(`${i}`, 1));
  assert.deepEqual(faults(many, {}), ["18001 files, and 18000 is the most"]);
});
