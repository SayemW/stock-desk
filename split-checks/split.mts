// What the app's own code makes of a stock on the day of its split, from Yahoo's answers of now: the table's row, the chart's last two
// days and the first 5-minute bar. A few stocks at a time, never a loop over many.
// node --no-warnings split-checks/split.mts RWT:5 AAPL       (RWT: one new share for five; AAPL without a split, to compare)
import { dayOf } from "../src/shared/intraday.ts";
import { withToday } from "../src/shared/live.ts";
import { makeLive } from "../src/shared/live-prices.ts";
import { patient } from "../src/shared/patient.ts";
import { makeIntraday } from "../src/server/intraday.ts";
import { history } from "../src/server/yahoo.ts";

const client = patient((url: string) => fetch(url, { headers: { "user-agent": "Mozilla/5.0" } }), Date.now);
const live = makeLive(client), intraday = makeIntraday(client);
const asked = process.argv.slice(2).map((a) => { const [symbol, by] = a.split(":"); return { symbol: symbol!, by: Number(by ?? 1) }; });
const n = (x?: number | null) => (x == null ? "-" : String(+x.toFixed(4)));
/** The change from one price to the next, and whether it's nearer to the split's than to none. */
function change(now: number | undefined, before: number | undefined, by: number): string {
  if (!now || !before) return "-";
  const has = by !== 1 && Math.abs(Math.log(now / before)) > Math.abs(Math.log(by)) / 2;
  return `${((now / before - 1) * 100).toFixed(2)}%${has ? "  <-- THE SPLIT MAY BE IN IT" : ""}`;
}

console.log("==", new Date().toISOString());
const rows = (await live({ symbols: asked.map((a) => a.symbol), open: null })).quotes;
for (const { symbol, by } of asked) {
  try {
    const [stored, day, short] = await Promise.all([history(symbol), live({ symbols: [symbol], open: symbol }), intraday(symbol, 5)]);
    const shown = day.today ? withToday(stored, day.today) : stored, [before, last] = (shown?.bars ?? stored.bars).slice(-2), row = rows[symbol];
    const bars = short.bars, i = bars.findLastIndex((b) => dayOf(b) !== dayOf(bars.at(-1)!)), split = stored.splits.at(-1);
    console.log(`${symbol}\n  row       ${n(row?.price)}  ${row?.price && row.change != null ? change(row.price, row.price / (1 + row.change / 100), by) : "-"}`);
    console.log(last ? `  chart     ${before!.time} ${n(before!.close)} > ${last.time} ${n(last.close)}  ${change(last.close, before!.close, by)}` : `  chart     Yahoo gives one day alone: ${n(before?.close)}`);
    console.log(`  5 minutes ${n(bars[i]?.close)} > ${n(bars[i + 1]?.open)}  ${change(bars[i + 1]?.open, bars[i]?.close, by)}`);
    console.log(`  Yahoo     close before ${n(day.today?.previousClose)}, latest split listed ${split ? `${split.date} (${n(1 / split.ratio)} old for one new)` : "none"}`);
  } catch (error) { console.log(symbol, "?", (error as Error).message); }
}
process.exit(0);
