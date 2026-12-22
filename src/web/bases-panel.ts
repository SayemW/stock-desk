// The Bases panel: the current base and the one before it, in figures.
import { currentBase, findBases, isLight, STOP, type Base } from "../shared/bases.ts";
import { el, price, signed } from "./format.ts";
import type { Panel } from "./panels.ts";

/** A base as lines of label and value. `close` is the stock's last price. */
export function baseFacts(base: Base, close: number): [string, string][] {
  const volume = base.volumeRatio;
  return [
    ["Type", base.type[0]!.toUpperCase() + base.type.slice(1)],
    ["Status", base.status === "failed" ? `Failed: closed ${STOP * 100}% under the buy point` : base.status === "forming" ? "Forming" : "Broken out"],
    ["Buy point", price(base.pivot)],
    ["Price from it", signed(((close - base.pivot) / base.pivot) * 100)],
    ["Stage", String(base.stage)],
    ["Length", `${base.weeks} weeks`],
    ["Depth", `${base.depth.toFixed(0)}%`],
    ["Started", base.start],
    ["Breakout day", base.status === "forming" ? "Not yet" : base.end],
    ...(base.status === "forming" || volume === null
      ? []
      : [["Breakout volume", `${volume.toFixed(1)}× average${isLight(volume) ? " (light)" : ""}`] as [string, string]]),
  ];
}

function section(title: string, base: Base, close: number): HTMLElement[] {
  const list = el("dl");
  for (const [label, value] of baseFacts(base, close)) list.append(el("dt", label), el("dd", value));
  return [el("h3", title), list];
}

export const basesPanel: Panel = {
  id: "bases",
  title: "Bases",
  render(root, { history, error }) {
    if (!history) return root.append(el("p", error ?? "Getting prices…"));
    const bars = history.bars;
    const bases = findBases(bars);
    const latest = bases.at(-1);
    if (!latest) return root.append(el("p", "No base found in this stock's prices."));
    const close = bars.at(-1)!.close;
    const previous = bases.at(-2);
    root.append(
      ...section(currentBase(bases, bars) ? "Current base" : "Last base (none current)", latest, close),
      ...(previous ? section("The one before", previous, close) : []),
      el("p", "Found in daily prices by our own rules. A guide to where to look, not advice."),
    );
  },
};
