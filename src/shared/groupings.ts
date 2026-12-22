// Our own industry groups. They start from SEC's industry code, which the filings give, but put
// related codes together under our names and keep large companies apart from small ones.

/** Ranges of SEC codes; the first that holds the code wins. */
const THEMES: [from: number, to: number, name: string][] = [
  [100, 999, "Farming"],
  [1040, 1049, "Gold and silver"],
  [1000, 1099, "Metal mining"],
  [1200, 1299, "Coal"],
  [1381, 1389, "Oilfield services"],
  [1300, 1399, "Oil and gas producers"],
  [1400, 1499, "Quarrying and minerals"],
  [1520, 1549, "Homebuilders"],
  [1500, 1799, "Construction"],
  [2080, 2089, "Drinks"],
  [2000, 2099, "Food"],
  [2100, 2199, "Tobacco"],
  [3021, 3021, "Clothing and footwear"],
  [2200, 2399, "Clothing and footwear"],
  [3100, 3199, "Clothing and footwear"],
  [2500, 2599, "Home furnishings"],
  [2400, 2499, "Building materials"],
  [2600, 2699, "Paper and packaging"],
  [2700, 2799, "Publishing"],
  [2836, 2836, "Biotech"],
  [8731, 8731, "Biotech"],
  [2833, 2835, "Drug makers"],
  [2840, 2844, "Household and personal care"],
  [2800, 2899, "Chemicals"],
  [2900, 2999, "Oil refining"],
  [3000, 3099, "Rubber and plastics"],
  [3200, 3299, "Building materials"],
  [3300, 3399, "Steel and metals"],
  [3400, 3499, "Metal products"],
  [3572, 3572, "Data storage"],
  [3570, 3579, "Computers and hardware"],
  [3500, 3599, "Machinery"],
  [3661, 3669, "Network and radio equipment"],
  [3674, 3674, "Chips"],
  [3670, 3679, "Electronic components"],
  [3630, 3652, "Consumer electronics and appliances"],
  [3600, 3699, "Electrical equipment"],
  [3711, 3711, "Carmakers"],
  [3712, 3716, "Car and truck parts"],
  [3720, 3729, "Aerospace and defence"],
  [3760, 3769, "Aerospace and defence"],
  [3812, 3812, "Aerospace and defence"],
  [3700, 3799, "Other vehicles"],
  [3840, 3859, "Medical devices"],
  [3800, 3899, "Instruments"],
  [3900, 3999, "Leisure goods"],
  [4000, 4299, "Rail and trucking"],
  [4400, 4499, "Shipping"],
  [4500, 4599, "Airlines and air freight"],
  [4600, 4699, "Pipelines"],
  [4700, 4799, "Travel and logistics"],
  [4830, 4849, "Broadcasting and cable"],
  [4800, 4899, "Telecoms"],
  [4950, 4959, "Waste and environment"],
  [4922, 4923, "Pipelines"],
  [4941, 4941, "Water utilities"],
  [4924, 4925, "Gas utilities"],
  [4932, 4932, "Gas utilities"],
  [4900, 4999, "Electric utilities"],
  [5000, 5199, "Distributors"],
  [5400, 5499, "Grocers"],
  [5300, 5399, "Big-box and department stores"],
  [5810, 5819, "Restaurants"],
  [5961, 5961, "Online and catalogue retail"],
  [5500, 5599, "Car dealers"],
  [5600, 5699, "Clothing retail"],
  [5200, 5999, "Specialty retail"],
  [6000, 6099, "Banks"],
  [6100, 6199, "Lenders"],
  [6200, 6299, "Brokers, exchanges and asset managers"],
  [6324, 6324, "Health insurers"],
  [6311, 6321, "Life and health insurance"],
  [6331, 6361, "Property and casualty insurance"],
  [6300, 6499, "Insurance brokers and services"],
  [6792, 6792, "Oil and gas producers"],
  [6794, 6794, "Licensing and royalties"],
  [6795, 6795, "Gold and silver"],
  [6798, 6798, "Property trusts"],
  [6799, 6799, "Brokers, exchanges and asset managers"],
  [6500, 6599, "Real estate"],
  [7000, 7099, "Hotels"],
  [7310, 7319, "Advertising"],
  [7372, 7372, "Software"],
  [7370, 7379, "Internet and data services"],
  [7800, 7899, "Film, TV and streaming"],
  [7900, 7999, "Entertainment and casinos"],
  [8000, 8099, "Health care services"],
  [8200, 8299, "Education"],
  [8700, 8799, "Engineering and consulting"],
  [7000, 8999, "Business services"],
];

