// The band over the chart: the company and its industry group, a few figures, and the price.
import { pack, priceValues } from "../shared/measures.ts";
import type { Value } from "../shared/measure-types.ts";
import { isGroup } from "../shared/industry.ts";
import { NAMES } from "../shared/names.ts";
import type { History } from "../shared/types.ts";
import { tint } from "./tint.ts";
import { amount, direction, el, price, signed } from "./format.ts";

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
export const aboutText = ({ exchange, firstTrade }: Named) =>
  [exchange, firstTrade && `first traded ${firstTrade}`].filter(Boolean).join(" · ");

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
  let stored: Values = {}, own: Values = {}, called = "";
  /** The price shown last, and whose it was. */
  let seen: { symbol: string; price: number } | null = null;

  function draw() {
    // Without bars there is nothing to say about the price, stored or not.
    const values = history ? { ...stored, ...own } : {};
    group.textContent = groupText(stored);
    figures.replaceChildren(...facts(values, { index: wanted.startsWith("^"), group: isGroup(wanted), partial: history?.bars.at(-1)?.partial }).map(column));
    const now = number(values, "price"), change = number(values, "change");
    last.replaceChildren();
    if (now !== null) {
      const shown = el("b", price(now));
      last.append(shown);
      if (seen?.symbol === wanted) tint(shown, seen.price, now);
      seen = { symbol: wanted, price: now };
    }
    if (change !== null) last.append(el("span", signed(change), { class: direction(change) }));
    document.title = tabTitle(isGroup(wanted) ? called : wanted, now);
  }

  return {
    /** The stock on the chart and its prices, or null while they're on the way. */
    show(symbol: string, next: History | null) {
      if (symbol !== wanted) stored = {};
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
    /** What the server measured, for what bars alone don't give. */
    measured(values: Values) {
      stored = values;
      draw();
    },
  };
}
