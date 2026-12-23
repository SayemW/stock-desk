import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

test("both bug controls use one draft, with explicit review and no private page data", async t => {
  const desk = await openDesk();
  t.after(desk.close);
  const page = await openBrowser(1024, 720);
  t.after(() => page.close());
  const tab = page.tab;
  await page.open(desk.site + "#" + STOCKS[0]!.symbol);
  await tab.waitForSelector("#years tbody td", { state: "attached" });
  for (const width of [430, 760, 1024]) {
    await tab.setViewportSize({ width, height: 720 });
    const centers = await tab.locator("#bug, #more-button").evaluateAll(buttons => buttons.map(button => {
      const { top, height } = button.getBoundingClientRect();
      return top + height / 2;
    }));
    assert.equal(centers[0], centers[1]);
  }
  await tab.evaluate(() => {
    window.open = (url, target, features) => {
      document.body.dataset.opened = JSON.stringify([url, target, features]);
      return null;
    };
    window.dispatchEvent(new ErrorEvent("error", { error: new TypeError(location.href + " private notes") }));
  });
  await tab.click("#bug");
  const dialog = tab.locator("#bug-dialog"), review = dialog.locator(".review");
  const issue = dialog.getByLabel("What went wrong?");
  await review.click();
  assert.equal(await tab.getAttribute("body", "data-opened"), null);
  await issue.fill("Check " + desk.site);
  await review.click();
  assert.equal(await tab.getAttribute("body", "data-opened"), null);
  await issue.fill("Chart blank");
  await dialog.getByLabel("What did you expect?").fill("A price");
  await tab.keyboard.press("Escape");
  await tab.click("#more-button");
  await tab.click("#report-bug");
  assert.equal(await issue.inputValue(), "Chart blank");
  await review.click();
  const [url, target, features] = JSON.parse((await tab.getAttribute("body", "data-opened"))!);
  assert.equal(target, "_blank");
  assert.equal(features, "noopener,noreferrer");
  const params = new URL(url).searchParams;
  assert.equal(params.get("observed"), "Chart blank");
  assert.equal(params.get("expected"), "A price");
  const context = params.get("environment")!;
  assert.match(context, /Days .*\nHome .*1024 × 720/);
  assert.ok(context.includes(STOCKS[0]!.symbol));
  assert.ok(context.includes("TypeError"));
  assert.ok(!context.includes("private") && !context.includes("127.0.0.1"));
  assert.ok((await dialog.innerText()).includes("public"));
  await dialog.getByRole("button", { name: "Clear" }).click();
  assert.equal(await issue.inputValue(), "");
});
