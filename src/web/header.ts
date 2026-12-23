// The band over the chart: the company and its industry group, a few figures, and the price.
import { pack, priceValues } from "../shared/measures.ts";
import type { Value } from "../shared/measure-types.ts";
import { isGroup } from "../shared/industry.ts";
import { clockTime } from "../shared/live.ts";
import { NAMES } from "../shared/names.ts";
import type { Outside } from "../shared/outside-hours.ts";
import { newYork } from "../shared/calendar.ts";
import { percentChange } from "../shared/series.ts";
import type { History } from "../shared/types.ts";
import { tintChanges } from "./tint.ts";
import { amount, dayText, direction, el, price, signed } from "./format.ts";

export interface Fact { label: string; text: string; hint: string }
export interface Named { name?: string; exchange?: string; firstTrade: string | null }

type Values = Record<string, Value>;

const number = (values: Values, id: string) => (typeof values[id] === "number" ? (values[id] as number) : null);

/** What follows from the bars on the chart, so that the band never lags behind it. */
export const barValues = ({ bars }: History): Values => (bars.length ? priceValues(pack(bars), new Map()) : {});

/** The figures between name and price: three of the company and its price, then three of its volume. One that isn't known, or not yet, keeps its place with a dash. */
export function facts(values: Values, { index = false, group = false, partial = false } = {}): Fact[][] {
  const fact = (id: string, label: string, hint: string, write: (x: number) => string): Fact => {
    const x = number(values, id);
    return { label, hint, text: x === null ? "—" : write(x) };
  };
  const offHigh = fact("offHigh", NAMES.offHigh.name, "From the 52-week high", signed);
  const range = fact("range", NAMES.range.name, "The high less the low, in percent of the price", (x) => `${x.toFixed(1)}%`);
  // While a day is trading, its volume isn't a whole day's, so the one before is compared.
  const volume = fact("volumeVsAverage", partial ? "Prior volume against its 50-day average" : NAMES.volumeVsAverage.name, partial ? "Of the last full day, as today still trades" : "Of the day", signed);
  // The mean of many stocks moves less than any of them, and their volumes are of different days.
  if (group) return [[offHigh]];
  if (index) return [[offHigh, range], [volume]];
  return [
    [fact("marketValue", "Market value", "Price times shares outstanding", (x) => `$${amount(x)}`), offHigh, range],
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
export const aboutText = ({ name, exchange, firstTrade }: Named) =>
  [name, exchange, firstTrade && `first traded ${firstTrade}`].filter(Boolean).join(" · ");

/** A price after the close or before the open, against the close: when, and what it is. The day is said where it isn't today's. */
export function outsideText({ when, price: now, close, at }: Outside, today: string) {
  const { day } = newYork(at), change = now - close;
  return {
    when: `${when === "after" ? "After hours" : "Before the open"}, ${day === today ? "" : `${dayText(day).slice(0, -5)} `}${clockTime(at)}`,
    price: price(now),
    change: `${change > 0 ? "+" : ""}${change.toFixed(now < 1 ? 4 : 2)} (${signed(percentChange(now, close))})`,
  };
}

/** The last price of regular trading and, under it, the one outside it; that line is there without one, too. */
function lastPrice(now: number | null, change: number | null, outside: Outside | null): HTMLElement[] {
  const regular = el("div"), beside = el("div", "", { title: "Outside regular trading, against the last close, in New York's time. Ratings, screens, the chart and alerts stay with regular trading." });
  if (now !== null) regular.append(el("b", price(now)));
  if (change !== null) regular.append(el("span", signed(change), { class: direction(change) }));
  if (now !== null && outside) {
    const text = outsideText(outside, newYork(Date.now()).day);
    beside.append(text.when, el("strong", text.price), el("span", text.change, { class: direction(outside.price - outside.close) }));
  }
  return [regular, beside];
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

export function makeHeader(box: HTMLElement) {
  const company = el("div", "", { id: "company" }), title = el("div", "", { id: "title" });
  const group = el("div", "", { id: "group", title: "Industry group, and its rank among all groups (1 is strongest)" });
  const figures = el("div", "", { id: "facts" }), last = el("div", "", { id: "last" });
  company.append(title, group);
  box.replaceChildren(company, figures, last);
  let wanted = "";
  let history: History | null = null;
  let outside: Outside | null = null;
  let stored: Values = {}, own: Values = {}, called = "";
  const tinted = tintChanges();

  function draw() {
    // Without bars there is nothing to say about the price, stored or not.
    const values = history ? { ...stored, ...own } : {};
    group.textContent = groupText(stored);
    figures.replaceChildren(...facts(values, { index: wanted.startsWith("^"), group: isGroup(wanted), partial: history?.bars.at(-1)?.partial }).map(column));
    const now = number(values, "price"), change = number(values, "change");
    last.replaceChildren(...lastPrice(now, change, outside));
    tinted(last.querySelector("b"), wanted, now);
    document.title = tabTitle(isGroup(wanted) ? called : wanted, now);
  }

  return {
    /** The stock on the chart and its prices, or null while they're on the way. */
    show(symbol: string, next: History | null) {
      if (symbol !== wanted) {
        stored = {};
        outside = null;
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
    },
    /** The price outside regular trading; null where there is none, or no longer. */
    outside(next: Outside | null) {
      if (!next && !outside) return;
      outside = next?.symbol === wanted ? next : null;
      draw();
    },
    /** What the server measured, for what bars alone don't give. */
    measured(values: Values) {
      stored = values;
      draw();
    },
  };
}
