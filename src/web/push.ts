// The worker beside the page: it keeps the page for when there is no network (offline.ts), shows a message that comes while the page is closed, and opens the stock when it's clicked. The
// browser runs it by itself, so it's a script of its own: navigator.serviceWorker.register("/push.js").

import { answerWithout, keepPage, type Fetching } from "./offline.ts";

/** The part of a service worker that is used: its types and those of a page can't be loaded together. */
interface Worker {
  addEventListener(type: "install" | "message", handler: (event: { waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: "fetch", handler: (event: Fetching) => void): void;
  addEventListener(type: "activate", handler: (event: { waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: "push", handler: (event: { data: { json(): unknown } | null; waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: "notificationclick", handler: (event: { notification: Notification; waitUntil(work: Promise<unknown>): void }) => void): void;
  registration: ServiceWorkerRegistration;
  clients: { claim(): Promise<void>; matchAll(only: { type: "window" }): Promise<{ navigate(url: string): Promise<unknown>; focus(): Promise<unknown> }[]>; openWindow(url: string): Promise<unknown> };
}
const worker = self as unknown as Worker;

// Only a page that is in its hands can be led to a stock, and the one that switched messages on isn't by itself.
worker.addEventListener("activate", (event) => event.waitUntil(Promise.all([worker.clients.claim(), worker.registration.navigationPreload?.enable()])));

// Where that fails the page asks again at its next visit; messages have to come all the same.
for (const type of ["install", "message"] as const) worker.addEventListener(type, (event) => event.waitUntil(keepPage().catch(() => {})));
worker.addEventListener("fetch", answerWithout);

worker.addEventListener("push", (event) => {
  const { title = "Stock desk", body = "", symbol = "", tag = title } = (event.data?.json() ?? {}) as Record<string, string>;
  // Always one: a browser takes the permission away from a page that gets messages and shows none.
  event.waitUntil(worker.registration.showNotification(title, { body, tag, data: symbol, icon: "/icon-512.png" }));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // A test message is about no stock: it leaves the page where it is.
  const symbol = String(event.notification.data ?? ""), address = `/#${encodeURIComponent(symbol)}`;
  event.waitUntil((async () => {
    const [page] = await worker.clients.matchAll({ type: "window" });
    if (!page) return worker.clients.openWindow(address);
    if (symbol) await page.navigate(address).catch(() => {});
    return page.focus();
  })());
});
