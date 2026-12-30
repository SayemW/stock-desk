// The names and settings of the chart's further indicators, for the menu and its search. What works them out is in more-indicators.ts,
// loaded when one is put on: this file imports nothing of it.
import type { Input } from "./indicators.ts";

export interface MoreKind {
  name: string;
  short: string;
  /** The length of an average is its first. */
  inputs: Input[];
  /** Whether it has a scale, and so a strip, of its own. */
  pane: boolean;
  /** The ends of its scale, where it has any. */
  scale?: [low: number, high: number];
  /** Where it's usually called high and low, or its middle. */
  marks?: number[];
  /** Of an intraday chart, whose line begins anew each session. */
  only?: "day";
  /** What it needs beside high, low and close. A bar without it is passed over, and has no value. */
  needs?: "volume" | "open";
  /** Its decimals, "amount" for what is as large as a volume, or "three" for three digits wherever the point is. Without it, it's written as a price. */
  digits?: number | "amount" | "three";
  /** One more way to average: its only setting is the length, and it looks at nothing but `close`, so it can be of any other price. */
  average?: true;
  /** Other words it's looked for by, which only the search knows. */
  also?: string;
  /** What its settings say beside. */
  note?: string;
}

const length = (start: number, name = "Bars"): Input => ({ name, start, min: 2, max: 400, step: 1 });
const times = (start: number, name = "Times"): Input => ({ name, start, min: 0.1, max: 10, step: 0.1 });
const FAST_SLOW = [length(12, "Fast"), length(26, "Slow")];

type More = Omit<MoreKind, "name" | "short" | "inputs" | "pane">;
const over = (name: string, short: string, inputs: Input[], more: More = {}): MoreKind => ({ name, short, inputs, pane: false, ...more });
const average = (name: string, short: string, start: number, more: More = {}): MoreKind => over(name, short, [length(start)], { ...more, average: true, also: `moving ${more.also ?? ""}`.trim() });
const strip = (name: string, short: string, inputs: Input[], more: More = {}): MoreKind =>
  ({ name, short, inputs, pane: true, ...(more.scale && { digits: more.scale[1] === 1 ? 2 : 1 }), ...more });
/** With older bars it's another number. */
const SUM = { note: "Counted from the first bar that's loaded: only its direction says something." };

/** Over the prices. */
const OVER_PRICES = {
  wma: average("Weighted average", "WMA", 20),
  hma: average("Hull average", "HMA", 20),
  dema: average("Double exponential average", "DEMA", 20),
  tema: average("Triple exponential average", "TEMA", 20),
  trima: average("Triangular average", "TRIMA", 20),
  rma: average("Smoothed average (Wilder)", "RMA", 14, { also: "SMMA" }),
  kama: average("Kaufman's adaptive average", "KAMA", 10),
  alma: average("Arnaud Legoux average", "ALMA", 9),
  t3: over("T3 average", "T3", [length(5), { name: "Factor", start: 0.7, min: 0, max: 1, step: 0.1 }], { also: "moving Tillson" }),
  linear: average("Linear regression", "LinReg", 14, { also: "least squares LSMA" }),
  vwma: average("Volume-weighted average", "VWMA", 20, { needs: "volume" }),
  vwap: over("VWAP", "VWAP", [], { needs: "volume", only: "day", also: "volume-weighted average price" }),
  zlema: average("Zero-lag average", "ZLEMA", 20),
  vidya: over("Variable index dynamic average", "VIDYA", [length(12), length(9, "Momentum")], { also: "moving Chande" }),
  mcginley: average("McGinley dynamic", "McGinley", 14),
  superSmoother: average("Ehlers super smoother", "SuperSmoother", 10),
  mama: over("Ehlers adaptive average", "MAMA", [], { also: "moving" }),
  hilbert: over("Hilbert transform trendline", "Hilbert", []),
  median: average("Median", "Median", 20),
  forecast: over("Time series forecast", "Forecast", [length(14)], { also: "TSF linear regression" }),
  keltner: over("Keltner channels", "Keltner", [length(20), times(2), length(10, "Range")]),
  donchian: over("Donchian channels", "Donchian", [length(20)], { also: "price channel" }),
  ichimoku: over("Ichimoku lines", "Ichimoku", [length(9, "Conversion"), length(26, "Base")]),
  supertrend: over("Supertrend", "Supertrend", [length(10), times(3)], { also: "stop" }),
  sar: over("Parabolic SAR", "SAR", [{ name: "Step", start: 0.02, min: 0.01, max: 0.1, step: 0.01 }, { name: "Most", start: 0.2, min: 0.11, max: 1, step: 0.01 }], { also: "stop and reverse PSAR" }),
  chandelier: over("Chandelier exit", "Chandelier", [length(22), times(3)], { also: "stop" }),
  chandeKroll: over("Chande Kroll stop", "Chande Kroll", [length(10), times(1), length(9, "Stop")]),
  alligator: over("Alligator", "Alligator", []),
  envelope: over("Envelope", "Envelope", [length(20), times(2.5, "Percent")], { also: "moving average percent" }),
  acceleration: over("Acceleration bands", "Acceleration", [length(20)]),
  hilo: over("Gann high-low", "HiLo", [length(13, "Highs"), length(21, "Lows")]),
};

