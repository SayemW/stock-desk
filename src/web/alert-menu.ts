// Alerts on the chart: where their lines are, and how one is set. What a right-click offers is in alert-offer.ts.
import { evaluate, type StockAlert } from "../shared/alerts.ts";
import type { AlertStore } from "./alert-store.ts";
import type { ChartAlerts } from "./alert-lines.ts";
import { hearing, put } from "./alert-set.ts";
import { loadLater } from "./build.ts";
import { openMenu, type Spot } from "./context-menu.ts";
import { el } from "./format.ts";
import { pastDay } from "./past.ts";

export const say = (at: Spot, ...texts: string[]) => openMenu(at, "Alert", texts.map((text) => el("p", text)));

/** Sets an alert, or moves the `old` one, and says at the spot what there is to say. */
export type SetAlert = (at: Spot, wanted: Pick<StockAlert, "symbol" | "kind" | "target">, old?: StockAlert) => void;

export function makeAlertMenu(store: AlertStore) {
  /** Says so at the spot if it can't be, or if nobody will hear of it. */
  function set(at: Spot, wanted: Pick<StockAlert, "symbol" | "kind" | "target">, old?: StockAlert) {
    const why = put(store, wanted, old);
    if (why) return say(at, why);
    // One moved has been heard of before.
    if (old) return;
    void hearing().then((silent) => { if (silent) say(at, `Alert set for ${wanted.symbol}.`, silent); });
  }

  const chart: ChartAlerts = {
    of(symbol) {
      if (pastDay()) return [];
      return store.all().filter((a) => a.symbol === symbol).flatMap((alert) => {
        const level = alert.met && alert.kind !== "price" ? alert.met.level : evaluate(alert, store.latest(symbol)).target;
        return level === null ? [] : [{ alert, level }];
      });
    },
    offer(at, clicked) {
      if (pastDay()) return say(at, "Alerts wait for today's prices. Go back to today to set one.");
      void loadLater().then((all) => all.offerAlerts(at, clicked, store, set), () => say(at, "The server didn't answer. Please try again."));
    },
    move(alert, target, at) { set(at, { symbol: alert.symbol, kind: "price", target }, alert); },
  };
  return chart;
}
