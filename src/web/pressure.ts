import type { Bar } from "../shared/types.ts";
import { SESSIONS, volumePressure } from "../shared/pressure.ts";
import { el } from "./format.ts";

export function showPressure(root: HTMLElement, bars: Bar[]) {
  const score = volumePressure(bars);
  const details = el("details");
  const label = score ? score.grade : "—";
  details.append(
    el("summary", "Buying and selling pressure · " + label),
    el("p", score
      ? `Through ${bars.at(-1)!.time}, the score was ${score.percent > 0 ? "+" : ""}${score.percent.toFixed(1)} on a scale from −100 to +100.`
      : `Needs ${SESSIONS + 1} days of prices and volume.`),
    el("p", `Each of the last ${SESSIONS} sessions (about 13 weeks) is scored half on where the close sits between the day's low and high, and half on how far it moved from the close before, compared with the stock's usual daily move. Days with more volume count for more, but none for more than twice the median day.`),
    el("p", "A starts at +8, B at +3. C is between −3 and +3. D starts at −3, E at −8. It's an estimate from daily bars: it can't see who bought or sold, and in our tests it did not predict later returns."),
  );
  root.replaceChildren(details);
}