/** In strips of their own. */
const MOMENTUM = {
  stochastic: strip("Stochastic", "Stoch", [length(14), { ...length(3, "Smoothing"), min: 1 }, length(3, "Signal")], { scale: [0, 100], marks: [80, 20] }),
  stochRsi: strip("Stochastic RSI", "StochRSI", [length(14, "RSI"), length(14), length(3, "Smoothing"), length(3, "Signal")], { scale: [0, 100], marks: [80, 20] }),
  cci: strip("Commodity channel index", "CCI", [length(20)], { marks: [100, -100], digits: 1 }),
  williams: strip("Williams %R", "%R", [length(14)], { scale: [-100, 0], marks: [-20, -80] }),
  roc: strip("Rate of change, %", "ROC", [length(10)], { marks: [0], digits: 2, also: "momentum" }),
  momentum: strip("Momentum", "Mom", [length(10)], { marks: [0] }),
  ppo: strip("Percentage price oscillator", "PPO", [...FAST_SLOW, length(9, "Signal")], { marks: [0], digits: 2 }),
  cmo: strip("Chande momentum", "CMO", [length(14)], { scale: [-100, 100], marks: [50, -50] }),
  awesome: strip("Awesome oscillator", "AO", [length(5, "Fast"), length(34, "Slow")], { marks: [0] }),
  ultimate: strip("Ultimate oscillator", "UO", [length(7, "Short"), length(14, "Middle"), length(28, "Long")], { scale: [0, 100], marks: [70, 30] }),
  trix: strip("TRIX, %", "TRIX", [length(15)], { marks: [0], digits: 3 }),
  tsi: strip("True strength index", "TSI", [length(25, "Long"), length(13, "Short"), length(13, "Signal")], { marks: [0], digits: 1 }),
  coppock: strip("Coppock curve", "Coppock", [length(14, "Long"), length(11, "Short"), length(10, "Average")], { marks: [0], digits: 2 }),
  kst: strip("Know sure thing", "KST", [length(9, "Signal")], { marks: [0], digits: 2 }),
  pmo: strip("Price momentum oscillator", "PMO", [length(35, "First"), length(20, "Second"), length(10, "Signal")], { marks: [0], digits: 2 }),
  fisher: strip("Fisher transform", "Fisher", [length(9)], { marks: [0], digits: 2 }),
  vigor: strip("Relative vigor index", "RVGI", [length(10)], { marks: [0], needs: "open", digits: 2 }),
  balance: strip("Balance of power", "BOP", [], { scale: [-1, 1], marks: [0], needs: "open" }),
  accelerator: strip("Accelerator oscillator", "AC", [length(5, "Fast"), length(34, "Slow"), length(5, "Average")], { marks: [0] }),
  apo: strip("Absolute price oscillator", "APO", FAST_SLOW, { marks: [0], also: "PPO moving average" }),
  gravity: strip("Center of gravity", "COG", [length(10)], { digits: 3, also: "oscillator" }),
  detrended: strip("Detrended price", "DPO", [length(20)], { marks: [0], also: "oscillator" }),
  elderRay: strip("Elder ray, bulls and bears", "Elder ray", [length(13)], { marks: [0], also: "bull bear power" }),
  forecastOscillator: strip("Forecast oscillator, %", "FOSC", [length(14)], { marks: [0], digits: 2 }),
  intradayMomentum: strip("Intraday momentum index", "IMI", [length(14)], { scale: [0, 100], marks: [70, 30], needs: "open" }),
  slope: strip("Slope of the linear regression", "Slope", [length(14)], { marks: [0], digits: 3, also: "LSMA" }),
  qstick: strip("Qstick", "Qstick", [length(8)], { marks: [0], needs: "open", also: "Chande" }),
  schaff: strip("Schaff trend cycle", "STC", [length(23, "Fast"), length(50, "Slow"), length(10, "Cycle")], { scale: [0, 100], marks: [75, 25] }),
  psychological: strip("Psychological line", "PSY", [length(12)], { scale: [0, 100], marks: [75, 25], also: "PSL" }),
  kdj: strip("KDJ", "KDJ", [length(9), length(3, "Smoothing"), length(3, "Signal")], { marks: [80, 20], digits: 1 }),
  smi: strip("Stochastic momentum index", "SMI", [length(10), length(3, "Smoothing"), length(3, "Signal")], { scale: [-100, 100], marks: [40, -40] }),
  prettyGood: strip("Pretty good oscillator", "PGO", [length(14)], { marks: [3, -3], digits: 2 }),
  laguerre: strip("Laguerre RSI", "LRSI", [{ name: "Factor", start: 0.5, min: 0, max: 0.9, step: 0.1 }], { scale: [0, 100], marks: [80, 20] }),
  percentRank: strip("Percent rank", "Rank", [length(100)], { scale: [0, 100], marks: [80, 20] }),
  barStrength: strip("Close within the bar", "IBS", [], { scale: [0, 1], marks: [0.8, 0.2], also: "internal bar strength" }),
};

