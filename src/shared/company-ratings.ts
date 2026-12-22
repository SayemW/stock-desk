import type { Company } from "./types.ts";
import { rankMetrics } from "./ratings.ts";

const metrics = ["earnings", "sales", "margin", "roe"] as const;

function ratio(income: number | null, base: number | null) {
  return income !== null && base !== null && base > 0 ? income / base : null;
}

export function companyRatings(companies: Iterable<Company>) {
  const rows = Array.from(companies, ({ symbol, quarters, years, annual }) => {
    const latest = quarters.at(-1);
    return {
      symbol,
      earnings: latest?.epsChange ?? null,
      sales: latest?.salesChange ?? null,
      margin: ratio(annual.netIncome, years.at(-1)?.sales ?? null),
      roe: ratio(annual.netIncome, annual.equity),
    };
  });
  const ranks = rankMetrics(rows, metrics);
  const counts = { earnings: 0, sales: 0, margin: 0, roe: 0 };
  for (const row of ranks.values()) {
    for (const key of metrics) if (row[key] !== null) counts[key]++;
  }
  return { ranks: Object.fromEntries(ranks), counts };
}

export type CompanyRatings = ReturnType<typeof companyRatings>;

export function letter(rank: number | null) {
  if (rank === null) return "—";
  return rank >= 81 ? "A" : rank >= 61 ? "B" : rank >= 41 ? "C" : rank >= 21 ? "D" : "E";
}
