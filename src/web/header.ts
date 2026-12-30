// The band over the chart: the company and its industry group, a few figures, and the price.
import { pack, priceValues } from "../shared/measures.ts";
import { atPrice } from "../shared/live.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import { isGroup } from "../shared/industry.ts";
import { NAMES } from "../shared/names.ts";
import type { Outside } from "../shared/outside-hours.ts";
import { closesAt, isOpen, newYork } from "../shared/calendar.ts";
import { eastern, easternTime } from "../shared/eastern.ts";
import { changeOf, closeBefore, percentChange } from "../shared/series.ts";
import type { Bar, History } from "../shared/types.ts";
import { amount, dayText, direction, el, moved, price, shortDay, signed } from "./format.ts";
import { keepOutside, outsideNow } from "./outside.ts";
import { pastDay } from "./past.ts";
import { tintChanges } from "./tint.ts";

export interface Fact { label: string; text: string; hint: string }
export interface Named { name?: string; exchange?: string; fund?: string; firstTrade: string | null }

type Values = Record<string, Value>;

const number = (values: Values, id: string) => (typeof values[id] === "number" ? (values[id] as number) : null);

/** What follows from the bars on the chart, so that the band never lags behind it. */
export const barValues = ({ bars }: History): Values => (bars.length ? { ...priceValues(pack(bars), new Map()), change: changeOf(bars.at(-1)!, bars.at(-2)) } : {});

/** What the server measured, with the figures of the chart's bars (`own`) over it, whose latest day is `day`. The market value goes with that price, as in the table. */
export function together({ values, asOf }: Pick<StockValues, "values" | "asOf">, own: Values, day = ""): Values {
  const price = number(own, "price");
  const { marketValue = values.marketValue ?? null } = price ? atPrice({ values, priceDay: asOf ?? "" }, { price, change: number(own, "change"), day }) : {};
  return { ...values, ...own, marketValue };
}

/** The figures between name and price: three of the company and its price, then three of its volume. One that isn't known, or not yet, keeps its place with a dash. */
export function facts(values: Values, { index = false, group = false, fund = false, partial = false } = {}): Fact[][] {
  const fact = (id: string, label: string, hint: string, write: (x: number) => string): Fact => {
    const x = number(values, id);
    return x === null ? { label, hint, text: "—" } : { label, hint, text: write(x) };
  };
  const offHigh = fact("offHigh", NAMES.offHigh.name, "From the 52-week high", signed);
  const range = fact("range", NAMES.range.name, "The high less the low, in percent of the price", (x) => `${x.toFixed(1)}%`);
  // While a day is trading, its volume isn't a whole day's, so the one before is compared.
  const volume = fact("volumeVsAverage", partial ? "Prior volume against its 50-day average" : NAMES.volumeVsAverage.name, partial ? "Of the last full day, as today still trades" : "Of the day", signed);
  // The mean of many stocks moves less than any of them, and their volumes are of different days.
  if (group) return [[offHigh]];
  if (index) return [[offHigh, range], [volume]];
  return [
    [...(fund ? [] : [fact("marketValue", "Market value", "Price times shares outstanding", (x) => `$${amount(x)}`)]), offHigh, range],
    [
      volume,
      fact("avgVolume", NAMES.avgVolume.name, "Shares a day", amount),
      fact("dollarVolume", NAMES.dollarVolume.name, "Shares times price, a day", (x) => `$${amount(x)}`),
    ],
  ];
}

/** The industry group and its rank among all of them. */
export function groupText(values: Values): string {
  if (typeof values.groupName !== "string") return "";
  const rank = number(values, "groupRank"), of = number(values, "groupCount");
  return rank === null || of === null ? values.groupName : `${values.groupName} · ${rank} of ${of}`;
}

/** What only someone who asks for it sees: it shows while the pointer rests on the name. */
export const aboutText = ({ name, fund, exchange, firstTrade }: Named) =>
  [name, fund, exchange, firstTrade && `first traded ${firstTrade}`].filter(Boolean).join(" · ");

const NAMED = { after: "After hours", night: "Overnight", before: "Pre-market" };
/** The day where it isn't today's, with its year where that is another. */
const dayBefore = (day: string, today: string) => (day === today ? [] : [day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : dayText(day)]);

/** When a price outside regular trading is from. */
export const outsideText = ({ when, at, untimed }: Outside, now: number) =>
  (untimed ? NAMED[when] : [NAMED[when], ...dayBefore(newYork(at).day, newYork(now).day), easternTime(at)].join(", "));

/** What the last price of regular trading is: today's so far, or the close of a day. */
export function closeText({ time, partial }: Pick<Bar, "time" | "partial">, now: number): string {
  if (partial) return "Today so far";
  return ["At the close", ...dayBefore(time, newYork(now).day), eastern(closesAt(time))].join(", ");
}

