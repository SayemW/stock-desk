// The Market panel where Yahoo lacks the newest day of an index: `npm run test:page`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openBrowser } from "../../scripts/browser.ts";
import { db } from "../../src/server/db.ts";
import type { History } from "../../src/shared/types.ts";
import { openDesk } from "./desk.ts";

test("an index without the newest day says of when it is, and shows no change", async () => {
  const desk = await openDesk([], { files: true }), key = "history:2:^DJI";
  const { value } = db.prepare("SELECT value FROM cache WHERE key = ?").get(key) as { value: string }, whole = JSON.parse(value) as History;
  db.prepare("UPDATE cache SET value = ? WHERE key = ?").run(JSON.stringify({ ...whole, bars: whole.bars.slice(0, -1) }), key);
  const [before, newest] = whole.bars.slice(-2).map((b) => b.time), page = await openBrowser(1440, 900);
  try {
    await page.open(`${desk.site}#^GSPC`);
    await page.tab.locator('#strip [data-panel="market"]').click();
    const details = page.tab.locator("#panel .detail");
    await details.filter({ hasText: "As of" }).waitFor();
    const texts = await details.allInnerTexts();
    assert.deepEqual(texts.map((text) => text.includes("%")), [true, true, false, true]);
    assert.ok(texts[2]!.includes(`As of ${before}; no price of ${newest} yet`), texts[2]);
    assert.deepEqual(page.errors, []);
    if (process.env.SHOT) await page.tab.screenshot({ path: process.env.SHOT });
  } finally {
    await page.close();
    desk.close();
  }
});
