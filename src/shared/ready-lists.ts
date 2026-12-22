// Lists of rules that come with the app, for the Checklist: everything here can be changed by saving a screen of one's own.
import type { Rule } from "./measure-types.ts";

export interface ReadyList { id: string; name: string; rules: Rule[] }

export const READY_LISTS: readonly ReadyList[] = [
  { id: "ready:leader", name: "Leading growth stock", rules: [
    { measure: "combined", min: 90 }, { measure: "earnings", min: 80 }, { measure: "strength12", min: 80 },
    { measure: "industryRating", min: 60 }, { measure: "pressure", grades: ["A", "B"] }, { measure: "epsChange0", min: 25 },
    { measure: "salesChange0", min: 20 }, { measure: "offHigh", min: -15 }, { measure: "vsAverage", n: 50, unit: "d", min: 0 },
  ] },
  { id: "ready:growth", name: "Strong growth", rules: [
    { measure: "epsChange0", min: 25 }, { measure: "epsChange1", min: 25 }, { measure: "epsGrowth", min: 25 },
    { measure: "salesChange0", min: 20 }, { measure: "salesGrowth", min: 15 }, { measure: "returnOnEquity", min: 17 },
    { measure: "steadiness", max: 30 },
  ] },
  { id: "ready:trend", name: "Strong trend", rules: [
    { measure: "strength12", min: 80 }, { measure: "vsAverage", n: 50, unit: "d", min: 0 }, { measure: "vsAverage", n: 200, unit: "d", min: 0 },
    { measure: "longAverages", is: true }, { measure: "offHigh", min: -25 }, { measure: "aboveLow", min: 30 },
    { measure: "lineOffHigh", min: -5 }, { measure: "upDownVolume", min: 1 },
  ] },
];
