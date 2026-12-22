// The adjusted earnings that the page shows: none until ratings and page are switched over together.
import { ADJUSTED } from "../shared/formulas.ts";
import type { AdjustedEps } from "../shared/types.ts";
import { adjustedOf, allAdjusted } from "./adjusted.ts";

export const adjustedShown = (symbol: string): AdjustedEps | null => (ADJUSTED ? adjustedOf(symbol) : null);

export const allAdjustedShown = (): ReadonlyMap<string, AdjustedEps> => (ADJUSTED ? allAdjusted() : new Map<string, AdjustedEps>());
