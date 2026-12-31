// The parts of the page that are about patterns, none while those are switched off.
import { PATTERNS } from "../shared/patterns.ts";
import { later, type Panel } from "./panels.ts";

export const patternPanels: Panel[] = PATTERNS ? [later({ id: "bases", title: "Bases" }, (all) => all.basesPanel)] : [];
export const patternReports: [id: string, name: string][] = PATTERNS ? [["near-buy-point", "Near a buy point"], ["breaking-out", "Breaking out today"]] : [];

/** Puts the reports before the others. */
export function offerPatternReports(picker: HTMLSelectElement) {
  picker.querySelector('[value="new-highs"]')!.before(...patternReports.map(([id, name]) => new Option(name, id)));
}
