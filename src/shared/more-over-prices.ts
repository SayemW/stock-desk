// The chart's further indicators over the prices: see more-indicators.ts.
import {
  ALMA, AccelerationBands, Alligator, CMO, ChandeKrollStop, ChandelierExit, DonchianChannels, GannHiLo, HMA, HTTrendline, IchimokuCloud, KAMA, LinearRegression, MAMA, PSAR,
  SuperSmoother, SuperTrend, TRIMA, VWAP, VWMA, WMA,
} from "trading-signals";
import { atr, ema, smoothed } from "./indicators.ts";
import { closes, map, one, run, several, type Lines, type Values } from "./more-help.ts";
import { sma } from "./series.ts";

export const AVERAGES = {
  wma: (bars, [n]) => one(run(new WMA(n!), closes(bars))),
  hma: (bars, [n]) => one(run(new HMA(n!), closes(bars))),
  dema(bars, [n]) {
    const first = ema(closes(bars), n!), second = ema(first, n!);
    return one(map(first, (v, i) => (second[i] == null ? null : 2 * v - second[i])));
  },
  tema(bars, [n]) {
    const first = ema(closes(bars), n!), second = ema(first, n!), third = ema(second, n!);
    return one(map(first, (v, i) => (third[i] == null ? null : 3 * (v - second[i]!) + third[i])));
  },
  trima: (bars, [n]) => one(run(new TRIMA(n!), closes(bars))),
  rma: (bars, [n]) => one(smoothed(closes(bars), n!, 1 / n!)),
  kama: (bars, [n]) => one(run(new KAMA(n!), closes(bars))),
  alma: (bars, [n]) => one(run(new ALMA(n!), closes(bars))),
  t3(bars, [n, by]) {
    const steps: Values[] = [closes(bars)], b = by!;
    while (steps.length < 7) steps.push(ema(steps.at(-1)!, n!));
    const [three, four, five, six] = steps.slice(3) as [Values, Values, Values, Values];
    return one(map(six, (v, i) => -(b ** 3) * v + 3 * (b * b + b ** 3) * five[i]! - (6 * b * b + 3 * (b + b ** 3)) * four[i]! + (1 + 3 * b + b ** 3 + 3 * b * b) * three[i]!));
  },
  // The library's own number is that of the bar to come.
  linear: (bars, [n]) => one(run(new LinearRegression(n!), closes(bars)).map((r) => r && r.prediction - r.slope)),
  vwma: (bars, [n]) => one(run(new VWMA(n!), [...bars])),
  vwap(bars, _, days) {
    let sum = new VWAP();
    return one(bars.map((b, i) => {
      if (days[i] !== days[i - 1]) sum = new VWAP();
      return sum.add(b);
    }));
  },
  zlema(bars, [n]) {
    const all = closes(bars), lag = Math.floor((n! - 1) / 2);
    return one(ema(all.map((v, i) => (i < lag ? null : 2 * v - all[i - lag]!)), n!));
  },
  vidya(bars, [n, over]) {
    const all = closes(bars), start = sma(all, over!);
    let last: number | null = null;
    return one(run(new CMO(over!), all).map((momentum, i) => {
      if (momentum === null) return null;
      last ??= start[i - 1]!;
      return (last += (2 / (n! + 1)) * (Math.abs(momentum) / 100) * (all[i]! - last));
    }));
  },
  mcginley(bars, [n]) {
    const all = closes(bars), start = sma(all, n!);
    let last: number | null = null;
    // After a large fall its step would be longer than the way to the price: it goes there at most.
    return one(all.map((v, i) => (last = last === null ? (start[i] ?? null) : last + (v - last) * Math.min(1, 1 / (n! * (v / last) ** 4)))));
  },
  superSmoother: (bars, [n]) => one(run(new SuperSmoother(n!), closes(bars))),
  // Its second line is worked out from zero up, and as far under the prices for the first bars. It begins where the trendline does.
  mama: (bars) => several(run(new MAMA(), closes(bars)).map((r, i) => (i < 63 ? null : r)), [["MAMA", (r) => r.mama, "main"], ["FAMA", (r) => r.fama, "side"]]),
  hilbert: (bars) => one(run(new HTTrendline(), closes(bars))),
  median(bars, [n]) {
    const all = closes(bars), sorted: number[] = [];
    /** Where the first stands that isn't under `value`. */
    const placeOf = (value: number) => {
      let from = 0, to = sorted.length;
      while (from < to) {
        const middle = (from + to) >> 1;
        if (sorted[middle]! < value) from = middle + 1;
        else to = middle;
      }
      return from;
    };
    return one(all.map((v, i) => {
      if (i >= n!) sorted.splice(placeOf(all[i - n!]!), 1);
      sorted.splice(placeOf(v), 0, v);
      return i < n! - 1 ? null : (sorted[(n! - 1) >> 1]! + sorted[n! >> 1]!) / 2;
    }));
  },
  forecast: (bars, [n]) => one(run(new LinearRegression(n!), closes(bars)).map((r) => r && r.prediction)),
} satisfies Record<string, Lines>;

