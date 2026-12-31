// The alerts kept in this browser, and the latest price known for each of their stocks.
import { levels, quote, rests, type Quote, type StockAlert } from "../shared/alerts.ts";
import type { Bar } from "../shared/types.ts";
import { MOST_LIVE, type LiveAnswer } from "../shared/live.ts";
import { begun, makeChecker } from "./alert-checker.ts";
import { api, post } from "./api.ts";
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

/** The averages as stored, with the prices of now, for stocks that aren't on the chart. */
async function look(symbols: readonly string[]): Promise<Record<string, Quote>> {
  const parts = Array.from({ length: Math.ceil(symbols.length / MOST_LIVE) }, (_, i) => symbols.slice(i * MOST_LIVE, (i + 1) * MOST_LIVE));
  const found = await Promise.all(parts.map(async (some) => {
    const [stored, live] = await Promise.all([
      api<Record<string, Quote>>(`alert-quotes?${new URLSearchParams(some.map((s) => ["symbol", s]))}`),
      // Without them the last close has to do.
      post<LiveAnswer>("live", { symbols: some, open: null }).catch(() => null),
    ]);
    return Object.entries(stored).map(([symbol, quote]) => [symbol, quote && { ...quote, price: live?.quotes[symbol]?.price ?? quote.price }] as const);
  }));
  return Object.fromEntries(found.flat());
}

/** The latest price known for each stock with an alert. */
function makeQuotes(symbols: () => string[], changed: () => void) {
  let quotes: Record<string, Quote> = {}, unlisted: string[] = [];
  let state: "checking" | "ready" | "failed" = "checking";
  let request = 0;
  const viewed = new Map<string, Quote>();
  return {
    state: () => state,
    latest: (symbol: string) => newer(viewed.get(symbol), quotes[symbol]),
    isUnlisted: (symbol: string) => unlisted.includes(symbol),
    async refresh() {
      const id = ++request, wanted = [...new Set(symbols())];
      const found = wanted.length ? await api<Record<string, Quote>>(`alert-quotes?${new URLSearchParams(wanted.map((s) => ["symbol", s]))}`).catch(() => null) : {};
      const blank = found ? wanted.filter((symbol) => !found[symbol]) : [], none = blank.length ? await post<string[]>("unlisted", blank).catch(() => []) : [];
      if (request !== id) return;
      unlisted = none;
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
    moved(symbol: string, bars: Bar[]) { viewed.set(symbol, quote(bars, Date.now())); },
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
    read: () => read(own.getItem(KEY))?.filter((a) => !rests(a)) ?? null, all: () => alerts, hold: (next) => { alerts = next; }, keep, changed, checking: () => own.checking,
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
    isUnlisted: quotes.isUnlisted,
    look,
    refresh: quotes.refresh,
    observe: quotes.observe,
    moved: quotes.moved,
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
