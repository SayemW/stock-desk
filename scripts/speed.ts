// Times the app as a person would feel it, in a real browser on the stored data. See docs/speed.md.
//   DATA_DIR=copy-of-the-data npm run speed
import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { gzipSync } from "node:zlib";
import { openBrowser, type Page } from "./browser.ts";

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
  window.rated = () => /Combined\\s*\\d/.test(text("#ratings"));
  window.years = () => /20\\d\\d/.test(text("#years"));
  window.named = (s) => text("#title").startsWith(s + " ") && !text("#title").includes("…");
`;

const results = new Map<string, number[]>();
const note = (name: string, ms: number) => void results.set(name, [...(results.get(name) ?? []), ms]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(): Promise<void> {
  for (let i = 0; i < 1200; i++) {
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
    await page.run(`while (!document.querySelector("#legend")) await new Promise((r) => setTimeout(r, 5)); ${HELPERS}`);
    note("First page: prices drawn", await page.run(`return until(() => text("#legend"), 0)`));
    note("First page: name, ratings and years too", await page.run(`return until(() => named("AAPL") && rated() && years(), 0)`));
  }
}

async function switching(page: Page) {
  const go = async (symbol: string, kind: string) => {
    const [drawn, all] = await page.run<[number, number]>(`
      const from = performance.now(), before = text("#legend");
      location.hash = "${symbol}";
      const drawn = await until(() => text("#legend") !== before, from);
      return [drawn, await until(() => named("${symbol}") && rated() && years(), from)];`);
    note(`Switch to a stock ${kind}: prices drawn`, drawn);
    note(`Switch to a stock ${kind}: everything`, all);
    await sleep(300);
  };
  for (const symbol of STOCKS.slice(1)) await go(symbol, "not seen yet");
  for (const symbol of STOCKS) await go(symbol, "seen before");
}

async function tables(page: Page) {
  await page.run(`localStorage.setItem("stock-desk:screens", ${JSON.stringify(JSON.stringify([ALL, SEVEN]))})`);
  await page.open("about:blank");
  await page.open(`${SITE}/#AAPL`);
  await page.run(`while (!document.querySelector("#reports option[value=speed-all]")) await new Promise((r) => setTimeout(r, 5)); ${HELPERS}
    window.show = async (id) => {
      const from = performance.now(), picker = document.querySelector("#reports");
      picker.value = id;
      picker.dispatchEvent(new Event("change"));
      return until(() => text("#report-title").includes(" found ") && document.querySelector("#tablewrap tbody tr"), from);
    };
    await until(() => named("AAPL") && rated() && years());`);
  for (let i = 0; i < 3; i++) {
    note("Run a screen of seven rules", await page.run(`return show("speed-seven")`));
    note("Open every stock in the table", await page.run(`return show("speed-all")`));
    await page.run(`await until(() => text("#row-count").includes("updated"))`);
    note("Sort every stock", await page.run(`
      const from = performance.now();
      [...document.querySelectorAll("#tablewrap th")].find((th) => th.textContent.startsWith("Price")).click();
      return until(() => /[↑↓]/.test(text("#tablewrap thead")), from);`));
    note("Scroll it by a screenful, slowest of 20", await page.run(`
      const box = document.querySelector("#tablewrap");
      let slowest = 0;
      for (let n = 0; n < 20; n++) {
        const from = performance.now();
        box.scrollTop += box.clientHeight;
        slowest = Math.max(slowest, await until(() => true, from));
      }
      return slowest;`));
  }
  const rows = await page.run<string>(`return text("#report-title")`);
  console.log(rows);
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;
const megabytes = (pid: number) => Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" })) / 1024);

function print(memory: number) {
  const script = readFileSync("dist/main.js");
  const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
  console.log(`| | Median | Slowest | Times |\n|---|---|---|---|`);
  for (const [name, list] of results) console.log(`| ${name} | ${Math.round(median(list))} ms | ${Math.round(Math.max(...list))} ms | ${list.length} |`);
  console.log(`| Server memory once ready | ${memory} MB | | |\n| Script | ${kilobytes(script.length)}, ${kilobytes(gzipSync(script).length)} zipped | | |`);
}

const load = () => `load ${loadavg()[0]!.toFixed(1)} on ${cpus().length} cores`;

execFileSync(process.execPath, ["scripts/build.ts"], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Before: ${load()}`);
const started = performance.now();
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server/main.ts"],
  { env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", BULK: "0" }, stdio: ["ignore", "ignore", "inherit"] });
let page: Page | undefined;
try {
  await ready();
  note("Server ready, with every rating", performance.now() - started);
  const memory = megabytes(server.pid!);
  await warm();
  page = await openBrowser(BROWSER, 1440, 900);
  await firstPage(page);
  await switching(page);
  await tables(page);
  print(memory);
  console.log(`After: ${load()}`);
  if (page.errors.length) console.log(`Errors in the page:\n${page.errors.join("\n")}`);
} finally {
  await page?.close();
  server.kill();
}
