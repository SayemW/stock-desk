// The small mark on earnings per share that are a company's adjusted ones, and what the official ones say.
import { isEstimate, isMarked } from "../shared/shown-eps.ts";
import type { Period } from "../shared/types.ts";
import { signed } from "./format.ts";

export const ADJ = "adj. ";

/** What stands before a change in earnings that is from a loss, and what it says for the pointer. */
export const LOSS = "L ";
export const FROM_LOSS = "From a loss: in percent of the loss a year before";

/** What stands before a figure of the last fiscal year, where others have the latest quarter's. */
export const YEAR = "FY ";

/** A period's change in earnings as it is written. */
export const changeText = ({ epsChange, epsFromLoss }: Pick<Period, "epsChange" | "epsFromLoss">) => (epsFromLoss ? LOSS : "") + signed(epsChange);

/** What the "~" says of a period's earnings. */
export const ESTIMATE = "~ Our estimate, from the profit and the number of shares";

/** What stands before a period's earnings: whether they are adjusted or estimated. */
export const markOf = (p: Period) => (isMarked(p) ? ADJ : isEstimate(p) ? "~" : "");

/** `shown` says more of the adjusted figure, `official` what it is by the official ones. */
export const officially = (official: string, shown = "") => `Adjusted by the company${shown}. Official (GAAP): ${official}`;

/** For pointing at a period's earnings; "" where there is nothing to say of them. */
export function epsTitle(p: Period): string {
  if (!isMarked(p)) return [isEstimate(p) && ESTIMATE, p.epsFromLoss && FROM_LOSS].filter(Boolean).join(". ");
  const { before, eps, epsChange } = p.adjusted!;
  const official = eps === null ? "none" : `${isEstimate(p.adjusted!) ? "~" : ""}${eps.toFixed(2)}${epsChange === null ? "" : `, ${changeText(p.adjusted!)}`}`;
  return officially(official, `: ${p.eps!.toFixed(2)}, and ${before.toFixed(2)} the year before`);
}
