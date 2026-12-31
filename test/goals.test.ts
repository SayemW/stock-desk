import { build } from "esbuild";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { test } from "node:test";
import { dayCost, HEAVY, ORDINARY, peopleWithin, PLANNED, shares } from "../scripts/day-cost.ts";
import { faults, FIRST_VISIT, HOST, PARTS, SHARE, zipped, type ReadyFile } from "../scripts/goals.ts";
import { atOnce, isCopied, PAGE, STYLES } from "../scripts/page.ts";

/** What isn't fetched on the first visit of someone who is signed in. */
const LATER = new Set(["help.html", "sign-in.html", "privacy.html", "stream.html", "style.css", "icon-180.png", "icon-512.png", "app.webmanifest"]);

test("script, styles and page keep to their part of the first visit", async () => {
  const [page, styles] = await Promise.all([build({ ...PAGE, sourcemap: false, write: false }), build({ ...STYLES, write: false })]);
  const first = atOnce(page.metafile), script = page.outputFiles.filter(({ path }) => first.includes(relative(".", path)));
  assert.ok(script.length === first.length && page.outputFiles.length > first.length);
  const copied = readdirSync("src/web").filter((f) => isCopied(f) && !LATER.has(f)).map((f) => readFileSync(`src/web/${f}`));
  const size = [...[...script, ...styles.outputFiles].map((f) => f.contents), ...copied].reduce((sum, one) => sum + zipped(one), 0);
  assert.ok(size <= PARTS.page, `${size} bytes zipped, and ${PARTS.page} is the most`);
});

test("the parts of the first visit add up to no more than the whole", () => {
  assert.ok(Object.values(PARTS).reduce((sum, part) => sum + part, 0) <= FIRST_VISIT);
});

test("forty people on a heavy day, or five hundred on an ordinary one, stay under half of what is free", () => {
  for (const [people, habits] of [[40, HEAVY], [500, ORDINARY]] as const) {
    for (const [what, share] of Object.entries(shares(dayCost(people, PLANNED, habits)))) {
      assert.ok(share <= SHARE.day, `${people} people, ${what}: ${(100 * share).toFixed(1)}%`);
    }
  }
  assert.ok(peopleWithin(1, PLANNED, ORDINARY) >= 1000);
});

test("as many people fit as the scarcest part allows, and marking each alert at each check would let in few", () => {
  const most = peopleWithin(1, PLANNED, HEAVY), all = (people: number) => Math.max(...Object.values(shares(dayCost(people, PLANNED, HEAVY))));
  assert.ok(all(most) <= 1 && all(most + 1) > 1);
  assert.ok(peopleWithin(1, { ...PLANNED, eachAlert: true }, HEAVY) < 15);
});

test("files that are too many, too large or missing are named", () => {
  const file = (path: string, size: number, bytes = size): ReadyFile => ({ path, bytes, zipped: size });
  const parts = { first: /^first\.json$/, stock: /^stocks\// };
  const good = [file("first.json", PARTS.first), file("stocks/AAPL.json", 9000)];
  assert.deepEqual(faults(good, parts), []);
  assert.deepEqual(faults(good.slice(0, 1), parts), ['no file for "stock"']);
  assert.match(faults([...good, file("stocks/KO.json", PARTS.stock + 1)], parts).join(), /^stocks\/KO\.json has 15361 bytes zipped/);
  assert.match(faults([...good, file("past.json", 9, HOST.fileBytes + 1)], parts).join(), /^past\.json has .* more than the host takes/);
  const many = Array.from({ length: 18_001 }, (_, i) => file(`${i}`, 1));
  assert.deepEqual(faults(many, {}), ["18001 files, and 18000 is the most"]);
});
