// Starts the app with an empty folder, as on a new computer, and says when what was there. Times and counts only, no price.
// About 8,000 requests to Yahoo in an hour, so not from an address that somebody needs. The first refusal ends it.
//   DATA_DIR=an-empty-folder SEC=0 node scripts/first-start.ts
import { readdirSync } from "node:fs";

const { DATA_DIR } = await import("../src/server/config.ts");
if (readdirSync(DATA_DIR).length) throw new Error("DATA_DIR isn't empty, so that would be no first start.");

const MINUTE = 60_000, begun = Date.now();
/** It's given up after so long. */
const MOST = Number(process.env.MOST_MINUTES ?? 180) * MINUTE;
const say = (text: string) => { process.stdout.write(`${((Date.now() - begun) / MINUTE).toFixed(1).padStart(6)} min  ${text}\n`); };

/** Its own lines can hold anything, so of these only what stands here is let through. */
const PLAIN = /^(Closes of|Prices:|Prices for|Prices up to|Days that Yahoo)[\w ,;:.'()-]*$/;
console.log = (...parts: unknown[]) => { const line = parts.join(" "); if (PLAIN.test(line)) say(line); };
let troubles = 0;
console.error = () => { troubles++; };

/** What each request was for. */
function kindOf({ hostname, pathname, searchParams: by }: URL): string {
  if (!hostname.endsWith(".yahoo.com")) return hostname.endsWith("nasdaqtrader.com") ? "list of stocks" : "published data";
  if (pathname.endsWith("/spark")) return by.get("range") === "2y" ? "closes of 20" : "latest day of 20";
  if (pathname.includes("/timeseries/")) return "share count";
  if (by.has("comparisons")) return by.has("period1") ? "closes of 5 on one day" : "hours of 5";
  if (by.get("interval") === "60m") return "hours";
  return by.has("period1") ? "one day's close" : "days";
}
const asked = new Map<string, number>(), other = new Map<number, number>();
const counts = () => [...asked].map(([kind, n]) => `${n} ${kind}`).join(", ");
const REFUSED = [401, 403, 429, 999];

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input), kind = kindOf(url);
  asked.set(kind, (asked.get(kind) ?? 0) + 1);
  const answer = await real(input, init);
  if (!answer.ok) other.set(answer.status, (other.get(answer.status) ?? 0) + 1);
  if (url.hostname.endsWith(".yahoo.com") && REFUSED.includes(answer.status)) end(`Yahoo refused with ${answer.status}`, 1);
  return answer;
};

function end(why: string, code: number): never {
  say(`${why}. Requests: ${counts()}. Answers that weren't good: ${[...other].map(([status, n]) => `${n} times ${status}`).join(", ") || "none"}. Error lines: ${troubles}.`);
  process.exit(code);
}

// Node would print the error's own text.
for (const what of ["uncaughtException", "unhandledRejection"]) process.on(what, () => end("It ended with an error that nothing caught", 1));

const { status, ranks } = await import("../src/server/refresh.ts"), { stocksOf } = await import("../src/server/measures.ts");
const { db } = await import("../src/server/db.ts");
await import("../src/server/main.ts");

const COLUMNS = ["price", "change", "changeOver:12:m", "vsAverage:200:d", "avgVolume", "offHigh", "aboveLow", "marketValue", "strength12", "combined"];
let shown = "";
/** For how many stocks the table has a number, column by column. */
function sayColumns() {
  const stocks = stocksOf(ranks()), all = stocks.symbols.map((_, i) => i);
  const line = `Table: ${all.length} stocks; ${COLUMNS.map((id) => `${id} ${all.filter((i) => typeof stocks.value(i, id) === "number").length}`).join(", ")}`;
  if (line !== shown) say(shown = line);
}

let looks = 0, wasRunning = false, step = -1;
/** One look; true once all prices are there and ranked. */
async function look(): Promise<boolean> {
  const now = await status();
  if (now.arriving?.what === "refused" || now.arriving?.what === "offline") end(`It stopped: ${now.arriving.what}`, 1);
  const { done = 0, what } = now.arriving ?? {}, next = Math.floor(done / 500);
  if (what && next !== step) {
    step = next;
    say(`${what} ${done} of ${now.arriving!.of}, ${now.arriving!.minutes ?? "?"} min left by its own word; requests: ${counts()}`);
  }
  if (looks++ % 6 === 0) sayColumns();
  wasRunning ||= now.running;
  return wasRunning && !now.running && !now.ranking;
}

while (!(await look())) {
  if (Date.now() - begun > MOST) end("Not over yet, and given up", 1);
  await new Promise((r) => setTimeout(r, 5000));
}
sayColumns();
const lacking = Number(db.prepare("SELECT count(*) AS n FROM without_hours").get()!.n);
end(`All prices are there; ${lacking} lost days that a stock's hours don't have; ratings ${(await status()).ratingsFrom ? "the published ones" : "its own"}`, 0);
