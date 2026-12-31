// The chart's further indicators in strips of their own: see more-indicators.ts.
import {
  AD, ADOSC, AO, Aroon, BOP, BollingerBands, CCI, CFO, CMF, CMO, CoppockCurve, DPO, EMV, FisherTransform, IMI, KST, KVO, LaguerreRSI, LinearRegression, MAD,
  MFI, MOM, MarketFacilitationIndex, NVI, OBV, PMO, PSL, PVI, PVT, PercentB, Qstick, ROC, RelativeVigorIndex, RelativeVolatilityIndex, STC,
  StochasticOscillator, UltimateOscillator, VHF, VROC, VortexIndicator, WAD, WilliamsR, ZScore,
} from "trading-signals";
import { atr, ema, rsi, smoothed } from "./indicators.ts";
import { closes, directions, less, map, mean, one, percentApart, ranges, run, several, volumes, windows, type Lines, type Values } from "./more-help.ts";
import { sma } from "./series.ts";
import type { Bar } from "./types.ts";

const awesome: Lines = (bars, [fast, slow]) => one(run(new AO(Math.min(fast!, slow!), Math.max(fast!, slow!)), [...bars]), "columns");

const edges = (bars: Bar[]) => [Math.min(...bars.map((b) => b.low)), Math.max(...bars.map((b) => b.high))] as const;

