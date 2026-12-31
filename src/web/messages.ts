// The switch for messages to this device: they tell of a met alert also while the page is closed. Only
// for someone signed in, as the server then checks the alerts and knows whom to tell. And a message to
// try whether they come: what keeps one back on the device, as a Focus mode does, tells no page.
import { unheard } from "./alert-set.ts";
import { answered } from "./answer.ts";
import { el } from "./format.ts";
import { own } from "./keep.ts";
import { askPermission, permission, show } from "./notify.ts";
import { Refused } from "./own.ts";
import { wideButton } from "./panel-parts.ts";
import { WORKER } from "./place.ts";

interface Kept { key: string; endpoint: string | null }

async function ask(method: "GET" | "PUT" | "DELETE" | "POST", device?: PushSubscription): Promise<Response> {
  const response = await fetch(method === "POST" ? "/api/push/test" : "/api/push", {
    method, headers: { "X-Person": own.person!, ...(device && { "Content-Type": "application/json" }) }, ...(device && { body: JSON.stringify(device) }),
  });
  if (!response.ok) await answered(response);
  return response;
}

const kept = async () => await (await ask("GET")).json() as Kept;
const deviceNow = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;

/** Whether this device gets messages: the server has its address, and it's still the one the browser goes by. */
async function isOn(): Promise<boolean> {
  const [{ endpoint }, device] = await Promise.all([kept(), deviceNow()]);
  if (endpoint === null || !device) return false;
  // Browsers renew the address now and then.
  if (device.endpoint !== endpoint) await ask("PUT", device);
  return true;
}

async function turnOn() {
  await askPermission();
  if (permission() !== "granted") throw new Error("Notifications aren't allowed for this page. The browser's settings for it can change that.");
  const { key } = await kept();
  await navigator.serviceWorker.register(WORKER);
  const { pushManager } = await navigator.serviceWorker.ready;
  // One from before may be of another key.
  await (await pushManager.getSubscription())?.unsubscribe();
  const device = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {
    throw new Error("This browser's service for messages didn't answer. Please try again later.");
  });
  await ask("PUT", device);
}

async function turnOff() {
  await ask("DELETE");
  await (await deviceNow())?.unsubscribe();
}

/** An iPad says that it's a Mac, but no Mac has a touchscreen. */
const isApple = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Why there can be no messages here, in plain words; null where there can. */
export function without(): string | null {
  if ("PushManager" in globalThis && "serviceWorker" in navigator) return null;
  return isApple()
    ? "To get messages on an iPhone or iPad, add Stock Desk to the Home Screen first: the share button, then “Add to Home Screen”. Open it from there, and the switch is here."
    : "This browser can't get messages while Stock Desk is closed.";
}

const SENT = "Sent. Nothing appeared? Check this device's Focus or Do Not Disturb, and that notifications are allowed.";

/** The button for a test message, and under it what came of it. */
function trial(send: () => Promise<unknown>) {
  const said = el("p", "", { role: "status" });
  const button = wideButton("Send a test message", () => {
    button.disabled = true;
    void send().then(() => SENT, (error: Error) => error.message).then((text) => {
      said.textContent = text;
      said.hidden = false;
      button.disabled = false;
    });
  });
  said.hidden = true;
  return [button, said];
}

/** At home the page itself shows them, so it goes the way of a met alert there. */
async function tryHere(select: (symbol: string) => void) {
  await askPermission();
  if (permission() !== "granted") throw new Error(unheard());
  // Another tag each time, or the second would take the first one's place without a sound.
  await show({ title: "Test message", body: "This is how a met alert is told.", tag: `test ${Date.now()}`, symbol: "" }, select);
}

/** Fills the part of the Alerts panel about messages, and again after each change. */
export async function showMessages(root: HTMLElement, select: (symbol: string) => void) {
  // On one's own computer there is no server to send any.
  if (own.person === null) return root.replaceChildren(...(permission() === "missing" ? [] : trial(() => tryHere(select))));
  const why = without();
  if (why !== null) return root.replaceChildren(el("p", why));
  const draw = (on: boolean, said = "") => {
    const button = wideButton(on ? "Stop messages to this device" : "Get messages on this device", () => {
      button.disabled = true;
      void (on ? turnOff() : turnOn()).then(() => draw(!on), (error: Error) => draw(on, error.message));
    });
    // 409: the server has this device no more, so it has to be switched on again.
    const tryIt = () => ask("POST").catch((error: unknown) => {
      if (error instanceof Refused && error.status === 409) draw(false, error.message);
      throw error;
    });
    root.replaceChildren(el("p", on ? "This device gets a message when an alert is met, also while Stock Desk is closed." : "A message can tell you when an alert is met, also while Stock Desk is closed."), button, ...(on ? trial(tryIt) : []), ...(said ? [el("p", said, { role: "alert" })] : []));
  };
  await isOn().then(draw, (error: Error) => root.replaceChildren(el("p", `Whether this device gets messages can't be told just now: ${error.message}`)));
}
