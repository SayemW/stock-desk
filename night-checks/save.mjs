// Keeps Yahoo's answers for some stocks as they are now, in each form the app asks for, to try a rule on them later. For the days around a split.
//   node night-checks/save.mjs FOLDER RWT,WHLR
// The folder must be outside the repository: they're prices.
import { mkdirSync, writeFileSync } from "node:fs";
const [, , folder, symbols] = process.argv, now = Math.floor(Date.now() / 1000), at = new Date().toISOString().slice(0, 16).replaceAll(":", "");
const FORMS = { "5y": "range=5y", "1mo": "range=1mo", "1d": "range=1d", dates: `period1=${now - 740 * 86_400}&period2=9999999999` };
mkdirSync(folder, { recursive: true });
await Promise.all(symbols.split(",").map(async (symbol) => {
  for (const [name, range] of Object.entries(FORMS)) {
    const answer = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?${range}&interval=1d&events=div%7Csplit`, { headers: { "User-Agent": "Mozilla/5.0" } });
    const text = await answer.text(), result = JSON.parse(text).chart.result?.[0];
    writeFileSync(`${folder}/${symbol}-${name}-${at}.json`, text);
    const listed = Object.values(result?.events?.splits ?? {}).map((s) => `${new Date(s.date * 1000).toISOString().slice(0, 10)} ${s.splitRatio}`).at(-1) ?? "none";
    console.log(symbol, name, `${result?.timestamp?.length ?? 0} days, newest split ${listed}`);
  }
}));
