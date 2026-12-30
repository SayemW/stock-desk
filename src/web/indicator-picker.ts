// The button over the chart that opens the menu of its lines, and what is chosen there. The menu itself is only loaded for that: line-menu.ts.
import { keptForm, READY, readIndicators, type Indicator } from "../shared/lines.ts";
import type { ChartColors } from "./chart-colours.ts";
import { setIcon } from "./icons.ts";
import { loadOthers } from "./indicators.ts";
import { own } from "./keep.ts";
import { lateMenu } from "./late-menu.ts";

/** A page from before this list only knows the old one, and would cut the new one short: so that has a key of its own, and the old is only read. */
const KEPT = "chart-lines", OLD = "indicators", KEPT_EXTRAS = "chart-extras";
const MINUTE = 60_000;

/** What the chart can also write or draw, by name. `heard` is called when it was switched elsewhere. */
function makeExtras(heard: () => void) {
  let on = own.getItem(KEPT_EXTRAS) ?? "";
  const has = (extra: string) => on.split(" ").includes(extra);
  own.on(KEPT_EXTRAS, (value) => {
    on = value ?? "";
    heard();
  });
  return {
    has,
    turn(extra: string) {
      on = has(extra) ? on.split(" ").filter((one) => one !== extra).join(" ") : `${on} ${extra}`.trim();
      own.setItem(KEPT_EXTRAS, on);
    },
  };
}

/** `changed` is called after every change. The choice stays for the next visit. */
export function makeIndicatorPicker(box: HTMLElement, colors: ChartColors, changed: () => void) {
  const kept = () => readIndicators(own.getItem(KEPT) ?? own.getItem(OLD));
  let chosen = kept(), wanted: number | undefined;
  const complete = () => void loadOthers(chosen).then((came) => { if (came) changed(); }, () => {
    // Some of them may be there.
    changed();
    setTimeout(complete, MINUTE);
  });
  function show(next: Indicator[]) {
    chosen = next;
    setIcon(menu.button, "indicators", `Indicators: ${chosen.length} on the chart`);
    menu.button.classList.toggle("on", chosen.some(({ color }) => READY.every((ready) => ready.color !== color)));
    complete();
  }
  function choose(next: Indicator[]) {
    own.setItem(KEPT, JSON.stringify(keptForm(next)));
    show(next);
    changed();
  }
  let fill: ((at?: number) => void) | undefined;
  const menu = lateMenu(box, "indicators", { title: "", name: "Indicators" }, ({ makeLineMenu }, list) => {
    fill ??= makeLineMenu(list, { colors, now: () => chosen, choose, has: extras.has, switchExtra: (extra) => { extras.turn(extra); changed(); } });
    fill(wanted);
    wanted = undefined;
  });
  const again = () => {
    menu.again();
    changed();
  }, extras = makeExtras(again);
  show(chosen);
  // What comes from elsewhere is only shown: written back, it would be news again.
  for (const key of [KEPT, OLD]) own.on(key, () => {
    show(kept());
    again();
  });
  return {
    now: () => chosen,
    has: extras.has,
    /** All of them at once, in place of those there are. */
    choose,
    /** Opens the settings of one. */
    open(at: Indicator) {
      wanted = at.color;
      menu.box.showPopover();
    },
    /** The names of those that have a strip, from the top. */
    strips: () => chosen.filter(({ strip }) => strip).map(({ kind, color }) => `${kind}${color}`),
  };
}
export type Picker = ReturnType<typeof makeIndicatorPicker>;
