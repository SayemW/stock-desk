// Which of Yahoo's answers list a split, and on which shares their last two closes are: node --no-warnings split-checks/listed.mts SYMBOL...
const get = async (u: string) => (await (await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${u}`, { headers: { "user-agent": "Mozilla/5.0" } })).json()).chart.result?.[0];
const five = Date.UTC(new Date().getUTCFullYear() - 5, new Date().getUTCMonth(), new Date().getUTCDate()) / 1000;
const asks = { "5d": "range=5d&interval=1d", "5y": "range=5y&interval=1d", "from 5y": `period1=${five}&period2=9999999999&interval=1d`, "all days": "period1=-2208988800&period2=9999999999&interval=1d", "max 3mo": "range=max&interval=3mo" };
console.log("==", new Date().toISOString());
for (const s of process.argv.slice(2)) {
  const said = await Promise.all(Object.entries(asks).map(async ([name, q]) => {
    const r = await get(`${s}?${q}&events=${encodeURIComponent("div|split")}`).catch(() => null);
    if (!r) return `${name}: no answer`;
    const splits = Object.values(r.events?.splits ?? {}) as { date: number; splitRatio: string }[], last = splits.sort((a, b) => a.date - b.date).at(-1), closes = r.indicators.quote[0].close?.filter((x: number | null) => x != null) ?? [];
    return `${name}: ${last ? `${new Date(last.date * 1000).toISOString().slice(0, 10)} ${last.splitRatio}` : "none"} (${closes.slice(-2).map((x: number) => x.toFixed(3)).join(" ")})`;
  }));
  console.log(s.padEnd(5), said.join(" | "));
}
