import assert from "node:assert/strict";
import { test } from "node:test";
import { companyKey, namedLike } from "../src/server/sec-names.ts";
import { KNOWN_NUMBERS } from "../src/server/sec-numbers.ts";
import { parseChart } from "../src/server/yahoo.ts";
import { parseEtfs, parseSymbols } from "../src/server/symbols.ts";
import { pack, priceValues } from "../src/shared/measures.ts";
import { search } from "../src/shared/search.ts";
import { aggregate, averageVolume, priceFigures, sma, turns, yearExtremes } from "../src/shared/series.ts";
import { NOT_KNOWN } from "../src/shared/volume.ts";

const bar = (time: string, close: number, volume = 100) => ({ time, open: close, high: close + 1, low: close - 1, close, volume });

test("weeks and months are made from days", () => {
  const days = [bar("2026-01-30", 10), bar("2026-02-02", 12), bar("2026-02-03", 11)];
  assert.deepEqual(aggregate(days, "W").map((b) => [b.time, b.high, b.close, b.volume]), [["2026-01-30", 11, 10, 100], ["2026-02-03", 13, 11, 200]]);
  assert.deepEqual(aggregate(days, "M").map((b) => b.time), ["2026-01-30", "2026-02-03"]);
});

test("moving average starts when there is enough", () => {
  assert.deepEqual(sma([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test("a volume that isn't known makes none for its week, and averages go by the other days", () => {
  const lost = bar("2026-12-22", 10, 0), quiet = { ...lost, high: 10, low: 10 };
  const week = (day: typeof lost) => [bar("2026-12-18", 10), bar("2026-12-21", 10, 300), day, bar("2026-12-23", 10, 500)];
  assert.deepEqual(aggregate(week(lost), "W").map((b) => b.volume), [100, NOT_KNOWN]);
  assert.deepEqual(aggregate(week(quiet), "W").map((b) => b.volume), [100, 800], "nobody traded: that's a volume, too");
  assert.deepEqual(averageVolume(week(lost), 3).map((v) => v && Math.round(v)), [null, null, 200, 400]);
  assert.deepEqual(averageVolume(week(quiet), 3).map((v) => v && Math.round(v)), [null, null, 133, 267]);
  assert.deepEqual(averageVolume([lost, lost], 1), [null, null]);
  const fifty = Array.from({ length: 50 }, (_, i) => bar(`2026-10-${i}`, 10, i === 20 ? 0 : 100));
  assert.equal(priceFigures([...fifty, bar("2026-12-23", 10, 200)]).volumeVsAverage, 100);
  assert.equal(priceFigures([...fifty.with(20, bar("2026-10-20", 10)), lost]).volumeVsAverage, null);
});

test("row figures", () => {
  const figures = priceFigures([bar("2025-01-02", 50), bar("2025-12-31", 99), bar("2026-01-05", 110)]);
  assert.equal(figures.yearChange, 120);
  assert.equal(figures.volumeVsAverage, null);
  assert.ok(Math.abs(figures.offHigh - -0.9009) < 0.001);
});

test("the year's high counts from the same date a year ago, however many sessions that is", () => {
  const high = (first: string) => {
    const bars = [bar(first, 200), bar("2026-06-01", 90), bar("2026-12-22", 100)];
    const inTable = priceValues(pack(bars), new Map());
    assert.equal(inTable.offHigh, priceFigures(bars).offHigh);
    return Number(inTable.offHigh);
  };
  const within = high("2025-12-22"), before = high("2025-12-21");
  assert.ok(within < -45 && before > -5, `${within}, ${before}`);
});

test("the symbol file gives stocks only, and search ranks the symbol first", () => {
  const file = [
    "Nasdaq Traded|Symbol|Security Name|Listing Exchange|ETF|Test Issue",
    "Y|A|Agilent Technologies, Inc. Common Stock|N|N|N",
    "Y|AAPL|Apple Inc. - Common Stock|Q|N|N",
    "Y|ABCW|Abc Corp Warrant|Q|N|N",
    "Y|SPY|SPDR S&P 500|P|Y|N",
    "File Creation Time: 1222202606:00|||||",
  ].join("\n");
  const list = parseSymbols(file);
  assert.deepEqual(list.map((s) => [s.symbol, s.name]), [["A", "Agilent Technologies, Inc."], ["AAPL", "Apple Inc."]]);
  assert.equal(search(list, "a")[0]!.symbol, "A");
  assert.equal(search(list, "apple")[0]!.symbol, "AAPL");
});

test("ETFs and ETNs are a list of their own, and none is in both", () => {
  const rows = [
    ["SPY", "State Street SPDR S&P 500 ETF Trust", "Y", "N"], ["VXX", "iPath Series B S&P 500 VIX Short-Term Futures ETN", "N", "N"], ["ETN", "Eaton Corporation, PLC Ordinary Shares", "N", "N"],
    ["AIQU", "MicroSectors 3? Long Artificial Intelligence (AI) ETNs", "Y", "N"], ["BAVA", "Common Shares of Beneficial Interest of Bitwise Avalanche ETF", "Y", "N"],
    ["ZZZ", "A trial of the exchange's ETF", "Y", "Y"], ["CICB", "CION Investment Corporation 7.50% Notes due 2029", "N", "N"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n, etf, trial]) => `${s}|${n}|P|${etf}|${trial}`)].join("\n");
  assert.deepEqual(parseEtfs(file).map((e) => [e.symbol, e.name, e.exchange]), [
    ["SPY", "State Street SPDR S&P 500 ETF Trust", "NYSE Arca"], ["VXX", "iPath Series B S&P 500 VIX Short-Term Futures ETN", "NYSE Arca"],
    ["AIQU", "MicroSectors 3x Long Artificial Intelligence (AI) ETNs", "NYSE Arca"], ["BAVA", "Bitwise Avalanche ETF", "NYSE Arca"],
  ]);
  assert.deepEqual(parseSymbols(file).map((s) => s.symbol), ["ETN"]);
});

test("receipts are told from ordinary shares, however the exchange writes it", () => {
  const rows = [
    ["SAP", "SAP  SE ADS"], ["BTI", "British American Tobacco  Industries, p.l.c. Common Stock ADR"], ["API", "Agora, Inc. - ADS"], ["NBTX", "Nanobiotix S.A. - ADSs"],
    ["IRS", "IRSA Inversiones Y Representaciones S.A. Global Depositary Shares (Each representing ten shares of Common Stock)"],
    ["AMBO", "Ambow Education Holding Ltd. American Depository Shares (each representing twenty (20) Class A Ordinary Shares)"],
    ["SNN", "Smith & Nephew SNATS, Inc. Common Stock"],
    ["NEN", "New England Realty Associates Limited Partnership Class A Depositary Receipts Evidencing Units of Limited Partnership"],
    ["ADSE", "ADS-TEC ENERGY PLC - Ordinary Shares"], ["ASML", "ASML Holding N.V. - New York Registry Shares"],
    ["BP", "BP p.l.c. Common Stock"], ["WBI", "WaterBridge Infrastructure LLC Class A Shares Representing Limited Liability Company Interests"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n]) => `${s}|${n}|N|N|N`)].join("\n");
  const list = parseSymbols(file);
  assert.deepEqual(list.filter((s) => s.receipt).map((s) => s.symbol), ["SAP", "BTI", "API", "NBTX", "IRS", "AMBO", "SNN", "NEN"]);
  assert.deepEqual(list.filter((s) => s.ordinary).map((s) => s.symbol), ["ADSE", "ASML"]);
});

test("a line that trades before the shares are given out is left out, by its symbol and its name together", () => {
  // As Nasdaq's file had them on 29 December 2026, but for the last two: other exchanges mark such a line with .V or .Z.
  const rows = [
    ["AXMVV", "Axiom Solutions International, Inc. - Common Stock When Issued"], ["FLEXV", "Flex Ltd. - Ex Distribution When Issued Ordinary Shares"],
    ["CEG", "Constellation Energy Corporation - Common Stock When-Issued"], ["SNDK", "Sandisk Corporation - Common Stock When-Issued"],
    ["MKC.V", "McCormick & Company, Incorporated Common Stock"],
    ["AAA.V", "Triple A Common Stock When Issued"], ["BBB.Z", "Triple B Common Stock When Distributed"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n]) => `${s}|${n}|Q|N|N`)].join("\n");
  assert.deepEqual(parseSymbols(file).map((s) => [s.symbol, s.name]), [["CEG", "Constellation Energy Corporation"], ["SNDK", "Sandisk Corporation"], ["MKC.V", "McCormick & Company, Incorporated"]]);
});

