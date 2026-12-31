// A short, quiet tint behind a price that has just changed: seen, but nothing moves.

const LASTS = 900;

/** Tints a price drawn anew if it's another one than was drawn last for the same stock. */
export function tintChanges() {
  let seen: { symbol: string; price: number } | null = null;
  return (on: HTMLElement | null, symbol: string, now: number | null) => {
    if (now === null) return;
    if (on && seen?.symbol === symbol) tint(on, seen.price, now);
    seen = { symbol, price: now };
  };
}

/** For a price that was `before`; without another one before there is nothing to see. */
export function tint(on: HTMLElement, before: number | null | undefined, now: number) {
  if (before == null || before === now || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const color = `color-mix(in srgb, var(${now > before ? "--up" : "--down"}) 22%, transparent)`;
  on.animate([{ backgroundColor: color }, { backgroundColor: "transparent" }], { duration: LASTS, easing: "ease-out" });
}
