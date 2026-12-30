// How a file keeps a number that the page shows with fewer digits.

/** As the page writes it: a percentage with one decimal, from 100 on in most places with none; others with two. */
const percentText = (size: number) => size.toFixed(1) + (size >= 100 ? ` ${size.toFixed(0)}` : "");
const plainText = (size: number) => size.toFixed(2);

/**
 * `value` with so many decimals, and still the same on the page. Rounded twice, 12.2496 would become 12.25 and then 12.3,
 * where it's 12.2: then the next number on the side of `value` is kept, 12.24.
 */
function kept(value: number, decimals: number, text: (size: number) => string): number {
  const size = Math.abs(value), near = Number(size.toFixed(decimals)), step = 10 ** -decimals;
  const right = text(near) === text(size) ? near : Number((near + (size < near ? -step : step)).toFixed(decimals));
  return value < 0 ? -right : right;
}

export const percentKept = (value: number): number => kept(value, 2, percentText);
export const plainKept = (value: number): number => kept(value, 3, plainText);
