// Browser saves made before the measures workspace. Keep the old field names for migration.
import { NAMES } from "./names.ts";
import type { Row } from "./types.ts";

export const fields = {
  epsChange: "Quarterly GAAP EPS YoY (%)",
  salesChange: "Quarterly sales YoY (%)",
  price: "Price ($)",
  change: "Daily change (%)",
  volume: "Full-day volume (shares)",
  volumeVsAverage: "Full-day volume vs 50-day (%)",
  offHigh: `${NAMES.offHigh.name} (%, ≤ 0)`,
  range: `${NAMES.range.name} (% of price)`,
  yearChange: "1 year (%)",
};

export interface Rule {
  field: keyof typeof fields;
  op: ">=" | "<=";
  value: number;
}

export type Growth = Pick<Row, "epsChange" | "epsFromLoss" | "salesChange" | "epsOfficial"> & { end: string | null };

export const maxRules = 20;

export function validRules(input: unknown): input is Rule[] {
  return Array.isArray(input) && input.length > 0 && input.length <= maxRules && input.every(r =>
    r && typeof r.field === "string" && Object.hasOwn(fields, r.field) &&
    (r.op === ">=" || r.op === "<=") && Number.isFinite(r.value)
  );
}