const TREND = {
  adx: strip("Average directional index", "ADX", [length(14)], { marks: [25], digits: 1, also: "DMI directional movement" }),
  aroon: strip("Aroon", "Aroon", [length(25)], { scale: [0, 100], marks: [70, 30] }),
  vortex: strip("Vortex indicator", "Vortex", [length(14)], { marks: [1], digits: 2 }),
  natr: strip("True range, % of the price", "NATR", [length(14)], { digits: 2, also: "ATR volatility normalized" }),
  bandwidth: strip("Width of the bands, %", "Band width", [length(20), times(2, "Deviations")], { digits: 2, also: "Bollinger volatility BBW" }),
  percentB: strip("Place within the bands (%B)", "%B", [length(20), times(2, "Deviations")], { marks: [1, 0], digits: 2, also: "Bollinger" }),
  adxr: strip("Average directional rating", "ADXR", [length(14)], { marks: [25], digits: 1, also: "ADX directional movement" }),
  aroonOscillator: strip("Aroon oscillator", "Aroon osc", [length(25)], { scale: [-100, 100], marks: [0] }),
  // Over 100 for the days after a large gap.
  choppiness: strip("Choppiness index", "CHOP", [length(14)], { digits: 1, marks: [61.8, 38.2], also: "trend sideways" }),
  efficiency: strip("Efficiency ratio", "ER", [length(10)], { scale: [0, 1], also: "Kaufman trend" }),
  verticalHorizontal: strip("Vertical horizontal filter", "VHF", [length(28)], { digits: 2, also: "trend" }),
  trendCorrelation: strip("Correlation with a straight trend", "CTI", [length(20)], { scale: [-1, 1], marks: [0.5, -0.5], also: "indicator" }),
  trueRange: strip("True range of each bar", "TR", [], { also: "ATR volatility" }),
  deviation: strip("Standard deviation", "StdDev", [length(20)], { also: "volatility" }),
  averageDeviation: strip("Average deviation", "AvgDev", [length(20)], { also: "mean absolute deviation volatility" }),
  zScore: strip("Deviations from the average", "Z-score", [length(20)], { marks: [2, -2], digits: 2, also: "standard" }),
  chaikinVolatility: strip("Chaikin volatility, %", "Chaikin vol", [length(10)], { marks: [0], digits: 2 }),
  mass: strip("Mass index", "Mass", [length(25)], { marks: [27, 26.5], digits: 2 }),
  relativeVolatility: strip("Relative volatility index", "RVI", [length(14), length(10, "Deviation")], { scale: [0, 100], marks: [60, 40] }),
  ulcer: strip("Ulcer index", "Ulcer", [length(14)], { digits: 2, also: "volatility drawdown" }),
};

