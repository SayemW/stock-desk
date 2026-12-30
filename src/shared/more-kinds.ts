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
  /** Counted from the first bar there is: with older bars it's another number, and only its direction says something. */
  sum?: true;
}

const length = (start: number, name = "Bars"): Input => ({ name, start, min: 2, max: 400, step: 1 });
const times = (start: number, name = "Times"): Input => ({ name, start, min: 0.1, max: 10, step: 0.1 });
const FAST_SLOW = [length(12, "Fast"), length(26, "Slow")];

type More = Omit<MoreKind, "name" | "short" | "inputs" | "pane">;
const over = (name: string, short: string, inputs: Input[], more: More = {}): MoreKind => ({ name, short, inputs, pane: false, ...more });
const strip = (name: string, short: string, inputs: Input[], more: More = {}): MoreKind => ({ name, short, inputs, pane: true, ...more });

/** Over the prices. */
const OVER_PRICES = {
  wma: over("Weighted average", "WMA", [length(20)]),
  hma: over("Hull average", "HMA", [length(20)]),
  dema: over("Double exponential average", "DEMA", [length(20)]),
  tema: over("Triple exponential average", "TEMA", [length(20)]),
  trima: over("Triangular average", "TRIMA", [length(20)]),
  rma: over("Smoothed average (Wilder)", "RMA", [length(14)]),
  kama: over("Kaufman's adaptive average", "KAMA", [length(10)]),
  alma: over("Arnaud Legoux average", "ALMA", [length(9)]),
  t3: over("T3 average", "T3", [length(5), { name: "Factor", start: 0.7, min: 0, max: 1, step: 0.1 }]),
  linear: over("Linear regression", "LinReg", [length(14)]),
  vwma: over("Volume-weighted average", "VWMA", [length(20)], { needs: "volume" }),
  vwap: over("VWAP", "VWAP", [], { needs: "volume", only: "day" }),
  zlema: over("Zero-lag average", "ZLEMA", [length(20)]),
  vidya: over("Variable index dynamic average", "VIDYA", [length(12), length(9, "Momentum")]),
  mcginley: over("McGinley dynamic", "McGinley", [length(14)]),
  superSmoother: over("Ehlers super smoother", "SuperSmoother", [length(10)]),
  mama: over("Ehlers adaptive average", "MAMA", []),
  hilbert: over("Hilbert transform trendline", "Hilbert", []),
  median: over("Median", "Median", [length(20)]),
  forecast: over("Time series forecast", "Forecast", [length(14)]),
  keltner: over("Keltner channels", "Keltner", [length(20), times(2), length(10, "Range")]),
  donchian: over("Donchian channels", "Donchian", [length(20)]),
  ichimoku: over("Ichimoku lines", "Ichimoku", [length(9, "Conversion"), length(26, "Base")]),
  supertrend: over("Supertrend", "Supertrend", [length(10), times(3)]),
  sar: over("Parabolic SAR", "SAR", [{ name: "Step", start: 0.02, min: 0.01, max: 0.1, step: 0.01 }, { name: "Most", start: 0.2, min: 0.11, max: 1, step: 0.01 }]),
  chandelier: over("Chandelier exit", "Chandelier", [length(22), times(3)]),
  chandeKroll: over("Chande Kroll stop", "Chande Kroll", [length(10), times(1), length(9, "Stop")]),
  alligator: over("Alligator", "Alligator", []),
  envelope: over("Envelope", "Envelope", [length(20), times(2.5, "Percent")]),
  acceleration: over("Acceleration bands", "Acceleration", [length(20)]),
  hilo: over("Gann high-low", "HiLo", [length(13, "Highs"), length(21, "Lows")]),
};

