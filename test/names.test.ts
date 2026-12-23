import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { MEASURES } from "../src/shared/measures.ts";
import { NAMES } from "../src/shared/names.ts";
import { colourNames } from "../src/web/chart-colours.ts";

/** What ratings and figures used to be called, and two names that belong to someone else. */
const OLD = [
  /Strength, 12|12-month strength|Relative strength, |RS 12M|12M rank|[Ss]trength line|Strength against|strength rating/,
  /\bCombined\b|[Cc]ombined rating/, /EPS rating|[Ee]arnings rating|EPS rtg/, /[Ii]ndustry (group )?rating|Ind rtg/,
  /[Bb]uying \/ selling|[Bb]uying and selling(?! pressure from)|Buy\/sell/, /[Ss]ales and profits|Sales\+profit/, /Steadiness|Earnings steadiness|"Steady"/,
  /Off high|Vol vs avg|[Vv]olume vs average|"In dollars"|[Ss]horter average|[Ll]onger average|"Daily range"/, /\bSMR\b|Acc\/Dis\b/,
];
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** Comments may say what they like: only what can show counts. */
const shown = (path: string) => (path.endsWith(".ts") ? read(path).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "") : read(path));

test("nothing on the page, in the help or in the guides goes by an old name", () => {
  const files = ["src/web", "src/shared", "src/server"].flatMap((folder) =>
    readdirSync(new URL(`../${folder}`, import.meta.url)).filter((f) => /\.(ts|html)$/.test(f)).map((f) => `${folder}/${f}`));
  assert.ok(files.length > 100);
  const guides = readdirSync(new URL("../docs/", import.meta.url)).filter(f => f.endsWith(".md")).map(f => `docs/${f}`);
  for (const file of [...files, "README.md", ...guides]) {
    for (const old of OLD) assert.equal(old.exec(shown(file))?.[0], undefined, `${file}: ${String(old)}`);
  }
});

test("a rating has one name, and the ids that saved screens and columns go by stay", () => {
  const byId = new Map(MEASURES.map((m) => [m.id, m]));
  for (const [id, { name, short }] of Object.entries(NAMES)) {
    assert.ok(byId.get(id)?.name.startsWith(name), id);
    assert.equal(byId.get(id)?.short, short);
  }
});

test("the averages' colours are named by the lengths on the chart", () => {
  const averages = (timeframe: Parameters<typeof colourNames>[0]) => { const { short, long } = colourNames(timeframe); return [short, long]; };
  assert.deepEqual(averages("D"), ["50-day average", "200-day average"]);
  assert.deepEqual(averages("W"), ["10-week average", "40-week average"]);
  assert.deepEqual(averages("M"), [null, "10-month average"]);
  assert.deepEqual(averages(""), ["50-bar average", null]);
});
