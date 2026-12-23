// The adjusted earnings that the page shows: none until ratings and page are switched over together.
import { ADJUSTED } from "../shared/formulas.ts";
import type { AdjustedEps, Split } from "../shared/types.ts";
import { adjustedOf, allAdjusted } from "./adjusted.ts";

/** `splits`: those of the prices they're shown with. */
export const adjustedShown = (symbol: string, splits: readonly Split[]): AdjustedEps | null => (ADJUSTED ? adjustedOf(symbol, splits) : null);

export const allAdjustedShown = (): ReadonlyMap<string, AdjustedEps> => (ADJUSTED ? allAdjusted() : new Map<string, AdjustedEps>());
