// What a rule can say a stock is in: one's lists, the flagged stocks, the reports and the other screens.
// Their names are those of the two pickers over the table, which know them all.
import { COLORS } from "./flags.ts";

/** By heading: what a rule keeps, as in `Rule.of`, and its name. */
export type Sources = [heading: string, items: [of: string, name: string][]][];

const optionsOf = (selector: string, kind: string) =>
  [...document.querySelectorAll<HTMLOptionElement>(selector)].filter((o) => o.value).map((o): [string, string] => [`${kind}:${o.value}`, o.text]);

function sources(): Sources {
  return [
    ["Lists", [...optionsOf("#lists > option", "list"), ["flags:any", "All flagged stocks"], ...COLORS.map(([name], i): [string, string] => [`flags:${i + 1}`, `Flag ${i + 1} ${name}`])]],
    ["Reports", optionsOf("#reports > option:not([data-as-list], [data-groups], [data-stocks-of])", "report")],
    ["Screens", optionsOf("#reports > optgroup > option", "screen")],
  ];
}

/** All but one screen: it can't be in itself. */
export const sourcesBut = (screen: string): Sources => sources().map(([heading, items]) => [heading, items.filter(([of]) => of !== `screen:${screen}`)]);

/** Null for a list, report or screen that isn't there any more. */
export const nameOf = (of: string): string | null => sources().flatMap(([, items]) => items).find(([one]) => one === of)?.[1] ?? null;
