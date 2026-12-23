import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk } from "./desk.ts";

let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1024, 720);
  page.tab.setDefaultTimeout(20_000);
  await page.open(desk.site);
  await at("#tree .tree-entry").first().waitFor();
});
after(async () => {
  await page?.close();
  desk?.close();
});
const at = (selector: string) => page.tab.locator(selector);
const press = (key: string) => page.tab.keyboard.press(key);

test("New stays beside search for empty and populated folders, including by keyboard", async () => {
  for (const count of [0, 1, 4, 40]) {
    await page.tab.evaluate(n => {
      const screens = Array.from({ length: n }, (_, i) => ({
        id: "screen-" + i, name: "Idea " + i, folder: "Growth", rules: [{ measure: "price", min: 10 }],
      }));
      localStorage.setItem("stock-desk:screens", JSON.stringify(screens));
      localStorage.setItem("tree-tab", JSON.stringify("Screens"));
    }, count);
    await page.tab.reload();
    await at("#tree [role=tab][aria-selected=true]").focus();
    await press("Tab");
    await press("Tab");
    await press("Enter");
    await at("#editor[open]").waitFor();
    assert.equal(await at("#screen-name").inputValue(), "");
    await press("Escape");
    assert.equal(await at(".tree-entry").count(), count);
    assert.equal(await at("#tree").evaluate(el => el.scrollWidth <= el.clientWidth), true);
  }
});

test("a folder starts an empty screen there and saving as new leaves the original", async () => {
  await at("summary .tree-action").first().click();
  await at("#editor[open]").waitFor();
  assert.equal(await at("#folder").inputValue(), "Growth");
  await press("Escape");
  await at('[data-entry="screen-0"]').click();
  await at("#rule-summary").click();
  await at("#screen-name").fill("Copy");
  await at("#copy-screen").click();
  const copy = at('.tree-entry:has-text("Copy") [data-entry]');
  await at('[data-entry="screen-0"]').click();
  await copy.focus();
  await press("F2");
  await at(".tree-entry input").fill("Renamed");
  await press("Enter");
  assert.equal(await at("#reports").inputValue(), "screen-0");
  await at('.tree-entry:has-text("Renamed")').click({ button: "right" });
  await at('[role=menuitem]:text-is("Delete")').click();
  assert.equal(await at("#reports optgroup[data-screens] option").count(), 40);
  await at('#said button').click();
  assert.equal(await at(".tree-entry").count(), 41);
  assert.equal(await at("#reports").inputValue(), "screen-0");
  assert.equal(await at('[data-entry="screen-0"]').innerText(), "Idea 0");
});

test("Undo reopens a deleted screen unless another screen was selected", async () => {
  const screens = at('#tree [role=tab]:text("Screens")');
  for (const switchScreen of [false, true]) {
    await screens.click();
    await at('[data-entry="screen-0"]').click();
    await at('[data-entry="screen-0"]').click({ button: "right" });
    await at('[role=menuitem]:text-is("Delete")').click();
    assert.equal(await at("#reports").inputValue(), "");
    if (switchScreen) {
      await screens.click();
      await at('[data-entry="screen-1"]').click();
    }
    await at("#said button").click();
    assert.equal(await at("#reports").inputValue(), switchScreen ? "screen-1" : "screen-0");
  }
});

test("inline list creation, double-click rename and Undo preserve a list's ID", async () => {
  await at('#tree [role=tab]:text("Lists")').click();
  await at(".tree-tools button").click();
  await at('input[aria-label="New list name"]').fill("Watch closely");
  await press("Enter");
  const row = at('.tree-entry:has-text("Watch closely") [data-entry]');
  await row.dblclick();
  await at(".tree-entry input").fill("Focus");
  await press("Enter");
  const renamed = at('.tree-entry:has-text("Focus") [data-entry]');
  const id = await renamed.getAttribute("data-entry");
  await renamed.click({ button: "right" });
  await at('[role=menuitem]:text-is("Delete")').click();
  await at("#said button").click();
  assert.equal(await renamed.getAttribute("data-entry"), id);
  assert.deepEqual(page.errors, []);
});
