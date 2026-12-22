// Shows a message that comes while the page is closed, and opens the stock when it's clicked. The
// browser runs it by itself, so it's a script of its own: navigator.serviceWorker.register("/push.js").

/** The part of a service worker that is used: its types and those of a page can't be loaded together. */
interface Worker {
  addEventListener(type: "push", handler: (event: { data: { json(): unknown } | null; waitUntil(work: Promise<unknown>): void }) => void): void;
  addEventListener(type: "notificationclick", handler: (event: { notification: Notification; waitUntil(work: Promise<unknown>): void }) => void): void;
  registration: ServiceWorkerRegistration;
  clients: { matchAll(only: { type: "window" }): Promise<{ navigate(url: string): Promise<unknown>; focus(): Promise<unknown> }[]>; openWindow(url: string): Promise<unknown> };
}
const worker = self as unknown as Worker;

worker.addEventListener("push", (event) => {
  const { title = "Stock desk", body = "", symbol = "" } = (event.data?.json() ?? {}) as Record<string, string>;
  // Always one: a browser takes the permission away from a page that gets messages and shows none.
  event.waitUntil(worker.registration.showNotification(title, { body, tag: title, data: symbol }));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const address = `/#${encodeURIComponent(String(event.notification.data ?? ""))}`;
  event.waitUntil((async () => {
    const [page] = await worker.clients.matchAll({ type: "window" });
    if (!page) return worker.clients.openWindow(address);
    await page.navigate(address).catch(() => {});
    return page.focus();
  })());
});