export const MOMENTUM = {
  stochastic: (bars, [kPeriod, kSlowingPeriod, dPeriod]) =>
    several(run(new StochasticOscillator({ kPeriod: kPeriod!, kSlowingPeriod: kSlowingPeriod!, dPeriod: dPeriod! }), [...bars]), [["%K", (r) => r.stochK, "main"], ["%D", (r) => r.stochD, "side"]]),
  stochRsi(bars, [of, n, k, d]) {
    const strength = rsi(closes(bars), of!), place = map(strength, (v, i) => {
      const window = strength.slice(Math.max(0, i - n! + 1), i + 1), low = Math.min(...window as number[]), high = Math.max(...window as number[]);
      return window.length < n! || window.includes(null) ? null : high > low ? (100 * (v - low)) / (high - low) : 0;
    }), smooth = mean(place, k!);
    return [{ name: "%K", values: smooth, as: "main" }, { name: "%D", values: mean(smooth, d!), as: "side" }];
  },
  cci: (bars, [n]) => one(run(new CCI(n!), [...bars])),
  williams: (bars, [n]) => one(run(new WilliamsR(n!), [...bars])),
  roc: (bars, [n]) => one(map(run(new ROC(n!), closes(bars)), (v) => 100 * v)),
  momentum: (bars, [n]) => one(run(new MOM(n!), closes(bars))),
  ppo(bars, [fast, slow, n]) {
    const line = percentApart(bars, fast!, slow!), signal = ema(line, n!);
    return [{ name: "Difference", values: less(line, signal), as: "columns" }, { name: "PPO", values: line, as: "main" }, { name: "Signal", values: signal, as: "side" }];
  },
  cmo: (bars, [n]) => one(run(new CMO(n!), closes(bars))),
  awesome,
  ultimate: (bars, periods) => {
    const [short, middle, long] = [...periods].sort((a, b) => a - b);
    return one(run(new UltimateOscillator({ shortPeriod: short!, mediumPeriod: middle!, longPeriod: long! }), [...bars]));
  },
  trix(bars, [n]) {
    const smooth = ema(ema(ema(closes(bars), n!), n!), n!);
    return one(map(smooth, (v, i) => (smooth[i - 1] ? 100 * (v / smooth[i - 1]! - 1) : null)));
  },
  tsi(bars, [long, short, n]) {
    const moves = bars.map((b, i) => (i ? b.close - bars[i - 1]!.close : null)), twice = (values: Values) => ema(ema(values, long!), short!);
    const size = twice(map(moves, Math.abs)), line = map(twice(moves), (v, i) => (size[i] ? (100 * v) / size[i] : 0));
    return [{ name: "TSI", values: line, as: "main" }, { name: "Signal", values: ema(line, n!), as: "side" }];
  },
  coppock: (bars, [long, short, n]) =>
    one(run(new CoppockCurve({ longRocInterval: long!, shortRocInterval: short!, wmaInterval: n! }), closes(bars))),
  kst(bars, [n]) {
    const line = run(new KST(), closes(bars));
    return [{ name: "KST", values: line, as: "main" }, { name: "Signal", values: mean(line, n!), as: "side" }];
  },
  pmo: (bars, [first, second, n]) =>
    several(run(new PMO({ smoothing1: first!, smoothing2: second!, signalInterval: n! }), closes(bars)), [["PMO", (r) => r.pmo, "main"], ["Signal", (r) => r.signal, "side"]]),
  fisher: (bars, [n]) => one(run(new FisherTransform(n!), [...bars])),
  vigor: (bars, [n]) =>
    several(run(new RelativeVigorIndex(n!), [...bars]), [["RVGI", (r) => r.rvgi, "main"], ["Signal", (r) => r.signal, "side"]]),
  balance: (bars) => one(run(new BOP(), [...bars])),
  accelerator(bars, [fast, slow, n], days) {
    const line = awesome(bars, [fast!, slow!], days)[0]!.values;
    return one(less(line, mean(line, n!)), "columns");
  },
  apo(bars, [fast, slow]) {
    const all = closes(bars);
    return one(less(ema(all, Math.min(fast!, slow!)), ema(all, Math.max(fast!, slow!))));
  },
  gravity: (bars, [n]) => one(windows(closes(bars), n!, (last) => -last.reduce((sum, v, i) => sum + v * (n! - i), 0) / last.reduce((sum, v) => sum + v, 0))),
  detrended: (bars, [n]) => one(run(new DPO(n!), closes(bars))),
  elderRay(bars, [n]) {
    const middle = ema(closes(bars), n!);
    return [{ name: "Bulls", values: map(middle, (v, i) => bars[i]!.high - v), as: "main" }, { name: "Bears", values: map(middle, (v, i) => bars[i]!.low - v), as: "side" }];
  },
  forecastOscillator: (bars, [n]) => one(run(new CFO(n!), closes(bars))),
  intradayMomentum: (bars, [n]) => one(run(new IMI(n!), [...bars])),
  slope: (bars, [n]) => one(run(new LinearRegression(n!), closes(bars)).map((r) => r && r.slope)),
  qstick: (bars, [n]) => one(run(new Qstick(n!), [...bars])),
  schaff: (bars, [fast, slow, cycleInterval]) =>
    one(run(new STC({ fastInterval: Math.min(fast!, slow!), slowInterval: Math.max(fast!, slow!), cycleInterval: cycleInterval! }), closes(bars))),
  psychological: (bars, [interval]) => one(run(new PSL({ interval: interval! }), closes(bars))),
  kdj(bars, [n, smooth, signal]) {
    const place = windows(bars, n!, (last) => {
      const [low, high] = edges(last);
      return high > low ? (100 * (last.at(-1)!.close - low)) / (high - low) : 0;
    });
    const k = smoothed(place, smooth!, 1 / smooth!), d = smoothed(k, signal!, 1 / signal!);
    return [{ name: "K", values: k, as: "main" }, { name: "D", values: d, as: "side" }, { name: "J", values: map(d, (v, i) => 3 * k[i]! - 2 * v), as: "side" }];
  },
  smi(bars, [n, smooth, signal]) {
    const twice = (values: Values) => ema(ema(values, smooth!), smooth!);
    const size = twice(windows(bars, n!, (last) => {
      const [low, high] = edges(last);
      return (high - low) / 2;
    })), away = twice(windows(bars, n!, (last) => {
      const [low, high] = edges(last);
      return last.at(-1)!.close - (low + high) / 2;
    }));
    const line = map(away, (v, i) => (size[i] ? (100 * v) / size[i] : 0));
    return [{ name: "SMI", values: line, as: "main" }, { name: "Signal", values: ema(line, signal!), as: "side" }];
  },
  prettyGood(bars, [n]) {
    const range = ema(atr(bars, n!), n!), middle = sma(closes(bars), n!);
    return one(map(range, (v, i) => (v ? (bars[i]!.close - middle[i]!) / v : 0)));
  },
  laguerre: (bars, [gamma]) => one(map(run(new LaguerreRSI({ gamma: gamma! }), closes(bars)), (v) => 100 * v)),
  percentRank: (bars, [n]) => one(windows(closes(bars), n! + 1, (last) => (100 * last.slice(0, -1).filter((v) => v < last.at(-1)!).length) / n!)),
  barStrength: (bars) => one(bars.map((b) => (b.high > b.low ? (b.close - b.low) / (b.high - b.low) : 0.5))),
} satisfies Record<string, Lines>;

