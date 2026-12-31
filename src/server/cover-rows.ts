// Companies whose cover counts more, or less, than the shares that have a part in the company. No figure tells: looked up
// by hand in the report's text, with its own words and a source each. The number itself still comes from each new report.
// A row added or changed needs `READING` one up, and one that names a class `coverKey` in sec.ts too.
import type { CompanyFacts } from "./facts.ts";

interface CoverRow {
  cik: number;
  symbol: string;
  /** The class that doesn't count, by its name in the file. Without one, the average in earnings per share is taken in place of the cover. */
  without?: string;
  /** What the report says. */
  why: string;
  source: string;
}

export const COVER_ROWS: readonly CoverRow[] = [
  { cik: 1467373, symbol: "ACN", why: "Its cover: \"670,964,297 (which number includes 81,174,983 issued shares held by the registrant)\"", source: "https://www.sec.gov/Archives/edgar/data/1467373/000146737326000057/acn-20261130.htm" },
  { cik: 1823584, symbol: "AENT", without: "CommonClassEMember", why: "\"The 60 million Class E shares are set aside in an escrow account as additional consideration contingent on triggering events\"", source: "https://www.sec.gov/Archives/edgar/data/1823584/000149315226051226/form10-q.htm" },
  { cik: 1883685, symbol: "DKNG", without: "CommonClassBMember", why: "\"exclusive of Class B common stock as these shares have no economic or participating rights\"", source: "https://www.sec.gov/Archives/edgar/data/1883685/000188368526000013/dkng-20251231.htm" },
  { cik: 1956439, symbol: "ENHA", without: "CommonClassBMember", why: "\"Class B common stock does not participate in the economic rights of the Company\"", source: "https://www.sec.gov/Archives/edgar/data/1956439/000162828026073927/enha-20260930.htm" },
  { cik: 1553079, symbol: "ESBA", why: "Its cover has the three listed series alone; \"The Series PR OP Units are not listed on any exchange\", and its average has them", source: "https://www.sec.gov/Archives/edgar/data/1553079/000155307926000003/esrt-20251231.htm" },
  { cik: 1593275, symbol: "HG", why: "Its cover has the listed class B alone, 66,221,080; its balance sheet has 17,320,078 class A and 14,923,649 class C beside it", source: "https://www.sec.gov/Archives/edgar/data/1593275/000159327526000128/hg-20260930.htm" },
  { cik: 1910139, symbol: "MBLY", why: "The cover of its quarterly reports has the listed class A alone, 252,403,844; its balance sheet has 597,768,015 class B beside it", source: "https://www.sec.gov/Archives/edgar/data/1910139/000110465926120226/mbly-20260926x10q.htm" },
  { cik: 1830081, symbol: "RUM", without: "ClassDCommonStockMember", why: "Class D: \"do not share in earnings and are not participating securities (i.e., non-economic shares)\"; Class C stands for shares that do", source: "https://www.sec.gov/Archives/edgar/data/1830081/000121390026118479/ea0311405-10q_rum.htm" },
  { cik: 1826470, symbol: "WOOF", without: "CommonClassBTwoMember", why: "\"Shares of Class B-2 common stock are not included in the calculation of net income (loss) per share as they only possess voting rights\"", source: "https://www.sec.gov/Archives/edgar/data/1826470/000119312526106114/woof-20260131.htm" },
  { cik: 2070457, symbol: "XXI", without: "CommonClassBMember", why: "\"Class B Common Stock does not have economic rights, including rights to participate in earnings or losses\"", source: "https://www.sec.gov/Archives/edgar/data/2070457/000162828026073570/xxi-20260930.htm" },
];

/** For the log of a build: whose row names a class that the newest cover hasn't, so that it has to be looked at again. */
export const unfitRows = new Set<string>();

/** The classes on a cover that count by the company's row, if it has one; none where the average is to be taken, or where the row doesn't fit any more. */
export function byRow<T>(cik: number, classes: ReadonlyMap<string, T>, rows = COVER_ROWS): Map<string, T> {
  const row = rows.find((r) => r.cik === cik);
  if (!row) return new Map(classes);
  const left = new Map([...classes].filter(([name]) => name.replace(/^.*:/, "") !== row.without));
  if (row.without && left.size === classes.size) unfitRows.add(row.symbol);
  return row.without && left.size < classes.size ? left : new Map();
}

/** Whether a company's row takes the average in earnings per share in place of its covers. */
export const takesAverage = (cik: number, rows = COVER_ROWS): boolean => rows.some((r) => r.cik === cik && !r.without);

/** A company's facts without the numbers on its covers, which SEC's own data has where they're of no class. */
export function withoutCovers(data: CompanyFacts): CompanyFacts {
  const { dei = {}, ...others } = data.facts ?? {};
  return { ...data, facts: { ...others, dei: Object.fromEntries(Object.entries(dei).filter(([tag]) => tag !== "EntityCommonStockSharesOutstanding")) } };
}