/** Every theme there is. */
export const themes = (): Set<string> => new Set([...THEMES.map(([, , name]) => name), ...Object.values(BY_SYMBOL)]);

/** Companies whose code puts them among quite different businesses. */
const BY_SYMBOL: Record<string, string> = {
  // The code for chips covers the makers of the machines too.
  ...Object.fromEntries(["AMAT", "LRCX", "KLAC", "TER", "ONTO", "NVMI", "CAMT", "ACLS", "VECO", "ACMR", "COHU", "AEHR"].map((s) => [s, "Chip equipment"])),
  // Coded as refiners, they move with the producers.
  ...Object.fromEntries(["XOM", "CVX", "SHEL", "BP", "TTE", "EQNR", "E", "PBR", "SU", "IMO", "CVE"].map((s) => [s, "Oil and gas producers"])),
  // Coded as beverages, like brewers and distillers.
  ...Object.fromEntries(["KO", "PEP", "MNST", "KDP", "COKE", "FIZZ", "CELH", "CCEP", "PRMB"].map((s) => [s, "Soft drinks"])),
  V: "Payments",
  MA: "Payments",
  PYPL: "Payments",
};

/** Market value from which a company counts as large, in US dollars. */
export const LARGE = 10e9;
/** A theme is split by size only where both halves have at least this many. */
const SPLIT = 5;

/** The theme of a company; "" where nothing says (blank-check companies are in none). */
export function theme(symbol: string, sic: string): string {
  if (BY_SYMBOL[symbol]) return BY_SYMBOL[symbol];
  const code = Number(sic);
  if (!code || code === 6770) return "";
  return THEMES.find(([from, to]) => code >= from && code <= to)?.[2] ?? "";
}

interface Sized {
  symbol: string;
  sic: string;
  marketValue: number | null;
  /** Average US dollars traded a day. */
  traded?: number;
}

/** SEC's data has no share count for some companies with several share classes: trading this much a day counts as large. */
const LARGE_TRADED = 200e6;

const sizedLarge = (c: Sized) => (c.marketValue === null ? (c.traded ?? 0) >= LARGE_TRADED : c.marketValue >= LARGE);

/** The company of a listing, as far as its symbol says: BRK for both BRK.A and BRK.B. */
const companyOf = (c: Sized) => `${c.sic} ${c.symbol.split(".")[0]}`;

/**
 * Each company's group: its theme, split into large and smaller where both are well filled. A
 * company's listings stay together: one that counts as large makes the others large too.
 */
export function assignGroups(companies: readonly Sized[]): Map<string, string> {
  const largeOnes = new Set(companies.filter(sizedLarge).map(companyOf));
  const isLarge = (c: Sized) => largeOnes.has(companyOf(c));
  const themes = Map.groupBy(companies.filter((c) => theme(c.symbol, c.sic)), (c) => theme(c.symbol, c.sic));
  const result = new Map<string, string>();
  for (const [name, members] of themes) {
    const large = members.filter(isLarge).length;
    const split = large >= SPLIT && members.length - large >= SPLIT;
    for (const c of members) {
      result.set(c.symbol, !split ? name : `${name}: ${isLarge(c) ? "large" : "smaller"}`);
    }
  }
  return result;
}
