// A short, quiet tint behind a price that has just changed: seen, but nothing moves.

const LASTS = 900;

/** For a price that was `before`; without another one before there is nothing to see. */
export function tint(on: HTMLElement, before: number | null | undefined, now: number) {
  if (before == null || before === now || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const color = `color-mix(in srgb, var(${now > before ? "--up" : "--down"}) 22%, transparent)`;
  on.animate([{ backgroundColor: color }, { backgroundColor: "transparent" }], { duration: LASTS, easing: "ease-out" });
}
