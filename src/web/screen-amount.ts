const factors = { K: 3, M: 6, B: 9, T: 12 };

/** Expand the decimal as a string first so an inclusive cutoff like 1.001B stays exact. */
export function parseAmount(text: string) {
  const match = /^\$?([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([KMBT]?)$/i.exec(text.trim());
  if (!match) return NaN;
  const suffix = match[2].toUpperCase() as keyof typeof factors;
  return Number(match[1] + "e" + (factors[suffix] ?? 0));
}

export function shortAmount(amount: number) {
  for (const [suffix, power] of Object.entries(factors).reverse()) {
    const scaled = amount / 10 ** power;
    if (Math.abs(scaled) >= 1 && parseAmount(scaled + suffix) === amount) return scaled + suffix;
  }
  return String(amount);
}
