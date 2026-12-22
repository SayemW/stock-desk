// Times the app as a person would feel it, in a real browser on the stored data. See docs/speed.md.
//   DATA_DIR=copy-of-the-data npm run speed
import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { gzipSync } from "node:zlib";
import { openBrowser, type Page } from "./browser.ts";
import { FIRST_VISIT, TIMES } from "./goals.ts";

const PORT = Number(process.env.PORT ?? 4690);
const BROWSER = process.env.BROWSER ?? "chromium";
const SITE = `http://127.0.0.1:${PORT}`;
const STOCKS = ["AAPL", "MSFT", "CAT", "KO", "JPM", "TSLA"];
const ALL = { id: "speed-all", folder: "Speed", name: "All", rules: [{ measure: "price", min: 0 }] };
const SEVEN = {
  id: "speed-seven", folder: "Speed", name: "Seven", rules: [
    { measure: "price", min: 10 }, { measure: "avgVolume", min: 100_000 }, { measure: "strength12", min: 60 }, { measure: "earnings", min: 60 },
    { measure: "vsAverage", n: 50, unit: "d", min: 0 }, { measure: "vsAverage", n: 200, unit: "d", min: 0 }, { measure: "offHigh", min: -25 },
  ],
};

/** In the page: waits for an element, for 20 seconds at most. */
const present = (selector: string) => `
  for (const end = performance.now() + 20000; !document.querySelector("${selector}"); await new Promise((r) => setTimeout(r, 5))) {
    if (performance.now() > end) throw new Error("Waited 20 s for ${selector}");
  }`;

/** In the page: waits for something to be true and then painted, and says how long since `from`. */
const HELPERS = `
  window.text = (q) => document.querySelector(q)?.textContent ?? "";
  window.until = async (test, from = performance.now()) => {
    const end = performance.now() + 20000;
    while (!test()) {
      if (performance.now() > end) throw new Error("Waited 20 s for " + test);
      await new Promise(requestAnimationFrame);
    }
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    return performance.now() - from;
  };
  window.rated = () => /(Combined|Composite)\\s*\\d/.test(text("#ratings"));
  window.years = () => /20\\d\\d/.test(text("#years"));
  window.named = (s) => text("#title").startsWith(s + " ") && !text("#title").includes("…");
`;

interface Time {
  ms: number;
  /** Processor time, where it was taken. */
  work?: number;
}
const results = new Map<string, Time[]>();
const note = (name: string, ms: number, work?: number) => void results.set(name, [...(results.get(name) ?? []), { ms, work }]);

