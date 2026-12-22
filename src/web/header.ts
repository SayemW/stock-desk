// The company header: a few facts about the stock on the chart, in one line under its name.
import { currentBase, findBases } from "../shared/bases.ts";
import { pack, priceValues } from "../shared/measures.ts";
import { percentChange } from "../shared/series.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import type { History } from "../shared/types.ts";
import { api } from "./api.ts";
import { amount, direction, el, price, signed } from "./format.ts";

export interface Fact { label: string; text: string; tone?: string; hint?: string }

/** What follows from the bars on the chart, so that the header never lags behind it. */
export function barValues(history: History): Record<string, Value> {
  const bars = history.bars;
  if (!bars.length) return {};
  const base = currentBase(findBases(bars), bars);
  return {
    ...priceValues(pack(bars), new Map()),
    toPivot: base ? percentChange(base.pivot, bars.at(-1)!.close) : null,
  };
}

/** The header's facts in order; one whose value is unknown is left out. */
export function facts(values: Record<string, Value>, { index = false, partial = false } = {}): Fact[] {
  const list: Fact[] = [];
  const number = (id: string) => (typeof values[id] === "number" ? (values[id] as number) : null);
  const add = (id: string, label: string, write: (x: number) => Omit<Fact, "label">) => {
    const x = number(id);
    if (x !== null) list.push({ label, ...write(x) });
  };
  add("price", "", (x) => ({ text: price(x), tone: "last" }));
  add("change", "", (x) => ({ text: signed(x), tone: direction(x) }));
  // While a day is trading, its volume isn't a whole day's, so the one before is compared.
  add("volumeVsAverage", partial ? "Prior vol" : "Vol", (x) => ({ text: signed(x), hint: "Volume against its 50-day average" }));
  if (!index) {
    add("avgVolume", "Avg vol", (x) => {
      const dollars = number("dollarVolume");
      return { text: `${amount(x)}${dollars === null ? "" : ` · $${amount(dollars)}`}`, hint: "Average a day over 50 days, in shares and dollars" };
    });
  }
  add("offHigh", "Off high", (x) => ({ text: signed(x), hint: "From the 52-week high" }));
  add("range", "Range", (x) => ({ text: `${x.toFixed(1)}%`, hint: "Average daily range, 21 days" }));
  add("toPivot", "Buy point", (x) => ({ text: x < 0 ? `${(-x).toFixed(1)}% past` : `${x.toFixed(1)}% to go` }));
  add("marketValue", "Mkt value", (x) => ({ text: `$${amount(x)}` }));
  add("strength12", "RS", (x) => ({ text: String(x), hint: "Relative strength over 12 months, 1 to 99" }));
  if (typeof values.groupName === "string") {
    const rank = number("groupRank"), of = number("groupCount");
    list.push({
      label: "Group",
      text: `${values.groupName}${rank === null || of === null ? "" : ` · ${rank} of ${of}`}`,
      hint: "Industry group and its rank among all groups (1 is strongest)",
    });
  }
  return list;
}

export function makeHeader(box: HTMLElement) {
  let wanted = "";
  let history: History | null = null;
  let stored: Record<string, Value> = {};
  let own: Record<string, Value> = {};

  function draw() {
    const index = wanted.startsWith("^");
    box.replaceChildren(...facts({ ...stored, ...own }, { index, partial: history?.bars.at(-1)?.partial }).map((f) => {
      const item = el("span", "", f.hint ? { title: f.hint } : {});
      if (f.label) item.append(el("small", f.label), " ");
      item.append(el("b", f.text, f.tone ? { class: f.tone } : {}));
      return item;
    }));
  }

  async function load() {
    const symbol = wanted;
    if (!symbol || symbol.startsWith("^")) return;
    const found = await api<StockValues>(`values/${encodeURIComponent(symbol)}`).catch(() => null);
    if (!found || symbol !== wanted) return;
    stored = found.values;
    // Without bars there is nothing to say about the price or a base, stored or not.
    if (history) draw();
  }

  return {
    /** The stock on the chart and its prices, or null while they're on the way. */
    show(symbol: string, next: History | null) {
      if (symbol !== wanted) stored = {};
      wanted = symbol;
      history = next;
      own = next ? barValues(next) : {};
      if (!next) return box.replaceChildren();
      draw();
      void load();
    },
    /** Ranks arrive and change while the download goes on. */
    refresh: () => void load(),
  };
}
