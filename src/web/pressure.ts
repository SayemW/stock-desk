import type { Bar } from "../shared/types.ts";
import { volumePressure } from "../shared/pressure.ts";
import { el } from "./format.ts";

export function showPressure(root: HTMLElement, bars: Bar[]) {
  const score = volumePressure(bars);
  const details = el("details");
  const label = score ? score.grade : "—";
  details.append(
    el("summary", "Buying and selling pressure · " + label),
    el("p", score
      ? `Through ${bars.at(-1)!.time}, the volume balance was ${score.percent.toFixed(2)}%.`
      : "Needs 51 daily closes and trading volume."),
    el("p", "Over 50 sessions, subtract volume on down days from volume on up days and divide by all volume. Days are measured against the previous close. This is an estimate based on daily prices and volume."),
    el("p", "A starts at +20%, B at +5%. C is between −5% and +5%. D starts at −5%, E at −20%."),
  );
  root.replaceChildren(details);
}