/** Notes how long something in the page took, and the work it was for the page. */
async function timed(page: Page, name: string, body: string) {
  const before = await page.worked();
  const ms = await page.run<number>(body);
  note(name, ms, (await page.worked()) - before);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(): Promise<void> {
  for (let i = 0; i < 1200; i++) {
    if (server.exitCode !== null) throw new Error("The server stopped");
    const answer = await fetch(`${SITE}/api/screen`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"rules":[]}' })
      .then((r) => r.json() as Promise<{ asOf?: string | null }>, () => null);
    if (answer?.asOf) return;
    await sleep(100);
  }
  throw new Error("The server has no measures after 2 minutes. Is DATA_DIR a copy of the full data?");
}

/** Has the server fetch what it needs from outside beforehand, so that no other site is timed. */
async function warm() {
  for (const symbol of STOCKS) {
    await Promise.all(["history", "financials", "values", "row"].map((what) => fetch(`${SITE}/api/${what}/${symbol}`).then((r) => r.text())));
  }
}

async function firstPage(page: Page) {
  for (let i = 0; i < 3; i++) {
    await page.open("about:blank");
    await page.open(`${SITE}/#AAPL`);
    await page.run(present("#legend") + HELPERS);
    note("First page: prices drawn", await page.run(`return until(() => text("#legend"), 0)`));
    note("First page: name, ratings and years too", await page.run(`return until(() => named("AAPL") && rated() && years(), 0)`), await page.worked());
  }
}

/** A home line and a modest laptop. */
const SLOW = { megabits: 10, delay: 40, processor: 4 };
let fetched = { requests: 0, bytes: 0 };

/** The first visit ever, with nothing in the browser's cache, over a slow line and with a slow processor. */
async function slowVisit(page: Page) {
  await page.slow(SLOW);
  for (let i = 0; i < 3; i++) {
    await page.open("about:blank");
    await page.forget();
    await page.open(`${SITE}/#AAPL`);
    await page.run(present("#legend") + HELPERS);
    note("First visit, slow line and processor: prices drawn", await page.run(`return until(() => text("#legend"), 0)`));
    note("First visit, slow line and processor: everything", await page.run(`return until(() => named("AAPL") && rated() && years(), 0)`));
    fetched = page.fetched();
  }
}

async function switching(page: Page) {
  const go = async (symbol: string, kind: string) => {
    const before = await page.worked();
    const [drawn, all] = await page.run<[number, number]>(`
      const from = performance.now(), before = text("#legend");
      location.hash = "${symbol}";
      const drawn = await until(() => text("#legend") !== before, from);
      return [drawn, await until(() => named("${symbol}") && rated() && years(), from)];`);
    note(`Switch to a stock ${kind}: prices drawn`, drawn);
    // Whatever it still does afterwards counts as work too.
    await sleep(300);
    note(`Switch to a stock ${kind}: everything`, all, (await page.worked()) - before);
  };
  for (const symbol of STOCKS.slice(1)) await go(symbol, "not seen yet");
  for (const symbol of STOCKS) await go(symbol, "seen before");
}

async function tables(page: Page) {
  await page.run(`localStorage.setItem("stock-desk:screens", ${JSON.stringify(JSON.stringify([ALL, SEVEN]))})`);
  await page.open("about:blank");
  await page.open(`${SITE}/#AAPL`);
  await page.run(`${present("#reports option[value=speed-all]")} ${HELPERS}
    window.show = async (id) => {
      const from = performance.now(), picker = document.querySelector("#reports");
      picker.value = id;
      picker.dispatchEvent(new Event("change"));
      return until(() => document.querySelector("#report-title").title.includes(" found ") && document.querySelector("#tablewrap tbody tr"), from);
    };
    await until(() => named("AAPL") && rated() && years());`);
  for (let i = 0; i < 3; i++) {
    await timed(page, "Run a screen of seven rules", `return show("speed-seven")`);
    await timed(page, "Open every stock in the table", `return show("speed-all")`);
    await page.run(`await until(() => text("#row-count").includes("updated"))`);
    await timed(page, "Sort every stock", `
      const from = performance.now();
      [...document.querySelectorAll("#tablewrap th")].find((th) => th.textContent.startsWith("Price")).click();
      return until(() => /[↑↓]/.test(text("#tablewrap thead")), from);`);
    await timed(page, "Scroll it by a screenful, slowest of 20 (work: all 20)", `
      const box = document.querySelector("#tablewrap");
      let slowest = 0;
      for (let n = 0; n < 20; n++) {
        const from = performance.now();
        box.scrollTop += box.clientHeight;
        slowest = Math.max(slowest, await until(() => true, from));
      }
      return slowest;`);
  }
  const rows = await page.run<string>(`return document.querySelector("#report-title").title`);
  console.log(rows);
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;
const processInfo = (pid: number, what: "rss" | "cputimes") =>
  Number(execFileSync("ps", ["-o", `${what}=`, "-p", String(pid)], { encoding: "utf8" }));

function print(memory: number) {
  const script = readFileSync("dist/main.js");
  const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
  console.log("| | Median | Goal online | Slowest | Work, median | Times |\n|---|---|---|---|---|---|");
  const cell = (list: number[], pick: (list: number[]) => number) => (list.length ? `${Math.round(pick(list))} ms` : "");
  for (const [name, list] of results) {
    const ms = list.map((t) => t.ms), work = list.flatMap((t) => t.work ?? []);
    const goal = TIMES[name];
    console.log(`| ${name} | ${cell(ms, median)} | ${goal ? `${goal} ms${median(ms) > goal ? ", missed" : ""}` : ""} | ${cell(ms, (all) => Math.max(...all))} | ${cell(work, median)} | ${list.length} |`);
  }
  console.log(`| Server memory once ready | ${memory} MB | | | | |\n| Script | ${kilobytes(script.length)}, ${kilobytes(gzipSync(script).length)} zipped | | | | |`);
  console.log(`| Fetched on the first visit, until everything shows | ${kilobytes(fetched.bytes)} in ${fetched.requests} requests | ${kilobytes(FIRST_VISIT)} | | | |`);
}

const load = () => `load ${loadavg()[0]!.toFixed(1)} on ${cpus().length} cores`;

// Another copy of the app on this port would answer in place of ours, and be timed.
if (await fetch(SITE).then(() => true, () => false)) throw new Error(`Port ${PORT} is taken: set PORT to another`);
execFileSync(process.execPath, ["scripts/build.ts"], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Before: ${load()}`);
const started = performance.now();
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server/main.ts"],
  { env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", BULK: "0" }, stdio: ["ignore", "ignore", "inherit"] });
// Stopped from outside, it mustn't leave its server running.
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { server.kill(); process.exit(1); });
let page: Page | undefined;
try {
  await ready();
  note("Server ready, with every rating", performance.now() - started, 1000 * processInfo(server.pid!, "cputimes"));
  const memory = Math.round(processInfo(server.pid!, "rss") / 1024);
  await warm();
  page = await openBrowser(BROWSER, 1440, 900);
  await firstPage(page);
  await switching(page);
  await tables(page);
  await slowVisit(page);
  print(memory);
  console.log(`After: ${load()}`);
  if (page.errors.length) console.log(`Errors in the page:\n${page.errors.join("\n")}`);
} finally {
  // First, as nothing that goes wrong with the browser may leave it running.
  server.kill();
  await page?.close();
}
