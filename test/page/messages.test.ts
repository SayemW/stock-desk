// The switch for messages to this device, and what a click on one does: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
/** What the server of the online version has of this browser. */
let endpoint: string | null = null;
/** How it answers a test message. */
let answer: { status: number; json?: { error: string } } = { status: 204 };
const sent: string[] = [];
before(async () => {
  desk = await openDesk();
  page = await openBrowser(1440, 900);
  page.tab.setDefaultTimeout(20_000);
  await page.tab.context().grantPermissions(["notifications"]);
  await page.tab.route("**/api/push", async (route) => {
    const method = route.request().method();
    sent.push(`${method} ${route.request().headers()["x-person"]}`);
    if (method === "GET") return route.fulfill({ json: { key: "BKEY", endpoint } });
    endpoint = method === "PUT" ? (route.request().postDataJSON() as { endpoint: string }).endpoint : null;
    return route.fulfill({ status: 204 });
  });
  await page.tab.route("**/api/push/test", (route) => {
    sent.push(`TEST ${route.request().headers()["x-person"]}`);
    return route.fulfill(answer);
  });
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id: 7, name: "Ann" } }));
  await page.tab.route("**/api/own**", (route) => route.fulfill({ status: 503, json: { error: "Not here" } }));
  // The desk's own server knows nobody, and has one set of lists.
  await page.tab.route("**/api/watch**", (route) => {
    const headers = route.request().headers();
    delete headers["x-person"];
    return route.continue({ headers });
  });
  // No push service answers a test: the browser's part ends here.
  await page.tab.addInitScript(() => {
    // Not in the frame with the stream, which has no storage.
    if (window !== top) return;
    localStorage.setItem("own-person", "7");
    let device: { endpoint: string; unsubscribe: () => Promise<boolean> } | null = null;
    Object.assign(PushManager.prototype, {
      getSubscription: () => Promise.resolve(device),
      subscribe: () => Promise.resolve(device = { endpoint: "https://push.example/1", unsubscribe: () => { device = null; return Promise.resolve(true); } }),
    });
  });
});
after(async () => {
  await page?.close();
  desk?.close();
});

const button = (name: string) => page.tab.getByRole("button", { name });

test("messages are switched on and off in the Alerts panel", async () => {
  await page.open(`${desk.site}#${first}`);
  await page.tab.locator('[data-panel="alerts"]').click();
  await button("Get messages on this device").click();
  await button("Stop messages to this device").waitFor();
  assert.equal(endpoint, "https://push.example/1");
  assert.ok(sent.includes("PUT 7"));
  await button("Stop messages to this device").click();
  await button("Get messages on this device").waitFor();
  assert.equal(endpoint, null);
});

test("a test message goes by the server, and what came of it stands under the button", async () => {
  const test = button("Send a test message"), said = page.tab.locator("#panel [role=status]");
  assert.equal(await test.count(), 0, "not while messages are off");
  await button("Get messages on this device").click();
  await test.click();
  await said.filter({ hasText: "Do Not Disturb" }).waitFor();
  assert.ok(sent.includes("TEST 7"));
  answer = { status: 503, json: { error: "Please try again later." } };
  await test.click();
  await said.filter({ hasText: "Please try again later." }).waitFor();
  assert.doesNotMatch(await said.innerText(), /Disturb/);
  // The server has this device no more: it's offered again.
  answer = { status: 409, json: { error: "Please switch them on again." } };
  await test.click();
  await button("Get messages on this device").waitFor();
  assert.match(await page.tab.locator("#panel [role=alert]").innerText(), /switch them on again/);
});

test("two notices of one alert are one, and a click on it opens the stock on this page", async () => {
  await button("Get messages on this device").click();
  await button("Stop messages to this device").waitFor();
  const worker = page.tab.context().serviceWorkers()[0] ?? await page.tab.context().waitForEvent("serviceworker");
  const shown = await worker.evaluate(async (symbol) => {
    const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
    for (const title of ["from the page", "from the server"]) {
      const data = JSON.stringify({ title, body: "", symbol, tag: "one" });
      if (title === "from the page") await registration.showNotification(title, { tag: "one", data: symbol });
      else self.dispatchEvent(new (self as unknown as { PushEvent: new (type: string, init: { data: string }) => Event }).PushEvent("push", { data }));
    }
    await new Promise((done) => { setTimeout(done, 300); });
    const all = await registration.getNotifications(), [notification] = all;
    self.dispatchEvent(new (self as unknown as { NotificationEvent: new (type: string, init: { notification: Notification }) => Event }).NotificationEvent("notificationclick", { notification: notification! }));
    return all.map((n) => n.title);
  }, second);
  assert.deepEqual(shown, ["from the server"]);
  await page.tab.waitForFunction((s) => document.querySelector("#title")?.textContent?.startsWith(`${s} `), second);
  assert.equal(page.tab.context().pages().length, 1);
});

test("a click on a test message leaves the stock on the page", async () => {
  const before = page.tab.url(), worker = page.tab.context().serviceWorkers()[0]!;
  await worker.evaluate(async () => {
    const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
    await registration.showNotification("Test message", { tag: "test", data: "" });
    const [notification] = await registration.getNotifications({ tag: "test" });
    self.dispatchEvent(new (self as unknown as { NotificationEvent: new (type: string, init: { notification: Notification }) => Event }).NotificationEvent("notificationclick", { notification: notification! }));
    await new Promise((done) => { setTimeout(done, 300); });
  });
  assert.equal(page.tab.url(), before);
});
