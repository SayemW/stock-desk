import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { findIpos, ipoDays, kindOf, pricedNear, storedIpos } = await import("../src/server/ipo.ts");

const filing = (form: string, filed: string) => ({ form, filed, url: `${form} ${filed}` });

test("an IPO's prospectus is a priced one near the first trade, after a registration", () => {
  const ipo = [filing("424B4", "2025-07-31"), filing("S-1/A", "2025-07-28"), filing("S-1", "2025-07-01")];
  assert.equal(pricedNear(ipo, "2025-07-31")?.filed, "2025-07-31");
  assert.equal(pricedNear([filing("424B4", "2025-06-09"), filing("F-1", "2025-05-01"), filing("10-12B", "2024-11-25")], "2025-02-13"), null, "a spin-off that sold shares later");
  assert.equal(pricedNear([filing("424B4", "2025-07-31"), filing("S-3", "2025-07-01")], "2025-07-31"), null, "no registration of an IPO");
  assert.equal(pricedNear([filing("424B3", "2025-07-31"), filing("S-1", "2025-07-01")], "2025-07-31"), null, "no price in it");
  const two = [filing("424B4", "2025-08-04"), filing("424B1", "2025-07-30"), filing("S-1", "2025-07-01")];
  assert.equal(pricedNear(two, "2025-07-31")?.form, "424B1");
});

test("the prospectus says whether it's an IPO, a direct listing or a blank cheque company", () => {
  assert.equal(kindOf("<title>direct listing</title><p>This is an initial&nbsp;public <b>offering</b> of shares</p>"), "IPO");
  assert.equal(kindOf("<p>Prior to this offering, there has been no public&#160;market</p>"), "IPO");
  assert.equal(kindOf("<p>We are a blank check company. This is an initial public offering</p>"), "blank cheque");
  assert.equal(kindOf("<p>This listing is not an underwritten initial public offering</p>"), "direct listing");
  assert.equal(kindOf("<p>The Registered Stockholders may sell</p>"), "direct listing");
  assert.equal(kindOf("<p>2,000,000 shares of common stock</p>"), "not said");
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
  assert.deepEqual(await run(listed, "2026-12-12"), [{ failed: 0, left: 0 }, ["SPUN"]], "its prospectus may still come");
  assert.deepEqual(await run(listed, "2027-01-12"), [{ failed: 0, left: 0 }, []]);
  broken = true;
  assert.deepEqual(await run([{ symbol: "AAA", firstTrade: "2027-01-05" }], "2027-01-12"), [{ failed: 1, left: 0 }, ["AAA"]]);
  assert.deepEqual(storedIpos().map((r) => [r.symbol, r.day]), [["AAA", "2026-12-10"], ["SPUN", null]], "a failure keeps what was there");
  assert.deepEqual(ipoDays(["AAA", "SPUN", "OTHER"]), { AAA: "2026-12-10" });
  const many = Array.from({ length: 30 }, (_, i) => ({ symbol: `X${i}`, firstTrade: "2027-01-05" }));
  assert.deepEqual((await run(many, "2027-01-12"))[0], { failed: 10, left: 20 });
});
