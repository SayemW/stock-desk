import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser } from "../../scripts/browser.ts";
import { areDetails } from "../../src/shared/report.ts";
import { openDesk, STOCKS } from "./desk.ts";
import { hosted } from "./hosted.ts";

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

/** What a page sent, and what it's told; `answer` is changed by the tests. */
type Sent = Record<"observed" | "expected" | "details", string>;
const picture = (page: Awaited<ReturnType<typeof openBrowser>>, name: string) => process.env.PICTURES && page.tab.screenshot({ path: `${process.env.PICTURES}/${name}.png` });

test("online a report is sent without GitHub, and the text stays until it has arrived", async t => {
  const desk = await openDesk([], { files: true });
  t.after(desk.close);
  const page = await openBrowser(1024, 720);
  t.after(() => page.close());
  const tab = page.tab, sent: Sent[] = [];
  let answer: { status: number; json: object } | "down" = "down";
  await hosted(page, desk.site);
  await tab.route("**/report", route => {
    sent.push(route.request().postDataJSON() as Sent);
    return answer === "down" ? route.abort() : route.fulfill(answer);
  });
  await page.open(desk.site + "#" + STOCKS[0]!.symbol);
  await tab.waitForSelector("#years tbody td", { state: "attached" });
  await tab.click("#bug");
  const dialog = tab.locator("#bug-dialog"), send = dialog.locator(".send"), said = dialog.getByRole("status"), issue = dialog.getByLabel("What went wrong?");
  assert.equal(await dialog.locator(".review").isVisible(), false);
  assert.match(await dialog.innerText(), /public[^]*for everybody to read[^]*no account/);
  await send.click();
  await issue.fill("See https://private.example");
  await send.click();
  assert.match(await said.innerText(), /Remove addresses and links/);
  assert.equal(sent.length, 0);

  await issue.fill("Chart blank");
  await dialog.getByLabel("What did you expect?").fill("A price");
  await picture(page, "online");
  await send.click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog .send")!.textContent === "Try again");
  assert.equal(await said.innerText(), "No answer. Is there a connection? Your text is still here.");
  answer = { status: 429, json: { error: "That's all for today." } };
  await send.click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog [role=status]")!.textContent!.startsWith("That's all for today."));
  await picture(page, "refused");
  assert.equal(await issue.inputValue(), "Chart blank");
  assert.match((await dialog.getByText("Open it on GitHub instead").getAttribute("href"))!, /^https:\/\/github\.com\/SayemW\/stock-desk\/issues\/new\?template=bug\.yml&title=Chart\+blank/);
  answer = { status: 200, json: { sent: true } };
  await send.click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog [role=status]")!.textContent!.startsWith("Sent"));
  await picture(page, "sent");
  assert.equal(await issue.inputValue(), "");
  assert.equal(sent.length, 3);
  assert.deepEqual([sent[2]!.observed, sent[2]!.expected], ["Chart blank", "A price"]);
  assert.ok(areDetails(sent[2]!.details), sent[2]!.details);
  assert.ok(sent[2]!.details.startsWith(STOCKS[0]!.symbol));
});

test("in the app it goes through the app where that has the address, and else GitHub's form is there", async t => {
  const desk = await openDesk();
  t.after(desk.close);
  const page = await openBrowser(1024, 720);
  t.after(() => page.close());
  const tab = page.tab, sent: Sent[] = [];
  let open = true;
  await tab.exposeFunction("appTakes", (report: Sent) => { sent.push(report); return sent.length === 1 ? "No connection." : null; });
  await tab.exposeFunction("appOpen", () => open);
  await tab.addInitScript(() => {
    const { appTakes, appOpen } = window as unknown as { appTakes(report: unknown): unknown; appOpen(): Promise<boolean> }, state = { version: "0.4.0", looks: false, what: "nothing yet" };
    Object.assign(window, { stockDeskApp: { look: async () => state, howFar: async () => state, restart: async () => {}, reports: async () => ({ open: await appOpen(), name: "Mac app 0.4.0" }), report: appTakes } });
  });
  await page.open(desk.site);
  // Before the page's script has run, a click does nothing.
  await tab.waitForSelector("#years tbody td", { state: "attached" });
  await tab.click("#bug");
  const dialog = tab.locator("#bug-dialog"), send = dialog.locator(".send"), said = dialog.getByRole("status");
  await dialog.getByLabel("What went wrong?").fill("Chart blank");
  await send.click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog .send")!.textContent === "Try again");
  assert.equal(await said.innerText(), "No connection. Your text is still here.");
  await send.click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog [role=status]")!.textContent!.startsWith("Sent"));
  assert.ok(areDetails(sent[1]!.details) && sent[1]!.details.includes("Mac app 0.4.0"), sent[1]!.details);
  await tab.keyboard.press("Escape");
  open = false;
  await tab.click("#bug");
  await dialog.locator(".review").waitFor();
  assert.equal(await send.isVisible(), false);
});

test("before signing in too, on a phone and a wide screen", async t => {
  const desk = await openDesk();
  t.after(desk.close);
  const page = await openBrowser(390, 844);
  t.after(() => page.close());
  const tab = page.tab, sent: Sent[] = [];
  await tab.route("**/report", route => {
    sent.push(route.request().postDataJSON() as Sent);
    return route.fulfill({ json: { sent: true } });
  });
  await page.open(desk.site + "sign-in.html");
  // The button is there before its script.
  await tab.waitForLoadState();
  await picture(page, "sign-in");
  await tab.click("#report");
  const dialog = tab.locator("#bug-dialog");
  await dialog.getByLabel("What went wrong?").fill("I can't sign in");
  await picture(page, "sign-in-dialog");
  const box = (await dialog.boundingBox())!;
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844);
  await dialog.locator(".send").click();
  await tab.waitForFunction(() => document.querySelector("#bug-dialog [role=status]")!.textContent!.startsWith("Sent"));
  assert.ok(areDetails(sent[0]!.details) && sent[0]!.details.startsWith("Sign-in page"), sent[0]!.details);
});