export const TREND = {
  adx(bars, [n]) {
    const { plus, minus, strength } = directions(bars, n!);
    return [{ name: "ADX", values: strength, as: "main" }, { name: "+DI", values: plus, as: "side" }, { name: "−DI", values: minus, as: "side" }];
  },
  aroon: (bars, [n]) =>
    several(run(new Aroon(n!), [...bars]), [["Up", (r) => r.aroonUp, "main"], ["Down", (r) => r.aroonDown, "side"]]),
  vortex: (bars, [n]) =>
    several(run(new VortexIndicator(n!), [...bars]), [["+VI", (r) => r.plus, "main"], ["−VI", (r) => r.minus, "side"]]),
  natr: (bars, [n]) => one(map(atr(bars, n!), (v, i) => (100 * v) / bars[i]!.close)),
  bandwidth: (bars, [n, by]) =>
    one(run(new BollingerBands(n!, by!), closes(bars)).map((r) => r && (100 * (r.upper - r.lower)) / r.middle)),
  percentB: (bars, [n, by]) => one(run(new PercentB({ interval: n!, deviationMultiplier: by! }), closes(bars))),
  adxr(bars, [n]) {
    const { strength } = directions(bars, n!);
    return one(map(strength, (v, i) => (strength[i - n! + 1] == null ? null : (v + strength[i - n! + 1]!) / 2)));
  },
  aroonOscillator: (bars, [n]) => one(run(new Aroon(n!), [...bars]).map((r) => r && r.aroonUp - r.aroonDown)),
  choppiness(bars, [n]) {
    const range = ranges(bars);
    return one(windows(bars, n!, (last, at) => {
      const [low, high] = edges(last), span = high - low, way = range.slice(at - n! + 1, at + 1);
      return way[0] === null ? null : span ? (100 * Math.log10(way.reduce<number>((sum, v) => sum + v!, 0) / span)) / Math.log10(n!) : 0;
    }));
  },
  efficiency: (bars, [n]) => one(windows(closes(bars), n! + 1, (last) => {
    const way = last.reduce((sum, v, i) => sum + Math.abs(v - (last[i - 1] ?? v)), 0);
    return way ? Math.abs(last.at(-1)! - last[0]!) / way : 0;
  })),
  verticalHorizontal: (bars, [n]) => one(run(new VHF(n!), closes(bars))),
  trendCorrelation: (bars, [n]) => one(windows(closes(bars), n!, (last) => {
    const middle = last.reduce((sum, v) => sum + v, 0) / n!, centre = (n! - 1) / 2;
    const by = last.reduce((sum, v, i) => sum + (v - middle) * (i - centre), 0), size = last.reduce((sum, v) => sum + (v - middle) ** 2, 0);
    return size > 1e-12 * middle ** 2 ? by / Math.sqrt((size * n! * (n! * n! - 1)) / 12) : 0;
  })),
  trueRange: (bars) => one(ranges(bars)),
  deviation: (bars, [n]) => one(run(new BollingerBands(n!, 1), closes(bars)).map((r) => r && r.upper - r.middle)),
  averageDeviation: (bars, [n]) => one(run(new MAD(n!), closes(bars))),
  zScore: (bars, [n]) => one(run(new ZScore(n!), closes(bars))),
  chaikinVolatility(bars, [n]) {
    const smooth = ema(bars.map((b) => b.high - b.low), n!);
    return one(map(smooth, (v, i) => (smooth[i - n!] == null ? null : smooth[i - n!] ? 100 * (v / smooth[i - n!]! - 1) : 0)));
  },
  mass(bars, [n]) {
    const once = ema(bars.map((b) => b.high - b.low), 9), twice = ema(once, 9);
    return one(map(mean(map(twice, (v, i) => (v ? once[i]! / v : 1)), n!), (v) => v * n!));
  },
  relativeVolatility: (bars, [interval, stddevInterval]) => one(run(new RelativeVolatilityIndex({ interval: interval!, stddevInterval: stddevInterval! }), closes(bars))),
  ulcer(bars, [n]) {
    const fall = windows(closes(bars), n!, (last) => 100 * (last.at(-1)! / Math.max(...last) - 1));
    // A running sum of nothing may end just under it.
    return one(map(mean(map(fall, (v) => v * v), n!), (v) => Math.sqrt(Math.max(0, v))));
  },
} satisfies Record<string, Lines>;

export const VOLUME = {
  obv: (bars) => one(run(new OBV(2), [...bars])),
  adl: (bars) => one(run(new AD(), [...bars])),
  chaikin: (bars, [fast, slow]) =>
    one(run(new ADOSC({ fastPeriod: Math.min(fast!, slow!), slowPeriod: Math.max(fast!, slow!) }), [...bars])),
  cmf: (bars, [n]) => one(run(new CMF(n!), [...bars])),
  mfi: (bars, [n]) => one(run(new MFI(n!), [...bars])),
  force: (bars, [n]) => one(ema(bars.map((b, i) => (i ? (b.close - bars[i - 1]!.close) * b.volume : null)), n!)),
  pvo: (bars, [fast, slow]) => one(percentApart(bars, fast!, slow!, volumes)),
  pvt: (bars) => one(run(new PVT(), [...bars])),
  nvi: (bars) => one(run(new NVI(), [...bars])),
  pvi: (bars) => one(run(new PVI(), [...bars])),
  klinger(bars, [fast, slow, n]) {
    const from = Math.max(fast!, slow!), line: Values = run(new KVO(Math.min(fast!, slow!), from), [...bars]).map((v, i) => (i < from ? null : v));
    return [{ name: "KVO", values: line, as: "main" }, { name: "Signal", values: ema(line, n!), as: "side" }];
  },
  easeOfMovement: (bars, [n]) => one(run(new EMV(n!), [...bars])),
  facilitation: (bars) => one(map(run(new MarketFacilitationIndex(), [...bars]), (v) => 1e6 * v)),
  relativeVolume(bars, [n]) {
    const usual = sma(volumes(bars), n!);
    return one(bars.map((b, i) => (usual[i - 1] ? b.volume / usual[i - 1]! : null)));
  },
  volumeRoc: (bars, [n]) => one(run(new VROC(n!), volumes(bars))),
  williamsAd: (bars) => one(run(new WAD(), [...bars])),
} satisfies Record<string, Lines>;
