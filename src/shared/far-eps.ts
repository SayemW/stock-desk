// Earnings per share from before many reverse splits: on today's shares they run into thousands and tell nobody anything.
import type { Financials, ShownPeriod, Split } from "./types.ts";

/** In whatever the company reports in. Some earn as much a share for real, in Korean won: those haven't put shares together. */
const FAR = 1000;

export const WHY_FAR = "Too many reverse splits since to compare";

const isFar = (eps: number | null | undefined) => Math.abs(eps ?? 0) > FAR;

function shown(period: ShownPeriod, splits: readonly Split[]): ShownPeriod {
  if (!(isFar(period.eps) || isFar(period.adjusted?.eps)) || !splits.some((s) => s.ratio < 1 && s.date > period.end)) return period;
  const without: ShownPeriod = { ...period, eps: null, far: true };
  delete without.adjusted;
  delete without.epsEstimated;
  return without;
}

/** The figures as the page shows them: such earnings are left out, and their changes stay, as those don't depend on the shares. A message passes. */
export function withoutFar<T extends Financials | string>(figures: T, splits: readonly Split[]): T {
  if (typeof figures === "string") return figures;
  const { quarters, years } = figures;
  return { ...(figures as Financials), quarters: quarters.map((p) => shown(p, splits)), years: years.map((p) => shown(p, splits)) } as T;
}
