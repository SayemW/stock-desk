// Asks for the latest prices of what's on the screen, about once a minute while someone can see it.
import { MOST_LIVE, type LiveAnswer } from "../shared/live.ts";
import { post } from "./api.ts";

const EVERY = 60_000;
/** Always asked for: every stock's strength line is measured against it. */
export const INDEX = "^GSPC";

export interface LiveOptions {
  /** The stock on the chart, or "" before there is one. */
  open: () => string;
  /** The symbols of the table rows in view. */
  rows: () => string[];
  /** Called with each answer. `today` can be for a stock no longer open: compare its symbol. */
  show: (answer: LiveAnswer) => void;
}

/** Starts asking. The server knows when the market is open, and asks nobody when it isn't. */
export function startLive({ open, rows, show }: LiveOptions) {
  let timer: number | undefined;
  let request = 0;

  async function ask() {
    clearTimeout(timer);
    if (document.hidden) return;
    const mine = ++request;
    const symbol = open();
    const symbols = [INDEX, ...rows()].filter((s) => s !== symbol).slice(0, MOST_LIVE - 1);
    if (symbol || symbols.length) {
      // Without an answer the last prices stay, with the time they are from.
      const answer = await post<LiveAnswer>("live", { symbols, open: symbol || null }).catch(() => null);
      // A newer request has its own answer and its own timer.
      if (mine !== request) return;
      if (answer) show(answer);
    }
    timer = window.setTimeout(() => void ask(), EVERY);
  }

  let soon: number | undefined;
  /** For when the stock or the rows in view change; several calls close together make one request. */
  function refresh() {
    clearTimeout(soon);
    soon = window.setTimeout(() => void ask(), 250);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void ask();
  });
  void ask();
  return { refresh };
}