interface Priced { price: number; /** In the price's own unit; null where that says nothing. */ change: number | null; percent: number | null; when: string }

/** One of the two blocks at the end of the band: price and change, and under them when that was. */
function priceBlock(tag: "b" | "strong", { price: now, change, percent, when }: Priced, title: string): HTMLElement {
  const block = el("div", "", { title }), line = el("div"), way = percent ?? change;
  line.append(el(tag, price(now)));
  if (way !== null) line.append(el("span", [change === null ? "" : moved(change, now), percent === null ? "" : change === null ? signed(percent) : `(${signed(percent)})`].filter(Boolean).join(" "), { class: direction(way) }));
  block.append(line, el("small", when));
  return block;
}

const BESIDE = "Outside regular trading, against the last close, in Eastern time. Ratings, screens, the chart, the table and alerts stay with regular trading.";

/** The price outside regular trading, and beside it the last one of it. While there can be one of the first, it has its room, so that nothing moves from stock to stock. */
function lastPrices(history: History | null, percent: number | null, symbol: string): HTMLElement[] {
  const now = Date.now(), bar = history?.bars.at(-1), outside = pastDay() || !bar ? null : outsideNow(symbol, now, bar.close, history!.wasCut), before = bar ? closeBefore(bar, history?.bars.at(-2)) : null;
  const beside = outside ? priceBlock("strong", { ...outside, change: outside.price - outside.close, percent: percentChange(outside.price, outside.close), when: outsideText(outside, now) }, BESIDE) : el("div");
  beside.hidden = !!pastDay() || isOpen(now);
  // A group's index is a mean, so only its percentages say something.
  const last = bar ? priceBlock("b", { price: bar.close, change: before !== null && !isGroup(symbol) ? bar.close - before : null, percent, when: closeText(bar, now) }, "The last price of regular trading, and its change against the close before") : el("div");
  return [beside, last];
}

function column(list: Fact[]) {
  const made = el("dl");
  for (const { label, hint, text } of list) {
    const row = el("div", "", { title: hint });
    row.append(el("dt", label), el("dd", text));
    made.append(row);
  }
  return made;
}

/** What the browser's tab says: first what one looks at, so that several can be told apart. */
export const tabTitle = (name: string, now: number | null) => [[name, now === null ? "" : price(now)].filter(Boolean).join(" "), "Stock Desk"].filter(Boolean).join(" · ");

const NOTHING: Pick<StockValues, "values" | "asOf"> = { values: {}, asOf: null };

export function makeHeader(box: HTMLElement) {
  const company = el("div", "", { id: "company" }), title = el("div", "", { id: "title" });
  const group = el("div", "", { id: "group", title: "Industry group, and its rank among all groups (1 is strongest)" });
  const figures = el("div", "", { id: "facts" }), last = el("div", "", { id: "last" });
  company.append(title, group);
  box.replaceChildren(company, figures, last);
  let wanted = "";
  let history: History | null = null;
  let stored = NOTHING, own: Values = {}, called = "", fund = false;
  const tinted = tintChanges();

  function draw() {
    // Without bars there is nothing to say about the price, stored or not.
    const values = history ? together(stored, own, history.bars.at(-1)?.time) : {};
    group.textContent = groupText(stored.values);
    figures.replaceChildren(...facts(values, { index: wanted.startsWith("^"), group: isGroup(wanted), fund, partial: history?.bars.at(-1)?.partial }).map(column));
    const now = number(values, "price"), change = number(values, "change");
    last.replaceChildren(...lastPrices(history, change, wanted));
    tinted(last.querySelector("b"), wanted, now);
    document.title = tabTitle(isGroup(wanted) ? called : wanted, now);
  }

  return {
    /** The stock on the chart and its prices, or null while they're on the way. */
    show(symbol: string, next: History | null) {
      if (symbol !== wanted) {
        stored = NOTHING;
        fund = false;
      }
      if (!next) {
        title.replaceChildren(isGroup(symbol) ? "…" : el("b", symbol), " …");
        title.title = "";
      }
      wanted = symbol;
      history = next;
      own = next ? barValues(next) : {};
      draw();
    },
    named(info: Named) {
      called = info.name ?? "";
      title.replaceChildren(...(isGroup(wanted) ? [el("b", info.name ?? "")] : [el("b", wanted), ` ${info.name ?? ""}`]));
      title.title = aboutText(info);
      fund = !!info.fund;
      if (fund) draw();
    },
    /** A price outside regular trading, or none: then those there are may have run out. */
    outside(next?: Outside) {
      if (next) keepOutside(next);
      if (!next || next.symbol === wanted) draw();
    },
    /** What the server measured, for what bars alone don't give. */
    measured(found: typeof stored | null) {
      stored = found ?? NOTHING;
      draw();
    },
  };
}
