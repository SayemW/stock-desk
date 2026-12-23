import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { canLookUp, findIpos, ipoDays, kindOf, pricedNear, storedIpos } = await import("../src/server/ipo.ts");

const filing = (form: string, filed: string) => ({ form, filed, url: `${form} ${filed}` });

const near = (filings: Parameters<typeof pricedNear>[0], day: string) => pricedNear(filings, day).map((f) => `${f.form} ${f.filed}`);

test("an IPO's prospectus is a priced one near the first trade, after a registration", () => {
  assert.deepEqual(near([filing("424B4", "2025-07-31"), filing("S-1/A", "2025-07-28"), filing("S-1", "2025-07-01")], "2025-07-31"), ["424B4 2025-07-31"]);
  assert.deepEqual(near([filing("424B4", "2025-06-09"), filing("F-1", "2025-05-01"), filing("10-12B", "2024-11-25")], "2025-02-13"), [], "a spin-off that sold shares later");
  assert.deepEqual(near([filing("424B5", "2025-07-31"), filing("S-3", "2025-07-01")], "2025-07-31"), [], "no registration of an IPO");
  const several = [filing("424B4", "2025-08-04"), filing("424B5", "2025-07-30"), filing("424B3", "2025-07-31"), filing("424B2", "2025-07-31"), filing("S-1", "2025-07-01")];
  assert.deepEqual(near(several, "2025-07-31"), ["424B3 2025-07-31", "424B5 2025-07-30", "424B4 2025-08-04"]);
});

test("the prospectus says whether it's an IPO, a direct listing, a blank cheque company or a move from another market", () => {
  const cases: [string, string][] = [
    ["<title>our direct listing</title><ix:header>our direct listing</ix:header><p>This is an initial&nbsp;public <b>offering</b> of shares</p>", "IPO"],
    ["Prior to this offering, there has been no public&#160;market for our shares", "IPO"],
    ["There has never been any established public trading market and this is our first listed public offering", "IPO"],
    [`Table of contents ${"x ".repeat(8000)} Prior to this offering, there has been no public market`, "IPO"],
    ["We are a blank check company. This is an initial public offering", "blank cheque"],
    ["Unlike an initial public offering, the resale by the Registered Stockholders is not being underwritten by any investment bank", "direct listing"],
    ["This is an initial public offering. Individual Registered Shareholders hold the other half", "IPO"],
    ["Our common stock is quoted on the OTCQB. Prior to this offering there was no public market for the warrants", "other market"],
    ["On July 15, the last reported sales price of our common shares on the TSX was C$35.42", "other market"],
    ["Prior to this offering, there has not been any public market for our shares", "IPO"],
    ["Prior to this offering, there has been a public market for our shares on another exchange", "not said"],
    ["No sales shall occur until the shares sold in our initial public offering begin trading", "not said"],
  ];
  for (const [html, kind] of cases) assert.equal(kindOf(html), kind, html.slice(0, 80));
});

test("nothing is looked up while SEC's list of companies can't be had", async () => {
  assert.deepEqual(await Promise.all([
    canLookUp(async () => ({ AAA: 1 }), "somebody"), canLookUp(async () => null, "somebody"), canLookUp(() => Promise.reject(new Error("offline")), "somebody"),
    // On one's own computer without an address the list isn't used at all.
    canLookUp(async () => null, ""),
  ]), [true, false, false, true]);
});

test("what is known isn't asked again, unless it's new or another company's", async () => {
  const asked: string[] = [];
  let broken = false;
  const look = async ({ symbol, firstTrade }: { symbol: string; firstTrade: string }) => {
    asked.push(symbol);
    if (broken) throw new Error("offline");
    return symbol === "SPUN" ? { day: null, kind: "no priced prospectus" as const } : { day: firstTrade, kind: "IPO" as const };
  };
  const listed = [{ symbol: "AAA", firstTrade: "2026-12-10" }, { symbol: "SPUN", firstTrade: "2026-12-10" }];
  const run = async (list: typeof listed, today: string) => {
    asked.length = 0;
    return [await findIpos(list, today, look), [...asked]];
  };
  assert.deepEqual(await run(listed, "2026-12-11"), [{ failed: 0, left: 0 }, ["AAA", "SPUN"]]);
  assert.deepEqual(ipoDays(["AAA", "SPUN", "OTHER"]), { AAA: "2026-12-10" });
  assert.deepEqual(await run(listed, "2026-12-12"), [{ failed: 0, left: 0 }, ["SPUN"]], "its prospectus may still come");
  assert.deepEqual(await run(listed, "2027-01-12"), [{ failed: 0, left: 0 }, []]);
  broken = true;
  assert.deepEqual(await run([{ symbol: "AAA", firstTrade: "2027-01-05" }], "2027-01-12"), [{ failed: 1, left: 0 }, ["AAA"]]);
  assert.deepEqual(storedIpos().map((r) => [r.symbol, r.day]), [["SPUN", null]], "another company's day goes, whether or not the look succeeds");
  assert.deepEqual(await run([{ symbol: "SPUN", firstTrade: "2026-12-10" }], "2026-12-12"), [{ failed: 1, left: 0 }, ["SPUN"]]);
  assert.equal(storedIpos().length, 1, "a failure keeps what is known of the same one");
  const many = Array.from({ length: 30 }, (_, i) => ({ symbol: `X${i}`, firstTrade: "2027-01-05" }));
  assert.deepEqual((await run(many, "2027-01-12"))[0], { failed: 10, left: 20 });
});