test("company names match however they are punctuated", () => {
  assert.equal(companyKey("ARISTA NETWORKS,INC."), companyKey("Arista Networks, Inc."));
  assert.equal(companyKey("ASML Holding N.V."), "asml");
  assert.equal(companyKey("American Tower Corporation (REIT)"), companyKey("AMERICAN TOWER CORP /MA/"));
});

test("preferred shares, notes, bonds and ETNs are left out, but not Preferred Bank, partnerships, mortgage companies or Eaton", () => {
  const rows = [
    ["PFBC", "Preferred Bank - Common Stock"],
    ["ET", "Energy Transfer LP Common Units"],
    ["ITUB", "Itau Unibanco American Depositary Shares (Each repstg 500 Preferred shares)"],
    ["AAAP", "Some Bank - Depositary Shares, each representing a 1/40th interest in a share of Preferred Stock"],
    ["FFC", "Flaherty & Crumrine Preferred and Income Securities Fund"],
    ["BLUU", "Blue Water Acquisition Corp. III - Unit."],
    ["CICB", "CION Investment Corporation 7.50% Notes due 2029"],
    ["VXX", "iPath Series B S&P 500 VIX Short-Term Futures ETN"],
    ["FNGO", "MicroSectors FANG  Index 2X Leveraged ETNs due January 8, 2038"],
    ["ETN", "Eaton Corporation, PLC Ordinary Shares"],
    ["EAI", "Entergy Arkansas, LLC First Mortgage Bonds, 4.875% Series Due September 1, 2066"],
    ["GJH", "Synthetic Fixed-Income Securities Inc 6.375% (STRATS) Cl A-1"],
    ["GJT", "Synthetic Fixed-Income Securities, Inc. Floating Rate Structured Repackaged Asset-Backed Trust Securities Certificates, Series 2006-3"],
    ["JBK", "Lehman ABS 3.50 3.50% Adjustable Corp Backed Tr Certs GS Cap I"],
    ["KTN", "Structured Products Corp 8.205% CorTS 8.205% Corporate Backed Trust Securities (CorTS)"],
    ["LILAP", "Liberty Latin America Ltd. - 9.0% Fixed Rate Cumulative Perpetual Redeemable Series A Preference Shares"],
    ["AGM", "Federal Agricultural Mortgage Corporation Common Stock"],
    ["OBA", "Our Bond, Inc. - Common Stock"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n]) => `${s}|${n}|N|N|N`)].join("\n");
  assert.deepEqual(parseSymbols(file).map((s) => s.symbol), ["PFBC", "ET", "ITUB", "ETN", "AGM", "OBA"]);
});

