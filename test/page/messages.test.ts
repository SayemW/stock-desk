// The switch for messages to this device, and what a click on one does: `npm run test:page`.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openBrowser, type Page } from "../../scripts/browser.ts";
import { openDesk, STOCKS } from "./desk.ts";

const [first, second] = STOCKS.map((s) => s.symbol) as [string, string];
let desk: Awaited<ReturnType<typeof openDesk>>, page: Page;
/** What the server of the online version has of this browser. */
let endpoint: string | null = null;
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
