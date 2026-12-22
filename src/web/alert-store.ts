// The alerts kept in this browser, and the latest price known for each of their stocks.
import { levels, quote, rests, type Quote, type StockAlert } from "../shared/alerts.ts";
import type { Bar } from "../shared/types.ts";
import { begun, makeChecker } from "./alert-checker.ts";
import { api } from "./api.ts";
import { own } from "./keep.ts";

const KEY = "stock-desk:alerts";

function valid(a: Partial<StockAlert> | null): a is StockAlert {
  return !!a && typeof a.symbol === "string" && typeof a.kind === "string" && Object.hasOwn(levels, a.kind) &&
    typeof a.above === "boolean" && (a.target === null || Number.isFinite(a.target));
}

/** Null if what is stored can't be read, so that it's never written over. */
function read(text: string | null): StockAlert[] | null {
  try {
    const found: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(found) && found.every(valid) ? found : null;
  } catch {
    return null;
  }
}

function newer(chart: Quote | undefined, bulk: Quote | undefined): Quote | null {
  if (!bulk || !chart) return bulk ?? chart ?? null;
  if (chart.date !== bulk.date) return chart.date > bulk.date ? chart : bulk;
  return chart.fetchedAt > bulk.fetchedAt ? chart : bulk;
}

/** The latest price known for each stock with an alert. */
function makeQuotes(symbols: () => string[], changed: () => void) {
  let quotes: Record<string, Quote> = {};
  let state: "checking" | "ready" | "failed" = "checking";
  let request = 0;
  const viewed = new Map<string, Quote>();
  return {
    state: () => state,
    latest: (symbol: string) => newer(viewed.get(symbol), quotes[symbol]),
    async refresh() {
      const id = ++request, wanted = [...new Set(symbols())];
      const found = wanted.length ? await api<Record<string, Quote>>(`alert-quotes?${new URLSearchParams(wanted.map((s) => ["symbol", s]))}`).catch(() => null) : {};
      if (request !== id) return;
      if (found) quotes = found;
      state = found ? "ready" : "failed";
      changed();
    },
    /** They are asked for anew: the alerts have changed. */
    restart() {
      state = "checking";
      changed();
      void this.refresh();
    },
    observe(symbol: string, bars: Bar[], fetchedAt: string) {
      viewed.set(symbol, quote(bars, Date.parse(fetchedAt) || 0));
      changed();
    },
  };
}

export type AlertStore = ReturnType<typeof makeAlertStore>;

/** `changed` is called whenever an alert or a price does. */
export function makeAlertStore(changed: () => void) {
  const first = read(own.getItem(KEY));
  let resting = (first ?? []).filter(rests);
  let alerts = begun((first ?? []).filter((a) => !rests(a)));
  const quotes = makeQuotes(() => alerts.map((a) => a.symbol), changed);

  function keep(next: StockAlert[]) {
    own.setItem(KEY, JSON.stringify([...next, ...resting]));
    alerts = next;
  }

  const { check, unchecked } = makeChecker({
    read: () => read(own.getItem(KEY))?.filter((a) => !rests(a)) ?? null, all: () => alerts, hold: (next) => { alerts = next; }, keep, changed,
  });

  // Changed in another tab, or on another device.
  own.on(KEY, (value) => {
    const next = read(value);
    if (!next) return;
    resting = next.filter(rests);
    alerts = begun(next.filter((a) => !rests(a)));
    quotes.restart();
  });

  return {
    check,
    unchecked,
    readable: first !== null,
    all: () => alerts,
    state: quotes.state,
    latest: quotes.latest,
    refresh: quotes.refresh,
    observe: quotes.observe,
    /** False if the browser wouldn't store them; then nothing has changed. */
    save(next: StockAlert[]): boolean {
      try {
        keep(next);
      } catch {
        return false;
      }
      quotes.restart();
      return true;
    },
  };
}
