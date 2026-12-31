// Ratings that aren't shown any more, by what they were called. A screen, a checklist or a table that
// was saved with one works on without it, and says so.
const GONE = new Map<unknown, string>([["pressure", "Accum/Dist"], ["industryRating", "Group RS"], ["steadiness", "Earnings Stability"]]);

export const isGone = (measure: unknown) => GONE.has(measure);

/** The one line for it, or nothing where all is there. `rest` says what goes on without. */
export function goneLine(measures: Iterable<unknown>, rest: string): string {
  const names = [...new Set([...measures].flatMap((one) => GONE.get(one) ?? []))];
  return names.length ? `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} gone: ${rest}.` : "";
}
