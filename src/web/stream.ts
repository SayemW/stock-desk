// Yahoo's own stream of prices, which the browser is connected to itself: the open stock's trades as they happen, in regular
// hours and outside them. It only adds to the ordinary answers, as a quiet stock has nothing to say here for minutes.
// The connection is in a frame of its own (stream-frame.ts), so that Yahoo isn't told the address of the site.
import { isOpen } from "../shared/calendar.ts";
import { sideOf, type Outside } from "../shared/outside-hours.ts";
import { STREAM_PAGE } from "../shared/page-rules.ts";
import { yahooName } from "../shared/spark.ts";
import { regularTrade, type Trade } from "../shared/trades.ts";
import { toCent } from "./alert-set.ts";
import type { Said } from "./stream-message.ts";

/** ms before it's tried again, twice as long each time, up to the most. */
const FIRST = 2000, MOST = 300_000;
/** A connection that held for so long was a good one: the waits begin anew. */
const HELD = 60_000;
/** Without a connection by then there won't be one, as where the frame's file couldn't be fetched. */
const OPENS_WITHIN = 20_000;
/** How often it's looked whether trading has begun or ended. */
const LOOK = 30_000;
/** Prices are shown this many ms apart at the least. */
const DRAWN = 300;
const DAY = 86_400_000;

/** A trade of the stock outside regular hours; null for any other. What the frame says is a stranger's word, so all of it is looked at. */
export function tradeOf(symbol: string, said: unknown): Outside | null {
  const { name, price, close, at, isRegular } = (said ?? {}) as Partial<Said>;
  if (name !== yahooName(symbol) || isRegular !== false || ![price, close, at].every(Number.isFinite)) return null;
  // In the night there are also messages with the latest price, dated by the day alone and without its change.
  if (at! % DAY === 0) return null;
  const when = sideOf(at!), trade = { symbol, price: toCent(price!), close: toCent(close!), at: at! };
  return when && trade.price > 0 && trade.close > 0 ? { ...trade, when } : null;
}

/** The same for a trade of today's regular hours. */
export function regularOf(symbol: string, said: unknown, now: number): Trade | null {
  const { name, price, at, isRegular } = (said ?? {}) as Partial<Said>;
  if (name !== yahooName(symbol) || isRegular !== true || ![price, at].every(Number.isFinite)) return null;
  return regularTrade(symbol, toCent(price!), at!, now);
}

export interface StreamOptions {
  /** The stock whose trades are wanted, or "" for none. */
  open: () => string;
  /** The latest trade outside regular hours, a few times a second at most. */
  heard: (trade: Outside) => void;
  /** Each trade in regular hours. */
  traded: (trade: Trade) => void;
  /** Called now and then: trading outside regular hours may have begun or ended. */
  look: () => void;
}

/** The hidden frame, a stranger to the page, and where the browser can also without the cookies it has of Yahoo. */
function makeFrame(): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("credentialless", "");
  frame.hidden = true;
  frame.src = STREAM_PAGE;
  document.body.append(frame);
  return frame;
}

/** Of the trades that come close together only the last is shown. */
function fewerOf(heard: (trade: Outside) => void) {
  let latest: Outside, drawing: number | undefined;
  const forget = () => { clearTimeout(drawing); drawing = undefined; };
  return {
    forget,
    add(trade: Outside) {
      latest = trade;
      drawing ??= window.setTimeout(() => { forget(); heard(latest); }, DRAWN);
    },
  };
}

/** How long to wait before the next try. */
function makeWaits() {
  let tries = 0, until = 0;
  return {
    left: () => until - Date.now(),
    /** `held`: for how many ms the connection that is lost was there. */
    lost(held: number) {
      tries = held > HELD ? 0 : tries + 1;
      until = Date.now() + Math.min(MOST, FIRST * 2 ** Math.max(0, tries - 1));
    },
  };
}

/** At each half minute of the clock, as trading begins and ends on a whole one: looked at later, the connection would begin or end late. */
function lookOnTime(look: () => void) {
  setTimeout(() => { look(); lookOnTime(look); }, LOOK - (Date.now() % LOOK));
}

const isTrading = (now: number) => isOpen(now) || !!sideOf(now);

/** One connection for the page, while someone can see it and there is trading. */
export function startStream({ open, heard, traded, look }: StreamOptions) {
  let frame: HTMLIFrameElement | null = null, isConnected = false, begun = 0, on = "", timer: number | undefined, soon: number | undefined;
  const trades = fewerOf(heard), waits = makeWaits();

  const wanted = () => (document.hidden || !isTrading(Date.now()) ? "" : open());

  /** With the frame its connection ends. */
  function close() {
    clearTimeout(timer);
    frame?.remove();
    frame = null;
    isConnected = false;
    on = "";
    trades.forget();
  }
  function lost() {
    waits.lost(isConnected ? Date.now() - begun : 0);
    close();
    follow();
  }
  function connect() {
    clearTimeout(timer);
    if (waits.left() > 0) return void (timer = window.setTimeout(follow, waits.left()));
    begun = Date.now();
    frame = makeFrame();
    timer = window.setTimeout(lost, OPENS_WITHIN);
  }
  /** Goes over to the stock that is wanted now, or to none. */
  function follow() {
    const next = wanted();
    if (!next) return close();
    if (!frame) return connect();
    if (!isConnected || next === on) return;
    // To any origin, as the frame has none that could be named.
    frame.contentWindow?.postMessage({ leave: on && yahooName(on), follow: yahooName(next) }, "*");
    on = next;
    trades.forget();
  }
  window.addEventListener("message", ({ source, data }: MessageEvent<unknown>) => {
    if (!frame || source !== frame.contentWindow) return;
    if (data === "closed") return lost();
    if (data === "open") {
      clearTimeout(timer);
      isConnected = true;
      return follow();
    }
    const trade = on && tradeOf(on, data), regular = on && regularOf(on, data, Date.now());
    if (trade) trades.add(trade);
    if (regular) traded(regular);
  });

  document.addEventListener("visibilitychange", follow);
  lookOnTime(() => { follow(); look(); });
  follow();
  /** For when another stock is open; going through many asks only for the last. */
  return () => {
    clearTimeout(soon);
    soon = window.setTimeout(follow, 250);
  };
}
