import type { Company } from "./types.ts";
import { earningsScores } from "./earnings-rating.ts";
import { rankMetrics } from "./ratings.ts";

const metrics = ["earnings", "sales", "margin", "roe"] as const;

function ratio(income: number | null, base: number | null) {
  return income !== null && base !== null && base > 0 ? income / base : null;
}

export function companyRatings(companies: Iterable<Company>, asOf = new Date().toISOString().slice(0, 10)) {
  const today = Date.parse(asOf);
  function recent(end: string, days: number) {
    const age = (today - Date.parse(end)) / 86_400_000;
    return age >= 0 && age <= days;
  }
  const all = [...companies];
  const earnings = earningsScores(all, asOf);
  const rows = all.map(({ symbol, quarters, years, annual }) => {
    const quarter = quarters.at(-1);
    const latest = quarter && recent(quarter.end, 200) ? quarter : null;
    // Match the fiscal year used for annualFigures, skipping empty filing placeholders.
    const year = years.findLast(y => y.eps !== null || y.sales !== null);
    const income = year && recent(year.end, 550) ? annual.netIncome : null;
    return {
      symbol,
      earnings: earnings.scores.get(symbol) ?? null,
      sales: latest?.salesChange ?? null,
      margin: ratio(income, year?.sales ?? null),
      roe: ratio(income, annual.equity),
    };
  });
  const ranks = rankMetrics(rows, metrics);
  const counts = { earnings: 0, sales: 0, margin: 0, roe: 0 };
  for (const row of ranks.values()) {
    for (const key of metrics) if (row[key] !== null) counts[key]++;
  }
  return { ranks: Object.fromEntries(ranks), counts, unrated: Object.fromEntries(earnings.unrated) };
}

export type CompanyRatings = ReturnType<typeof companyRatings>;

export function letter(rank: number | null) {
  if (rank === null) return "—";
  return rank >= 81 ? "A" : rank >= 61 ? "B" : rank >= 41 ? "C" : rank >= 21 ? "D" : "E";
}
