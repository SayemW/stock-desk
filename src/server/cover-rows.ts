// Companies whose cover counts more, or less, than the shares that have a part in the company. No figure tells: looked up
// by hand in the report's text, with a source each. The number itself still comes from each new report.
// A row added or changed needs `READING` one up, and the key of `readOwnFile` too.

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
  { cik: 1467373, symbol: "ACN", why: "The cover's 671m are all shares issued; by the balance sheet the company holds 81m of them itself", source: "https://www.sec.gov/Archives/edgar/data/1467373/000146737326000057/acn-20261130.htm" },
  { cik: 1823584, symbol: "AENT", without: "CommonClassEMember", why: "In escrow, and Class A only once the stock reaches certain prices; the average has none of them", source: "https://www.sec.gov/Archives/edgar/data/0001823584/000149315226051226/form10-q.htm" },
  { cik: 1883685, symbol: "DKNG", without: "CommonClassBMember", why: "Votes only: \"no economic or participating rights\"", source: "https://www.sec.gov/Archives/edgar/data/1883685/000188368526000013/dkng-20251231.htm" },
  { cik: 1956439, symbol: "ENHA", without: "CommonClassBMember", why: "Votes only: dividends and what is left in the end go to Class A alone", source: "https://www.sec.gov/Archives/edgar/data/0001956439/000162828026056910/enha-20260630.htm" },
  { cik: 1553079, symbol: "ESBA", why: "The cover has the three listed series alone, some 22m of 278m units", source: "https://www.sec.gov/Archives/edgar/data/1553079/000155307926000011/esrt-20260930.htm" },
  { cik: 1830081, symbol: "RUM", without: "ClassDCommonStockMember", why: "The founder's votes, with no claim on earnings", source: "https://www.sec.gov/Archives/edgar/data/0001830081/000121390026056616/ea0290064-10q_rumble.htm" },
  { cik: 1826470, symbol: "WOOF", without: "CommonClassBTwoMember", why: "One stands beside each share of Class B-1 and only votes on directors", source: "https://www.sec.gov/Archives/edgar/data/1826470/000156459022011685/woof-10k_20220129.htm" },
  { cik: 2070457, symbol: "XXI", without: "CommonClassBMember", why: "Votes only: \"Class B Common Stock carry no economic rights\"", source: "https://www.sec.gov/Archives/edgar/data/2070457/000162828026073570/xxi-20260930.htm" },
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
