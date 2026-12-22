// Which of the lines on a chart the pointer is on.

/** How near it has to be, in pixels. */
const NEAR = 5;

/** The nearest of these heights within reach; -1 for none. */
export function nearest(heights: readonly (number | null)[], y: number, reach = NEAR): number {
  let found = -1, least = reach;
  heights.forEach((at, i) => {
    const away = at === null ? Infinity : Math.abs(at - y);
    if (away <= least) [found, least] = [i, away];
  });
  return found;
}