test("a company's own units and its traded receipts are stocks, bundles and warrants aren't", () => {
  const rows = [
    ["AB", "AllianceBernstein Holding L.P.  Units"], ["PRT", "PermRock Royalty Trust Units of Beneficial Interest"], ["MARPS", "Marine Petroleum Trust - Units of Beneficial Interest"],
    ["BSRT", "BSR Real Estate Investment Trust Units"], ["OZ", "Belpointe PREP, LLC Class A Units"], ["AVAL", "Grupo Aval Acciones y Valores S.A. ADR (Each representing 20 preferred shares)"],
    ["DUKU", "Duke Energy Corporation Corporate Units"], ["HTOEU", "H2O America  - Equity Units"], ["VSECU", "VSE Corporation - Tangible Equity Units"], ["TLNCU", "Talon Capital Corp. - Units"],
    ["OCACU", "Ocean Capital Acquisition Corporation Units, each consisting of one Class A Ordinary Share, one redeemable Warrant and one Right"],
    ["IQMXW", "IQM Quantum Computers Oyj - Warrants to purchase American Depositary Shares"],
    ["RLX", "RLX Technology Inc. American Depositary Shares, each representing the right to receive one (1) Class A ordinary share"],
  ];
  const file = ["Symbol|Security Name|Listing Exchange|ETF|Test Issue", ...rows.map(([s, n]) => `${s}|${n}|N|N|N`)].join("\n");
  assert.deepEqual(parseSymbols(file).map((s) => [s.symbol, s.name]), [
    ["AB", "AllianceBernstein Holding L.P."], ["PRT", "PermRock Royalty Trust"], ["MARPS", "Marine Petroleum Trust"], ["BSRT", "BSR Real Estate Investment Trust"],
    ["OZ", "Belpointe PREP, LLC"], ["AVAL", "Grupo Aval Acciones y Valores S.A."], ["RLX", "RLX Technology Inc."],
  ]);
});