/** In strips of their own. */
const MOMENTUM = {
  stochastic: strip("Stochastic", "Stoch", [length(14), { ...length(3, "Smoothing"), min: 1 }, length(3, "Signal")], { scale: [0, 100], marks: [80, 20] }),
  stochRsi: strip("Stochastic RSI", "StochRSI", [length(14, "RSI"), length(14), length(3, "Smoothing"), length(3, "Signal")], { scale: [0, 100], marks: [80, 20] }),
  cci: strip("Commodity channel index", "CCI", [length(20)], { marks: [100, -100] }),
  williams: strip("Williams %R", "%R", [length(14)], { scale: [-100, 0], marks: [-20, -80] }),
  roc: strip("Rate of change, %", "ROC", [length(10)], { marks: [0] }),
  momentum: strip("Momentum", "Mom", [length(10)], { marks: [0] }),
  ppo: strip("Percentage price oscillator", "PPO", [...FAST_SLOW, length(9, "Signal")], { marks: [0] }),
  cmo: strip("Chande momentum", "CMO", [length(14)], { scale: [-100, 100], marks: [50, -50] }),
  awesome: strip("Awesome oscillator", "AO", [length(5, "Fast"), length(34, "Slow")], { marks: [0] }),
  ultimate: strip("Ultimate oscillator", "UO", [length(7, "Short"), length(14, "Middle"), length(28, "Long")], { scale: [0, 100], marks: [70, 30] }),
  trix: strip("TRIX, %", "TRIX", [length(15)], { marks: [0] }),
  tsi: strip("True strength index", "TSI", [length(25, "Long"), length(13, "Short"), length(13, "Signal")], { marks: [0] }),
  coppock: strip("Coppock curve", "Coppock", [length(14, "Long"), length(11, "Short"), length(10, "Average")], { marks: [0] }),
  kst: strip("Know sure thing", "KST", [length(9, "Signal")], { marks: [0] }),
  pmo: strip("Price momentum oscillator", "PMO", [length(35, "First"), length(20, "Second"), length(10, "Signal")], { marks: [0] }),
  fisher: strip("Fisher transform", "Fisher", [length(9)], { marks: [0] }),
  vigor: strip("Relative vigor index", "RVGI", [length(10)], { marks: [0], needs: "open" }),
  balance: strip("Balance of power", "BOP", [], { scale: [-1, 1], marks: [0], needs: "open" }),
  accelerator: strip("Accelerator oscillator", "AC", [length(5, "Fast"), length(34, "Slow"), length(5, "Average")], { marks: [0] }),
  apo: strip("Absolute price oscillator", "APO", FAST_SLOW, { marks: [0] }),
  gravity: strip("Center of gravity", "COG", [length(10)]),
  detrended: strip("Detrended price", "DPO", [length(20)], { marks: [0] }),
  elderRay: strip("Elder ray, bulls and bears", "Elder ray", [length(13)], { marks: [0] }),
  forecastOscillator: strip("Forecast oscillator, %", "FOSC", [length(14)], { marks: [0] }),
  intradayMomentum: strip("Intraday momentum index", "IMI", [length(14)], { scale: [0, 100], marks: [70, 30], needs: "open" }),
  slope: strip("Slope of the linear regression", "Slope", [length(14)], { marks: [0] }),
  qstick: strip("Qstick", "Qstick", [length(8)], { marks: [0], needs: "open" }),
  schaff: strip("Schaff trend cycle", "STC", [length(23, "Fast"), length(50, "Slow"), length(10, "Cycle")], { scale: [0, 100], marks: [75, 25] }),
  psychological: strip("Psychological line", "PSY", [length(12)], { scale: [0, 100], marks: [75, 25] }),
  kdj: strip("KDJ", "KDJ", [length(9), length(3, "Smoothing"), length(3, "Signal")], { marks: [80, 20] }),
  smi: strip("Stochastic momentum index", "SMI", [length(10), length(3, "Smoothing"), length(3, "Signal")], { scale: [-100, 100], marks: [40, -40] }),
  prettyGood: strip("Pretty good oscillator", "PGO", [length(14)], { marks: [3, -3] }),
  laguerre: strip("Laguerre RSI", "LRSI", [{ name: "Factor", start: 0.5, min: 0, max: 0.9, step: 0.1 }], { scale: [0, 100], marks: [80, 20] }),
  percentRank: strip("Percent rank", "Rank", [length(100)], { scale: [0, 100], marks: [80, 20] }),
  barStrength: strip("Close within the bar", "IBS", [], { scale: [0, 1], marks: [0.8, 0.2] }),
};

