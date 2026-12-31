// Reports of a quarter from abroad: a 6-K whose figures SEC's collected data lacks is read from its own file.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { db } from "../src/server/db.ts";
import { oldestRead } from "../src/server/filing-facts.ts";
import { companyRecord, filingState } from "../src/server/sec.ts";

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const [q1, q2, q3] = [day(230), day(139), day(48)];

interface Row { form: string; accn: string; about: string; filed: string; hasData?: boolean }
const list = (rows: Row[]) => ({
  form: rows.map((r) => r.form), accessionNumber: rows.map((r) => r.accn), reportDate: rows.map((r) => r.about), filingDate: rows.map((r) => r.filed),
  items: rows.map(() => ""), primaryDocument: rows.map((r) => `${r.accn}.htm`), isInlineXBRL: rows.map((r) => (r.hasData ? 1 : 0)),
});
const interim = (accn: string, about: string, filed: string, hasData = true): Row => ({ form: "6-K", accn, about, filed, hasData });
const YEAR: Row = { form: "20-F", accn: "y", about: day(321), filed: day(260), hasData: true };
const file = (end: string, sales: number) => `<xbrl><context id="c"><entity><identifier scheme="x">0000000007</identifier></entity><period><startDate>${new Date(Date.parse(end) - 90 * 86_400_000).toISOString().slice(0, 10)}</startDate><endDate>${end}</endDate></period></context>
  <unit id="u"><measure>iso4217:USD</measure></unit><ifrs-full:Revenue contextRef="c" unitRef="u">${sales}</ifrs-full:Revenue></xbrl>`;

/** SEC with these lists, the first quarter in its collected data, and these reports' own files. Gives what is asked of it. */
function sec(t: { mock: { method: typeof import("node:test").mock.method } }, rows: Row[], files: Record<string, string>, older: { name: string; filingTo: string; rows: Row[] }[] = []): string[] {
  const asked: string[] = [], answer = (body: object) => new Response(JSON.stringify(body));
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(url.split("/").at(-1)!);
    const part = older.find((o) => url.endsWith(`/submissions/${o.name}`));
    if (part) return answer(list(part.rows));
    if (url.includes("/submissions/")) return answer({ tickers: ["ABR"], sic: "", sicDescription: "", filings: { recent: list(rows), files: older.map(({ name, filingTo }) => ({ name, filingTo })) } });
    if (url.includes("/companyfacts/")) {
      const fact = (accn: string, form: string, start: string, end: string, val: number) => ({ accn, form, start, end, val, filed: day(200) });
      return answer({ facts: { "ifrs-full": { Revenue: { units: { USD: [fact("y", "20-F", day(685), day(321), 40), fact("k1", "6-K", day(320), q1, 11)] } }, DilutedEarningsLossPerShare: { units: { "USD/shares": [fact("y", "20-F", day(685), day(321), 4)] } } } } });
    }
    const own = files[url.split("/").at(-2)!];
    return own ? new Response(own) : new Response("", { status: 404 });
  });
  return asked;
}
db.prepare("INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, ?)").run("cik:2:ABR", "7", Date.now());
afterEach(() => db.exec("DELETE FROM cache WHERE key NOT LIKE 'cik:%'"));

const quarters = async () => (await companyRecord("ABR", 7, [])).quarters.map((q) => [q.end, q.sales]);

test("a 6-K with data that SEC's collected data lacks is read from its own file, also on the day it's filed; news isn't", async (t) => {
  const rows = [interim("news", day(0), day(0), false), interim("k3", q3, day(0)), interim("k2", q2, day(100)), interim("k1", q1, day(200)), YEAR];
  const asked = sec(t, rows, { k2: file(q2, 12), k3: file(q3, 13) });
  assert.deepEqual(await quarters(), [[q1, 11], [q2, 12], [q3, 13]]);
  assert.deepEqual(asked.filter((name) => name.endsWith("_htm.xml")), ["k3_htm.xml", "k2_htm.xml"]);
});

test("one that can't be had this time has the company asked again, as nothing else would tell that it's missing", async (t) => {
  const rows = (filed: string) => [interim("k3", q3, filed), YEAR];
  sec(t, rows(day(2)), {});
  await assert.rejects(quarters(), /404/, "a file can come some days after its report");
  db.exec("DELETE FROM cache WHERE key LIKE 'submissions:%'");
  sec(t, rows(day(20)), {});
  const answer = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url: string) => (url.includes("/k3/") ? Promise.reject(new TypeError("fetch failed")) : answer(url)));
  await assert.rejects(quarters(), /couldn't be reached/);
});

test("one that isn't there or has no accounts leaves no gap, as nobody can say that it's a report", async (t) => {
  sec(t, [interim("k3", q3, day(10)), interim("k2", "", day(100)), interim("k1", q1, day(200)), YEAR], { k2: "<xbrl></xbrl>" });
  const record = await companyRecord("ABR", 7, []);
  assert.deepEqual([record.quarters.map((q) => q.end), record.older.missing], [[q1], []]);
});

test("a new 6-K with data has the company read again, one without doesn't", async (t) => {
  const latest = async (rows: Row[]) => {
    db.exec("DELETE FROM cache WHERE key LIKE 'submissions:%'");
    sec(t, rows, {});
    return (await filingState("ABR"))!.latest;
  };
  assert.equal(await latest([YEAR]), "y ");
  assert.equal(await latest([interim("news", day(1), day(1), false), YEAR]), "y ");
  assert.equal(await latest([interim("news", day(1), day(1), false), interim("k2", q2, day(100)), YEAR]), "y+k2 ");
  assert.equal(await latest([{ ...YEAR, accn: "y2", filed: day(30) }, interim("k2", q2, day(30))]), "y2+k2 ", "both of one day");
});

test("where a bank's many papers have pushed its reports out of the list, the older lists are read, as far as they matter", async (t) => {
  const asked = sec(t, [interim("news", day(1), day(1), false), interim("k3", q3, day(20))], { k2: file(q2, 12), k3: file(q3, 13) }, [
    { name: "CIK0000000007-submissions-001.json", filingTo: day(60), rows: [interim("k2", q2, day(100)), interim("k1", q1, day(200)), YEAR] },
    { name: "CIK0000000007-submissions-002.json", filingTo: day(600), rows: [interim("k0", day(700), day(650))] },
  ]);
  assert.deepEqual(await quarters(), [[q1, 11], [q2, 12], [q3, 13]]);
  assert.deepEqual(asked.filter((name) => name.includes("submissions-")), ["CIK0000000007-submissions-001.json"]);
  assert.ok(oldestRead() > day(600));
});
