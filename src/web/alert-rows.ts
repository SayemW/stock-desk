// Setting one kind of alert on all rows selected in the table, with Undo.
import { levels, type StockAlert } from "../shared/alerts.ts";
import { say as tell } from "./alert-menu.ts";
import { averageText, priceLine } from "./alert-offer.ts";
import { putAll, reasons, unheard, without, type Average } from "./alert-set.ts";
import type { AlertStore } from "./alert-store.ts";
import { choice, openMenu, type Spot } from "./context-menu.ts";
import { el, price } from "./format.ts";
import { askPermission, permission } from "./notify.ts";
import { pastDay } from "./past.ts";
import { say } from "./undo.ts";

const AVERAGES: readonly Average[] = ["sma50", "sma200"];
type Symbols = readonly string[];

/** `stocks` is how the rows are called in what is said: the symbol, or how many. */
export function alerting(store: AlertStore, stocks: (symbols: Symbols) => string) {
  async function set(at: Spot, symbols: Symbols, wanted: Pick<StockAlert, "kind" | "target">) {
    // Asked at once, as some browsers want that right after the click. Nothing waits for the answer: the panel says what it was.
    const silent = permission() === "default" ? "" : unheard();
    void askPermission();
    const found = await putAll(store, symbols, wanted).catch(() => null);
    if (!found) return tell(at, "The prices couldn't be had. Try again in a moment.");
    const { set: done, refused } = found;
    const level = wanted.target === null ? averageText(wanted.kind as Average) : price(wanted.target);
    if (done.length) {
      say(`Alert at ${level} on ${stocks(done.map((a) => a.symbol))}`, () => {
        if (!store.save(done.reduce(without, store.all()))) tell(at, "Could not save alerts in this browser.");
      });
    }
    if (refused.length || silent) tell(at, ...reasons(refused), ...(done.length && silent ? [silent] : []));
  }

  /** None on a past day, as alerts wait for today's prices. */
  return (symbols: Symbols) => (pastDay() || !store.readable ? [] : [
    choice("Set an alert…", (at) => openMenu(at, `Set an alert on ${stocks(symbols)}`, [
      el("strong", `Alert on ${stocks(symbols)}`),
      ...AVERAGES.map((kind) => choice(`At its ${levels[kind].toLowerCase()}`, () => void set(at, symbols, { kind, target: null }))),
      // One price for many stocks makes no sense.
      ...(symbols.length === 1 ? [priceLine(null, (target) => void set(at, symbols, { kind: "price", target }))] : []),
    ])),
  ]);
}
