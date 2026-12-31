// What is wrong in Yahoo's daily prices and no rule can find: looked up by hand, with a source each.
import type { Bar, History, Split } from "./types.ts";
import { wholeShares } from "./volume.ts";

interface Correction extends Split {
  symbol: string;
  /**
   * The day's open over the close of the last day with trades before it, as Yahoo has them. Once Yahoo puts its prices right the
   * jump is another one, and the row no longer applies. Later splits don't change it.
   * Null where the prices are right already and only the split isn't listed: older earnings per share
   * and share counts need it too.
   */
  jump: number | null;
  /** Its split is still to come: the days before are put back on the shares they traded on, and earnings and share counts stay. */
  isAhead?: true;
  source: string;
}

/** Changes of the share count that Yahoo left out of the days before them, or doesn't list as a split. */
export const CORRECTIONS: readonly Correction[] = [
  // It was Rallybio, and also paid out $13.90 a share that day, which stays in the prices as a drop.
  { symbol: "AVZO", date: "2026-11-23", ratio: 1 / 2, jump: 0.3135, source: "https://www.sec.gov/Archives/edgar/data/0001739410/000119312526478423/d128039d8k.htm" },
  { symbol: "BCTX", date: "2025-01-29", ratio: 1 / 15, jump: 14.97, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2025-34" },
  { symbol: "CCG", date: "2026-07-20", ratio: 1 / 35, jump: 33, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2026-508" },
  // The jump is only half of 80, as Yahoo has no prices for the 17th, when it halved to about $0.01. By its hours that day
  // is put in, but without a volume, so the jump is still from the 16th. Should Yahoo add it, it becomes about 77 and has to be changed here.
  { symbol: "COOT", date: "2026-12-18", ratio: 1 / 80, jump: 38.3, source: "https://www.sec.gov/Archives/edgar/data/1959994/000121390026130009/ea0315223-6k_australian.htm" },
  { symbol: "DKI", date: "2026-05-11", ratio: 1 / 16, jump: 15.54, source: "https://www.manilatimes.net/2026/05/07/tmt-newswire/globenewswire/darkiris-inc-announces-16-for-1-share-consolidation/2338369" },
  { symbol: "DUKR", date: "2026-03-06", ratio: 1 / 25, jump: 25.53, source: "https://www.sec.gov/Archives/edgar/data/1638911/000121390026024093/ea0279505-8k_duke.htm" },
  { symbol: "GITS", date: "2025-01-27", ratio: 1 / 20, jump: 20.93, source: "https://www.sec.gov/Archives/edgar/data/1911545/000121390025005691/ea0228448-8k_global.htm" },
  { symbol: "GMM", date: "2024-11-26", ratio: 1 / 15, jump: 14.45, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2024-577" },
  { symbol: "GNS", date: "2026-11-20", ratio: 1 / 10, jump: 8, source: "https://www.investing.com/news/company-news/genius-group-executes-1for10-reverse-stock-split-93CH-5041893" },
  // One day with the spin-off of Honeywell Aerospace: Yahoo lists both together, as 1907:2000.
  { symbol: "HON", date: "2026-06-29", ratio: 1 / 2, jump: null, source: "https://investor.honeywell.com/reverse-stock-split" },
  { symbol: "JXG", date: "2025-01-08", ratio: 1 / 4, jump: 4.059, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2025-9" },
  { symbol: "LICN", date: "2025-03-03", ratio: 1 / 200, jump: 193.9, source: "https://www.sec.gov/Archives/edgar/data/1876766/000118518525001237/licnex99-2.htm" },
  // It was U-BX Technology.
  { symbol: "MF", date: "2024-11-27", ratio: 1 / 16, jump: 15.51, source: "https://www.sec.gov/Archives/edgar/data/1888525/000121390024103499/ea0222556-6k_ubxtech.htm" },
  { symbol: "MI", date: "2026-05-18", ratio: 1 / 80, jump: 75.26, source: "https://www.sec.gov/Archives/edgar/data/1958713/000121390026105247/ea030024301ex99-1.htm" },
  { symbol: "MTEK", date: "2026-12-21", ratio: 1 / 15, jump: 12.91, source: "https://stockhouse.com/news/press-releases/2026/12/16/maris-tech-announces-1-for-15-reverse-split-of-ordinary-shares-and-tradable" },
  // It was Pulmatrix.
  { symbol: "MTXL", date: "2026-12-28", ratio: 1 / 8, jump: 7.257, source: "https://www.prnewswire.com/news-releases/pulmatrix-inc-announces-reverse-stock-split-in-connection-with-the-proposed-merger-with-eos-senolytix-302974167.html" },
  // It was Jeffs' Brands.
  { symbol: "NEXR", date: "2024-11-20", ratio: 1 / 13, jump: 11.6, source: "https://www.sec.gov/Archives/edgar/data/0001885408/000121390026038003/ea0281989-20f_nexera.htm" },
  // Ten receipts became three.
  { symbol: "POM", date: "2026-10-21", ratio: 3 / 10, jump: 1.4286, source: "https://www.sec.gov/Archives/edgar/data/0001877971/000121390026110501/ea0308609-6k_pomdoctor.htm" },
  // It was Mainz Biomed.
  { symbol: "QUCY", date: "2024-12-03", ratio: 1 / 40, jump: 39.2, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2024-587" },
  { symbol: "RUBI", date: "2026-12-18", ratio: 1 / 84.9, jump: 67.86, source: "https://www.sec.gov/Archives/edgar/data/0001943421/000117184326008120/exh_991.htm" },
  // Two of its many: Yahoo has them in its prices alone.
  { symbol: "SMX", date: "2025-11-18", ratio: 1 / 8, jump: null, source: "https://www.sec.gov/Archives/edgar/data/1940674/000149315225023264/form6-k.htm" },
  { symbol: "SMX", date: "2026-05-11", ratio: 1 / 20, jump: null, source: "https://www.sec.gov/Archives/edgar/data/1940674/000149315226022198/ex99-1.htm" },
  // A stock dividend of 8%.
  { symbol: "VABK", date: "2026-11-20", ratio: 1.08, jump: 0.9161, source: "https://www.sec.gov/Archives/edgar/data/0001572334/000119312526454539/vabk-ex99_1.htm" },
  { symbol: "ZBAO", date: "2026-12-22", ratio: 1 / 30, jump: 2.98 / 0.106, source: "https://www.sec.gov/Archives/edgar/data/1966750/000121390026130763/ea0315968-6k_zhibao.htm" },
  { symbol: "ZKIN", date: "2025-01-31", ratio: 1 / 7, jump: 7.352, source: "https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2025-42" },
  { symbol: "ZYN", date: "2026-12-18", ratio: 1 / 12, jump: 12.41, source: "https://www.sec.gov/Archives/edgar/data/2016337/000121390026129929/ea0315703-6k_ptlltd.htm" },
];

/** What Yahoo lists as a reverse split and wasn't one: the number of shares stayed. */
export const NOT_SPLITS: readonly { symbol: string; date: string; source: string }[] = [
  // The day of a rights plan against a takeover, as 374:1000. 16.2 million shares were filed before it, and 15.9 after.
  { symbol: "RGR", date: "2025-10-24", source: "https://ruger.com/news/2025-10-14.html" },
];

/** How far the jump may be from the one in the table: Yahoo rounds low prices. */
const SAME = 0.02;
/** A first price without trades is false when the first trade is this far from it, up or down. */
const FAR = Math.log(1.25);

const round = (x: number) => Math.round(x * 10_000) / 10_000;

/** `bar` as it would be on the share count after a split of `ratio`. */
function onCountAfter(bar: Bar, ratio: number): Bar {
  const price = (x: number) => round(x / ratio);
  return { ...bar, open: price(bar.open), high: price(bar.high), low: price(bar.low), close: price(bar.close), volume: wholeShares(bar.volume * ratio) };
}

/** New listings can start with a day without trades, at a price that nobody paid. */
function withoutFalseStart(bars: Bar[]): Bar[] {
  const [first, second] = bars;
  if (!first || !second || first.volume > 0 || second.volume === 0) return bars;
  return Math.abs(Math.log(second.open / first.close)) > FAR ? bars.slice(1) : bars;
}

/**
 * Whether the jump into day `at` is the one in the table. It goes by the last day with trades: a day that Yahoo listed
 * without a price can stand between, put together from its hours and without a volume (lost-day.ts), and it may be on the
 * old shares still when Yahoo has put the others right.
 */
function isJump(bars: readonly Bar[], at: number, jump: number): boolean {
  const before = bars.slice(0, at).findLast((b) => b.volume > 0) ?? bars[at - 1]!;
  return Math.abs(bars[at]!.open / before.close / jump - 1) <= SAME;
}

/** Yahoo's prices with the table applied. Doing it again changes nothing. */
export function corrected(all: History, table: readonly Omit<Correction, "source">[] = CORRECTIONS): History {
  let { bars, splits } = all;
  for (const { symbol, date, ratio, jump, isAhead } of table) {
    if (symbol !== all.symbol) continue;
    const at = bars.findIndex((b) => b.time === date);
    if (at < 1) continue;
    if (jump !== null) {
      if (!isJump(bars, at, jump)) continue;
      bars = bars.map((b, i) => i < at ? onCountAfter(b, ratio) : b);
    }
    if (!isAhead && !splits.some((s) => s.date === date)) {
      splits = [...splits, { date, ratio }].sort((a, b) => a.date.localeCompare(b.date));
    }
  }
  return { ...all, bars: withoutFalseStart(bars), splits };
}
