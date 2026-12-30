// The button over the chart that opens the menu of its lines, and what is chosen there. The menu itself is only loaded for that: line-menu.ts.
import { keptForm, READY, readIndicators, type Indicator } from "../shared/lines.ts";
import { loadLater } from "./build.ts";
import type { ChartColors } from "./chart-colours.ts";
import { el } from "./format.ts";
import { iconButton, setIcon } from "./icons.ts";
import { loadOthers } from "./indicators.ts";
import { own } from "./keep.ts";
import { opensUnder, putUnder } from "./menu.ts";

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
  const button = iconButton("indicators", "");
  const list = el("div", "", { class: "indicators", role: "dialog", "aria-label": "Indicators" });
  box.append(button, list);
  opensUnder(button, list);

  const complete = () => void loadOthers(chosen).then((came) => { if (came) changed(); }, () => setTimeout(complete, MINUTE));
  function show(next: Indicator[]) {
    chosen = next;
    setIcon(button, "indicators", `Indicators: ${chosen.length} on the chart`);
    button.classList.toggle("on", chosen.some(({ color }) => READY.every((ready) => ready.color !== color)));
    complete();
  }
  function choose(next: Indicator[]) {
    own.setItem(KEPT, JSON.stringify(keptForm(next)));
    show(next);
    changed();
  }
  let made: Promise<(at?: number) => void> | null = null;
  const fill = () => {
    if (!list.matches(":popover-open")) return;
    made ??= loadLater().then(({ makeLineMenu }) => makeLineMenu(list, {
      colors, now: () => chosen, choose, has: extras.has,
      switchExtra: (extra) => { extras.turn(extra); changed(); },
    }));
    made.then((show) => {
      show(wanted);
      wanted = undefined;
      putUnder(button, list);
    }, () => { made = null; });
  };
  list.addEventListener("toggle", fill);
  const again = () => {
    fill();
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
      list.showPopover();
    },
    /** The names of those that have a strip, from the top. */
    strips: () => chosen.filter(({ strip }) => strip).map(({ kind, color }) => `${kind}${color}`),
  };
}
export type Picker = ReturnType<typeof makeIndicatorPicker>;
