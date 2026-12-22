// What ratings and figures are called wherever they show: the names most investors use, and one for
// each. `short` is for where it's tight: the block over the chart and the table's columns.
export const NAMES = {
  strength12: { name: "RS Rating", short: "RS Rating" },
  strength6: { name: "6-month RS Rating", short: "RS 6 mo" },
  strength3: { name: "3-month RS Rating", short: "RS 3 mo" },
  combined: { name: "Composite Rating", short: "Composite" },
  earnings: { name: "EPS Rating", short: "EPS Rating" },
  industryRating: { name: "Group RS Rating", short: "Group RS" },
  pressure: { name: "Accumulation/Distribution", short: "Accum/Dist" },
  business: { name: "Sales, margins and return on equity", short: "Sales, margins, ROE" },
  steadiness: { name: "Earnings Stability", short: "EPS Stability" },
  offHigh: { name: "Off 52-week high", short: "Off 52-wk high" },
  volumeVsAverage: { name: "Volume against its 50-day average", short: "Vol vs 50-day avg" },
  avgVolume: { name: "Average volume, 50 days", short: "Avg vol 50 days" },
  dollarVolume: { name: "Average dollar volume, 50 days", short: "Avg $ vol 50 days" },
  range: { name: "Average daily range, 21 days", short: "Avg range 21 days" },
} as const;
