// What the top bar says during the first download: closes of all stocks first, then each one's full days.

/** How far the first download is, in stocks. */
export interface Filling {
  /** What is being fetched now. Some stocks get no closes, so their number doesn't tell. */
  phase: "closes" | "days";
  /** With closes at least. */
  closes: number;
  /** With full days: volume, highs and lows too. */
  days: number;
  of: number;
  /** Until all have their full days; null while that can't be told. */
  minutes: number | null;
}

const count = (n: number) => n.toLocaleString("en-US");
const GOES_ON = "If you close the app, it carries on where it stopped.";

/** What the bar says, and the sentences behind it. */
export function firstWords({ phase, closes, days, of, minutes }: Filling) {
  if (phase === "closes") return {
    textContent: `First start: closing prices, ${count(closes)} of ${count(of)} stocks`,
    title: `Two years of closing prices come first, in a few minutes. Then changes, averages and screens on them work. Ratings are there already: the published ones of the last evening. A stock you open comes whole at once. ${GOES_ON}`,
    className: "first",
  };
  return {
    textContent: `Prices of ${count(Math.max(closes, days))} stocks ready. Volume, highs and lows: ${count(days)} of ${count(of)}${minutes ? `, ${minutes} min left` : ""}`,
    title: `Prices, changes and averages are there for these stocks, and the published ratings. What needs volume, highs or lows comes stock by stock, the most widely held first, and shows a dash until then. A stock you open comes whole at once. ${GOES_ON}`,
    className: "first",
  };
}