test("spin-offs that Yahoo lists as splits aren't counted, and reverse splits of odd shares are", () => {
  const ratios = [[4, 1], [3, 2], [21, 20], [1, 8], [1128, 1000], [1196, 1000], [1253, 1000], [1061, 1000], [1907, 2000], [1, 3.737367], [357, 1000]];
  const splits = Object.fromEntries(ratios.map(([numerator, denominator], i) => [i, { date: 86_400 * (i + 1), numerator: numerator!, denominator: denominator! }]));
  const history = parseChart("X", { chart: { result: [{
    meta: { exchangeTimezoneName: "UTC" }, timestamp: [0], events: { splits },
    indicators: { quote: [{ open: [1], high: [1], low: [1], close: [1], volume: [1] }] },
  }] } });
  assert.deepEqual(history.splits.map((s) => s.ratio), [4, 1.5, 1.05, 0.125, 1 / 3.737367, 0.357]);
});

test("a rights plan that Yahoo lists as a reverse split is none, for that stock and day alone", () => {
  const listed = (symbol: string, day: string) => parseChart(symbol, { chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York" }, timestamp: [Date.parse("2025-10-23T14:30Z") / 1000], events: { splits: { 0: { date: Date.parse(`${day}T13:30Z`) / 1000, numerator: 374, denominator: 1000 } } },
    indicators: { quote: [{ open: [46], high: [47], low: [45], close: [46.11], volume: [1] }] },
  }] } }).splits;
  assert.deepEqual([listed("RGR", "2025-10-24"), listed("RGR", "2027-05-03"), listed("ELAB", "2025-10-24")].map((s) => s.length), [0, 1, 1]);
});

test("turns are the highs and lows of the bars around them, not the latest ones", () => {
  const bars = [5, 9, 6, 4, 4, 7, 8, 12].map((v, i) => ({ time: String(i), open: v, high: v, low: v, close: v, volume: 1 }));
  assert.deepEqual(turns(bars, 2), { highs: [1], lows: [0, 3] });
});