export const CHANNELS = {
  keltner(bars, [n, by, over]) {
    const middle = ema(closes(bars), n!), range = atr(bars, over!), away = (side: number) => map(middle, (v, i) => (range[i] == null ? null : v + side * by! * range[i]));
    return [{ name: "Upper", values: away(1), as: "main" }, { name: "Middle", values: middle, as: "side" }, { name: "Lower", values: away(-1), as: "main" }];
  },
  donchian: (bars, [n]) =>
    several(run(new DonchianChannels(n!), [...bars]), [["Upper", (r) => r.upper, "main"], ["Middle", (r) => r.middle, "side"], ["Lower", (r) => r.lower, "main"]]),
  ichimoku: (bars, [conversion, base]) =>
    several(run(new IchimokuCloud({ conversionInterval: conversion!, baseInterval: base!, spanBInterval: base! }), [...bars]), [["Conversion", (r) => r.conversion, "main"], ["Base", (r) => r.base, "side"]]),
  supertrend: (bars, [interval, multiplier]) =>
    one(run(new SuperTrend({ interval: interval!, multiplier: multiplier! }), [...bars]).map((r) => r && r.supertrend)),
  sar: (bars, [step, most]) => one(run(new PSAR({ accelerationStep: step!, accelerationMax: most! }), [...bars]), "dots"),
  chandelier: (bars, [interval, multiplier]) =>
    several(run(new ChandelierExit({ interval: interval!, multiplier: multiplier! }), [...bars]), [["Long", (r) => r.long, "main"], ["Short", (r) => r.short, "side"]]),
  chandeKroll: (bars, [interval, multiplier, stopInterval]) =>
    several(run(new ChandeKrollStop({ interval: interval!, multiplier: multiplier!, stopInterval: stopInterval! }), [...bars]), [["Long", (r) => r.longStop, "main"], ["Short", (r) => r.shortStop, "side"]]),
  alligator: (bars) =>
    several(run(new Alligator(), [...bars]), [["Jaw", (r) => r.jaw, "side"], ["Teeth", (r) => r.teeth, "main"], ["Lips", (r) => r.lips, "side"]]),
  envelope(bars, [n, percent]) {
    const middle: Values = sma(closes(bars), n!), away = (side: number) => map(middle, (v) => v * (1 + (side * percent!) / 100));
    return [{ name: "Upper", values: away(1), as: "main" }, { name: "Middle", values: middle, as: "side" }, { name: "Lower", values: away(-1), as: "main" }];
  },
  acceleration: (bars, [n]) =>
    several(run(new AccelerationBands(n!, 4), [...bars]), [["Upper", (r) => r.upper, "main"], ["Middle", (r) => r.middle, "side"], ["Lower", (r) => r.lower, "main"]]),
  hilo: (bars, [highInterval, lowInterval]) => one(run(new GannHiLo({ highInterval: highInterval!, lowInterval: lowInterval! }), [...bars]).map((r) => r && r.line)),
} satisfies Record<string, Lines>;
