// "Check for updates" in the menu (⋯) of the desktop app, with a stand-in for the app's side: `npm run test:page`. PICTURES names a folder for what it looks like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import type { AppUpdate } from "../../src/shared/app-update.ts";
import { openDesk } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
let state: AppUpdate = { version: "0.4.0", looks: true, what: "nothing yet" };
const asked: string[] = [];

before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
});
after(async () => {
  await page?.close();
  desk?.close();
});

const menu = () => page.tab.locator("#more"), line = () => page.tab.locator("#app-update");
const says = (text: string) => page.tab.waitForFunction((wanted) => document.querySelector<HTMLElement>("#app-update")?.innerText.replace(/\s+/g, " ").trim() === wanted, text);

test("in a browser there is nothing of it", async () => {
  await page.open(desk.site);
  await page.tab.waitForFunction(() => !!document.querySelector("#late-said"));
  await page.tab.click("#more-button");
  assert.equal(await line().count(), 0);
  await page.tab.keyboard.press("Escape");
});

const CASES: [string, Omit<AppUpdate, "version" | "looks">, string][] = [
  ["start", { what: "nothing yet" }, "Version 0.4.0 Check for updates"],
  ["looking", { what: "looking" }, "Looking for updates"],
  ["newest", { what: "newest" }, "Up to date, version 0.4.0"],
  ["getting", { what: "getting", next: "0.5.0", percent: 40 }, "Getting version 0.5.0, 40%"],
  ["ready", { what: "ready", next: "0.5.0" }, "Version 0.5.0 is ready Restart now Or it opens at the next start."],
  ["offline", { what: "offline" }, "Couldn't look, no connection Look again"],
  ["no-room", { what: "no room", next: "0.5.0" }, "No room on the disk for 0.5.0 Look again Version 0.4.0 goes on."],
  ["refused", { what: "refused", next: "0.5.0" }, "Version 0.5.0 doesn't start on this computer Version 0.4.0 goes on."],
  ["failed", { what: "failed" }, "The update couldn't be taken Look again Version 0.4.0 goes on."],
];

test("in the app each case has its words, inside the menu", async () => {
  await page.tab.exposeFunction("appSays", (word: string) => { asked.push(word); return state; });
  await page.tab.addInitScript(() => {
    const say = (window as unknown as { appSays(word: string): Promise<AppUpdate> }).appSays;
    Object.assign(window, { stockDeskApp: { look: () => say("look"), restart: () => say("restart"), howFar: () => say("howFar") } });
  });
  await page.open(`${desk.site}?app`);
  await line().waitFor({ state: "attached" });
  for (const [name, now, words] of [...CASES, ["without-key", { what: "nothing yet" }, "Version 0.4.0"] as const]) {
    state = { version: "0.4.0", looks: name !== "without-key", ...now };
    await page.tab.click("#more-button");
    await says(words);
    const [inside, around] = [(await line().boundingBox())!, (await menu().boundingBox())!];
    assert.ok(inside.x >= around.x && inside.x + inside.width <= around.x + around.width && around.x + around.width <= 1440, name);
    if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${name}.png`, clip: { x: 1100, y: 0, width: 340, height: 260 } });
    await page.tab.keyboard.press("Escape");
  }
});

test("a press is answered in the open menu, and a restart asks where a screen is being written", async () => {
  state = { version: "0.4.0", looks: true, what: "nothing yet" };
  await page.tab.click("#more-button");
  await says("Version 0.4.0 Check for updates");
  asked.length = 0;
  state = { version: "0.4.0", looks: true, what: "looking" };
  await line().getByRole("button").click();
  await says("Looking for updates");
  assert.equal(asked[0], "look");
  state = { version: "0.4.0", looks: true, what: "ready", next: "0.5.0" };
  await says("Version 0.5.0 is ready Restart now Or it opens at the next start.");
  assert.ok(await menu().isVisible());
  let question = "";
  page.tab.once("dialog", (dialog) => { question = dialog.message(); void dialog.dismiss(); });
  // Opening one closes the menu.
  await page.tab.evaluate(() => document.querySelector<HTMLDialogElement>("#editor")!.show());
  await page.tab.click("#more-button");
  await line().getByRole("button").click();
  assert.match(question, /isn't saved/);
  assert.ok(!asked.includes("restart"));
  await page.tab.evaluate(() => document.querySelector<HTMLDialogElement>("#editor")!.close());
  if (!await menu().isVisible()) await page.tab.click("#more-button");
  await line().getByRole("button").click();
  assert.ok(asked.includes("restart"));
});
