// Yahoo's own stream of prices, which the page opens itself: the open stock's trades outside regular hours as
// they happen. It only adds to the ordinary answers, as a quiet stock has nothing to say here for minutes.
import { sideOf, type Outside } from "../shared/outside-hours.ts";
import { yahooName } from "../shared/spark.ts";
import { toCent } from "./alert-set.ts";

const ADDRESS = "wss://streamer.finance.yahoo.com/?version=2";
/** ms before it's tried again, twice as long each time, up to the most. */
const FIRST = 2000, MOST = 300_000;
/** A connection that held for so long was a good one: the waits begin anew. */
const HELD = 60_000;
/** How often it's looked whether trading outside regular hours has begun or ended. */
const LOOK = 30_000;
/** Prices are shown this many ms apart at the least. */
const DRAWN = 300;

/** The numbers and texts of a protobuf message by their field; see `yfinance/pricing.proto` for which is which. */
export function fieldsOf(bytes: Uint8Array): Map<number, number | string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found = new Map<number, number | string>();
  let at = 0;
  const whole = () => {
    let sum = 0, size = 1, byte: number;
    do {
      byte = view.getUint8(at++);
      sum += (byte & 127) * size;
      size *= 128;
    } while (byte & 128);
    return sum;
  };
  while (at < bytes.length) {
    const key = whole(), field = Math.floor(key / 8), kind = key & 7;
    if (kind === 0) found.set(field, whole());
    else if (kind === 5) { found.set(field, view.getFloat32(at, true)); at += 4; }
    else if (kind === 1) { found.set(field, view.getFloat64(at, true)); at += 8; }
    else if (kind === 2) {
      const long = whole();
      found.set(field, new TextDecoder().decode(bytes.subarray(at, at + long)));
      at += long;
    } else throw new Error("Not a message of prices");
  }
  return found;
}

const NAME = 1, PRICE = 2, TIME = 3, HOURS = 7, CHANGE = 12, REGULAR = 1;

/** What a message says of a trade outside regular hours; null for any other, and for what can't be read. */
export function readTrade(symbol: string, data: unknown): Outside | null {
  try {
    const { message } = JSON.parse(String(data)) as { message: string };
    const of = fieldsOf(Uint8Array.from(atob(message), (c) => c.charCodeAt(0)));
    const [price, time, change] = [PRICE, TIME, CHANGE].map((field) => Number(of.get(field) ?? 0)) as [number, number, number];
    // Whole numbers with a sign are sent doubled.
    const at = time / 2, when = sideOf(at), close = toCent(price - change);
    if (of.get(NAME) !== yahooName(symbol) || of.get(HOURS) === REGULAR || !when || !(price > 0) || !(close > 0)) return null;
    return { symbol, when, price: toCent(price), close, at };
  } catch {
    return null;
  }
}

export interface StreamOptions {
  /** The stock whose trades are wanted, or "" for none. */
  open: () => string;
  heard: (trade: Outside) => void;
  /** Called now and then: trading outside regular hours may have begun or ended. */
  look: () => void;
}

/** One connection for the page, while someone can see it and there is trading outside regular hours. */
export function startStream({ open, heard, look }: StreamOptions) {
  let socket: WebSocket | null = null, on = "", tries = 0, again: number | undefined;
  let latest: Outside | null = null, drawing: number | undefined;

  const wanted = () => (document.hidden || !sideOf(Date.now()) ? "" : open());

  function show() {
    drawing = undefined;
    if (latest && latest.symbol === on) heard(latest);
    latest = null;
  }
  function close() {
    clearTimeout(again);
    again = undefined;
    const had = socket;
    socket = null;
    on = "";
    had?.close();
  }
  function connect() {
    const made = new WebSocket(ADDRESS), begun = Date.now();
    socket = made;
    made.onopen = () => follow();
    made.onmessage = ({ data }) => {
      if (socket !== made) return;
      latest = readTrade(on, data) ?? latest;
      if (latest) drawing ??= window.setTimeout(show, DRAWN);
    };
    made.onclose = () => {
      // Closed by us, for good or for another.
      if (socket !== made) return;
      close();
      tries = Date.now() - begun > HELD ? 0 : tries + 1;
      again = window.setTimeout(() => { again = undefined; follow(); }, Math.min(MOST, FIRST * 2 ** Math.max(0, tries - 1)));
    };
  }
  /** Goes over to the stock that is wanted now, or to none. */
  function follow() {
    const next = wanted();
    if (!next) return close();
    if (!socket) return void (again === undefined && connect());
    if (socket.readyState !== WebSocket.OPEN || next === on) return;
    if (on) socket.send(JSON.stringify({ unsubscribe: [yahooName(on)] }));
    socket.send(JSON.stringify({ subscribe: [yahooName(next)] }));
    on = next;
  }

  let soon: number | undefined;
  document.addEventListener("visibilitychange", follow);
  setInterval(() => { follow(); look(); }, LOOK);
  follow();
  /** For when another stock is open; going through many asks only for the last. */
  return () => {
    clearTimeout(soon);
    soon = window.setTimeout(follow, 250);
  };
}