const VOLUME = {
  obv: strip("On-balance volume", "OBV", [], { needs: "volume", ...SUM, digits: "amount" }),
  adl: strip("Accumulation/distribution line", "Accumulation/distribution line", [], { needs: "volume", ...SUM, digits: "amount", also: "ADL" }),
  chaikin: strip("Chaikin oscillator", "Chaikin", [length(3, "Fast"), length(10, "Slow")], { marks: [0], needs: "volume", digits: "amount" }),
  cmf: strip("Chaikin money flow", "CMF", [length(20)], { marks: [0], needs: "volume", digits: 2 }),
  mfi: strip("Money flow index", "MFI", [length(14)], { scale: [0, 100], marks: [80, 20], needs: "volume" }),
  force: strip("Force index", "Force", [length(13)], { marks: [0], needs: "volume", digits: "amount", also: "Elder" }),
  pvo: strip("Percentage volume oscillator", "PVO", FAST_SLOW, { marks: [0], needs: "volume", digits: 2 }),
  pvt: strip("Price and volume trend", "PVT", [], { needs: "volume", ...SUM, digits: "amount", also: "VPT" }),
  nvi: strip("Negative volume index", "NVI", [], { needs: "volume", ...SUM, digits: 2 }),
  pvi: strip("Positive volume index", "PVI", [], { needs: "volume", ...SUM, digits: 2 }),
  klinger: strip("Klinger oscillator", "Klinger", [length(34, "Fast"), length(55, "Slow"), length(13, "Signal")], { marks: [0], needs: "volume", digits: "amount" }),
  easeOfMovement: strip("Ease of movement", "EOM", [length(14)], { marks: [0], needs: "volume", digits: "three" }),
  facilitation: strip("Market facilitation index", "MFI (Williams)", [], { needs: "volume", digits: "three", note: "How many dollars the price went for each million shares.", also: "BW" }),
  relativeVolume: strip("Relative volume", "RVOL", [length(20)], { marks: [1], needs: "volume", digits: 2, also: "average" }),
  volumeRoc: strip("Rate of change of the volume, %", "VROC", [length(10)], { marks: [0], needs: "volume", digits: 2 }),
  // Without the volume, though its name has it from there.
  williamsAd: strip("Williams' accumulation/distribution", "Williams' accumulation/distribution", [], { ...SUM, also: "line WAD" }),
};

export const MORE_KINDS = { ...OVER_PRICES, ...MOMENTUM, ...TREND, ...VOLUME };
export type MoreName = keyof typeof MORE_KINDS;