const TREND = {
  adx: strip("Average directional index", "ADX", [length(14)], { marks: [25] }),
  aroon: strip("Aroon", "Aroon", [length(25)], { scale: [0, 100], marks: [70, 30] }),
  vortex: strip("Vortex indicator", "Vortex", [length(14)], { marks: [1] }),
  natr: strip("True range, % of the price", "NATR", [length(14)]),
  bandwidth: strip("Width of the bands, %", "Band width", [length(20), times(2, "Deviations")]),
  percentB: strip("Place within the bands (%B)", "%B", [length(20), times(2, "Deviations")], { marks: [1, 0] }),
  adxr: strip("Average directional rating", "ADXR", [length(14)], { marks: [25] }),
  aroonOscillator: strip("Aroon oscillator", "Aroon osc", [length(25)], { scale: [-100, 100], marks: [0] }),
  choppiness: strip("Choppiness index", "CHOP", [length(14)], { scale: [0, 100], marks: [61.8, 38.2] }),
  efficiency: strip("Efficiency ratio", "ER", [length(10)], { scale: [0, 1] }),
  verticalHorizontal: strip("Vertical horizontal filter", "VHF", [length(28)]),
  trendCorrelation: strip("Correlation with a straight trend", "CTI", [length(20)], { scale: [-1, 1], marks: [0.5, -0.5] }),
  trueRange: strip("True range of each bar", "TR", []),
  deviation: strip("Standard deviation", "StdDev", [length(20)]),
  averageDeviation: strip("Average deviation", "AvgDev", [length(20)]),
  zScore: strip("Deviations from the average", "Z-score", [length(20)], { marks: [2, -2] }),
  chaikinVolatility: strip("Chaikin volatility, %", "Chaikin vol", [length(10)], { marks: [0] }),
  mass: strip("Mass index", "Mass", [length(25)], { marks: [27, 26.5] }),
  relativeVolatility: strip("Relative volatility index", "RVI", [length(14), length(10, "Deviation")], { scale: [0, 100], marks: [60, 40] }),
  ulcer: strip("Ulcer index", "Ulcer", [length(14)]),
};

const VOLUME = {
  obv: strip("On-balance volume", "OBV", [], { needs: "volume", sum: true }),
  adl: strip("Accumulation/distribution line", "Accumulation/distribution line", [], { needs: "volume", sum: true }),
  chaikin: strip("Chaikin oscillator", "Chaikin", [length(3, "Fast"), length(10, "Slow")], { marks: [0], needs: "volume" }),
  cmf: strip("Chaikin money flow", "CMF", [length(20)], { marks: [0], needs: "volume" }),
  mfi: strip("Money flow index", "MFI", [length(14)], { scale: [0, 100], marks: [80, 20], needs: "volume" }),
  force: strip("Force index", "Force", [length(13)], { marks: [0], needs: "volume" }),
  pvo: strip("Percentage volume oscillator", "PVO", FAST_SLOW, { marks: [0], needs: "volume" }),
  pvt: strip("Price and volume trend", "PVT", [], { needs: "volume", sum: true }),
  nvi: strip("Negative volume index", "NVI", [], { needs: "volume", sum: true }),
  pvi: strip("Positive volume index", "PVI", [], { needs: "volume", sum: true }),
  klinger: strip("Klinger oscillator", "Klinger", [length(34, "Fast"), length(55, "Slow"), length(13, "Signal")], { marks: [0], needs: "volume" }),
  easeOfMovement: strip("Ease of movement", "EOM", [length(14)], { marks: [0], needs: "volume" }),
  facilitation: strip("Market facilitation index", "MFI (Williams)", [], { needs: "volume" }),
  relativeVolume: strip("Relative volume", "RVOL", [length(20)], { marks: [1], needs: "volume" }),
  volumeRoc: strip("Rate of change of the volume, %", "VROC", [length(10)], { marks: [0], needs: "volume" }),
  // Without the volume, though its name has it from there.
  williamsAd: strip("Williams' accumulation/distribution", "Williams' accumulation/distribution", [], { sum: true }),
};

export const MORE_KINDS = { ...OVER_PRICES, ...MOMENTUM, ...TREND, ...VOLUME };
export type MoreName = keyof typeof MORE_KINDS;
