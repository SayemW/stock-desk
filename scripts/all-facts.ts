// What all companies filed for the figures that the app reads, from SEC's one archive with the collected facts of
// every company. So a list of labels can be tried on all of them without a further question to SEC.
// A trial by hand; the app and the builds don't use it.
//   SEC_CONTACT=<address> node scripts/all-facts.ts get DIR     one download
//   node scripts/all-facts.ts read DIR                          no address; needs unzip
// The log is public: it gives counts and sizes, and never an error's own text from the download.
import { execFileSync } from "node:child_process";
import { appendFileSync, createWriteStream, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { gzipSync } from "node:zlib";
import { currencyOf, type CompanyFacts, type Fact } from "../src/server/facts.ts";
import { HttpError } from "../src/server/fetch.ts";
import { askSec, tickerList } from "../src/server/sec.ts";

/** Named on SEC's page about its programming interfaces, and made anew each night. */
const ARCHIVE = "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip";
/** A company's file has some megabytes, a bank's some dozens. */
const LARGEST = 1024 ** 3;

/** The labels kept: all that the app reads of a company's accounts, and further ones for sales, the owners' equity and the number of shares that a list could take. */
export const LABELS: Record<string, readonly string[]> = {
  "us-gaap": [
    "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax",
    "RegulatedAndUnregulatedOperatingRevenue", "RegulatedOperatingRevenue", "SalesRevenueNet", "SalesRevenueGoodsNet", "SalesRevenueServicesNet",
    "RevenuesNetOfInterestExpense", "GrossInvestmentIncomeOperating", "InvestmentBankingRevenue", "OperatingLeaseLeaseIncome",
    "OperatingLeasesIncomeStatementLeaseRevenue", "RealEstateRevenueNet", "PremiumsEarnedNet",
    "RevenueNotFromContractWithCustomer", "RevenuesAndOtherIncome",
    "CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "GrossProfit", "OperatingIncomeLoss",
    "NoninterestIncome", "InterestIncomeExpenseNet", "InterestRevenueExpenseNet", "InterestAndDividendIncomeOperating",
    "CostsAndExpenses", "OperatingExpenses", "NoninterestExpense", "InterestExpense", "InterestExpenseOperating",
    "NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "NetIncomeLossAvailableToCommonStockholdersDiluted",
    "NetIncomeLossAttributableToNoncontrollingInterest", "NetIncomeLossAttributableToNonredeemableNoncontrollingInterest",
    "PreferredStockDividendsIncomeStatementImpact",
    "EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic", "NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted",
    "IncomeLossFromContinuingOperationsPerDilutedShare",
    "WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic",
    "StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "Assets",
    "MinorityInterest", "PartnersCapital", "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest", "PartnersCapitalAttributableToNoncontrollingInterest",
    "MembersEquity", "MembersEquityAttributableToNoncontrollingInterest", "CommonStockSharesOutstanding", "SharesOutstanding",
    "NetCashProvidedByUsedInOperatingActivities", "LongTermDebtNoncurrent", "LongTermDebt",
  ],
  "ifrs-full": [
    "Revenue", "RevenueFromContractsWithCustomers", "RevenueAndOperatingIncome",
    "ProfitLoss", "ProfitLossAttributableToOwnersOfParent", "ProfitLossAttributableToNoncontrollingInterests",
    "DilutedEarningsLossPerShare", "BasicAndDilutedEarningsLossPerShare", "BasicEarningsLossPerShare", "DilutedEarningsLossPerShareFromContinuingOperations",
    "AdjustedWeightedAverageShares", "WeightedAverageShares",
    "GrossProfit", "ProfitLossFromOperatingActivities", "EquityAttributableToOwnersOfParent", "Equity", "NoncontrollingInterests",
    "NumberOfSharesOutstanding", "NumberOfSharesIssued",
    "CashFlowsFromUsedInOperatingActivities", "NoncurrentPortionOfNoncurrentBorrowings",
  ],
  dei: ["EntityCommonStockSharesOutstanding"],
};

/** A line of the file: a company's facts in SEC's own form, so that the app's functions read them as they are. */
export interface Kept extends CompanyFacts { cik: number; tickers: string[]; name: string; currency: string }

/** Of a company, the labels above as filed. The currency is told from all its amounts, which aren't kept. Null where none of the labels is there. */
export function keptOf(cik: number, tickers: string[], data: CompanyFacts & { entityName?: string }): Kept | null {
  const facts = Object.fromEntries(Object.entries(LABELS).map(([names, labels]) => [names, Object.fromEntries(labels.flatMap((label) => {
    const units = data.facts?.[names]?.[label]?.units;
    return units ? [[label, { units: Object.fromEntries(Object.entries(units).map(([unit, list]) => [unit, list.map(asFiled)])) }]] : [];
  }))]));
  const isEmpty = Object.values(facts).every((labels) => !Object.keys(labels).length);
  return isEmpty ? null : { cik, tickers, name: data.entityName ?? "", currency: currencyOf(data), facts };
}

const asFiled = ({ start, end, val, filed, accn, form }: Fact): Fact => ({ start, end, val, filed, accn, form });

async function get(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const tickers = await tickerList();
  if (!tickers) throw new Error("No list of tickers");
  writeFileSync(join(dir, "tickers.json"), JSON.stringify(tickers));
  console.log(Object.keys(tickers).length, "tickers");
  const answer = await askSec(ARCHIVE, 25 * 60_000), size = Number(answer.headers.get("content-length")), file = join(dir, "companyfacts.zip");
  console.log("The archive has", Math.round(size / 1e6), "MB");
  await pipeline(Readable.from(answer.body as unknown as AsyncIterable<Uint8Array>), createWriteStream(file));
  if (size && statSync(file).size !== size) throw new Error("Cut short");
  console.log("Downloaded");
}

/** A company's file out of the archive, which is far too large to unpack whole; null if it has none. */
function unpacked(zip: string, cik: number): (CompanyFacts & { entityName?: string }) | null {
  let text;
  try {
    text = execFileSync("unzip", ["-p", zip, `CIK${String(cik).padStart(10, "0")}.json`], { maxBuffer: LARGEST, stdio: ["ignore", "pipe", "ignore"] });
  } catch (error) {
    // What unzip answers where the archive hasn't the file.
    if ((error as { status?: number }).status === 11) return null;
    throw error;
  }
  return JSON.parse(text.toString());
}

/** One line per company, zipped by itself: the file as a whole opens like any other zipped text. */
export function read(dir: string) {
  const zip = join(dir, "companyfacts.zip"), out = join(dir, "facts.jsonl.gz");
  const tickers = Object.entries(JSON.parse(readFileSync(join(dir, "tickers.json"), "utf8")) as Record<string, number>);
  const counts = { kept: 0, "without a file": 0, "without these labels": 0, unreadable: 0 };
  rmSync(out, { force: true });
  for (const [cik, all] of Map.groupBy(tickers, ([, number]) => number)) {
    try {
      const data = unpacked(zip, cik), kept = data && keptOf(cik, all.map(([ticker]) => ticker), data);
      if (kept) appendFileSync(out, gzipSync(`${JSON.stringify(kept)}\n`));
      counts[kept ? "kept" : data ? "without these labels" : "without a file"]++;
    } catch {
      counts.unreadable++;
    }
  }
  if (!counts.kept) throw new Error("No company's facts could be read");
  return counts;
}

if (import.meta.main) {
  const [step, dir] = process.argv.slice(2);
  try {
    if (step === "get" && dir) await get(dir);
    else if (step === "read" && dir) console.log(read(dir));
    else throw new Error("Say which step, and where the files are");
  } catch (error) {
    // Whatever the download's error says could hold the address: only SEC's answer by its number.
    console.log(step === "get" ? `The download failed${error instanceof HttpError ? `: SEC answered ${error.status}` : ""}.` : error);
    process.exitCode = 1;
  }
}