test("a day still trading is marked, and volume is compared by the last full day", () => {
  const at = (day: number) => Date.UTC(2026, 0, day, 15) / 1000;
  const days = Array.from({ length: 52 }, (_, i) => i + 1);
  const volume = days.map((_, i) => (i === 51 ? 10 : i === 50 ? 300 : 100));
  const ones = days.map(() => 1);
  const answer = { chart: { result: [{
    meta: { exchangeTimezoneName: "America/New_York", currentTradingPeriod: { regular: { end: at(52) + 3600 } } },
    timestamp: days.map(at),
    indicators: { quote: [{ open: ones, high: ones, low: ones, close: ones, volume }] },
  }] } };
  const open = parseChart("X", answer, at(52) * 1000).bars;
  assert.equal(open.at(-1)!.partial, true);
  assert.equal(priceFigures(open).volumeVsAverage, 200);
  const closed = parseChart("X", answer, (at(52) + 7200) * 1000).bars;
  assert.equal(closed.at(-1)!.partial, undefined);
  assert.ok(priceFigures(closed).volumeVsAverage! < -80);
});

test("a new high or low is over the 252 sessions before, whole", () => {
  const days = (count: number, last: { high: number; low: number }) => [
    ...Array.from({ length: count }, (_, i) => ({ time: String(i), open: 5, close: 5, volume: 1, high: i === 0 ? 9 : 6, low: i === 0 ? 2 : 4 })),
    { time: "last", open: 5, close: 5, volume: 1, ...last },
  ];
  assert.deepEqual(yearExtremes(days(252, { high: 10, low: 1 })), { high: true, low: true });
  // The oldest of the 252 counts, and an equal price is not a new one.
  assert.deepEqual(yearExtremes(days(252, { high: 9, low: 2 })), { high: false, low: false });
  // One session further back doesn't, and one fewer is too short a record.
  assert.deepEqual(yearExtremes(days(253, { high: 7, low: 3 })), { high: true, low: true });
  assert.deepEqual(yearExtremes(days(251, { high: 10, low: 1 })), { high: false, low: false });
});

test("a listed name finds the company also with wording about the share, or where one is longer", () => {
  const filers = ["Iron Mountain Inc", "Johnson Controls International plc", "SAP SE", "First American Financial Corp", "Sempra", "Boise Cascade Co", "Brookfield Asset Management Ltd.", "Eastman Kodak Co"];
  const names = Object.fromEntries(filers.map((name, i) => [companyKey(name), [i]]));
  const found = (listed: string) => namedLike(listed, names).map((i) => filers[i]);
  assert.deepEqual(found("Iron Mountain Incorporated (Delaware)Common Stock REIT"), ["Iron Mountain Inc"]);
  assert.deepEqual(found("Johnson Controls International plc Ordinary Share"), ["Johnson Controls International plc"]);
  assert.deepEqual(found("SAP  SE ADS"), ["SAP SE"]);
  assert.deepEqual(found("First American Corporation (New)"), ["First American Financial Corp"]);
  assert.deepEqual(found("DBA Sempra"), ["Sempra"]);
  assert.deepEqual(found("Boise Cascade, L.L.C."), ["Boise Cascade Co"]);
  assert.deepEqual(found("Brookfield Asset Management Inc Class A Limited Voting Shares"), ["Brookfield Asset Management Ltd."]);
  assert.deepEqual(found("Eastman Kodak Company Common New"), ["Eastman Kodak Co"]);
  assert.deepEqual(found("Commonwealth Bankshares"), []);
});

test("a start that many names share says nothing", () => {
  const names = Object.fromEntries(["American Tower", "American Water", "American Express", "American Eagle", "American Homes", "American Assets"].map((n, i) => [companyKey(n), [i]]));
  assert.deepEqual(namedLike("American Corp", names), []);
});

test("the list of SEC's numbers is read whole", () => {
  assert.equal(KNOWN_NUMBERS.get("GE"), 40545);
  assert.equal(KNOWN_NUMBERS.get("PBR.A"), KNOWN_NUMBERS.get("PBR"));
  assert.ok(KNOWN_NUMBERS.size > 240);
  for (const [symbol, number] of KNOWN_NUMBERS) assert.ok(/^[A-Z.]+$/.test(symbol) && Number.isInteger(number) && number > 0, symbol);
});
