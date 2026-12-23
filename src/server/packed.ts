// Two years of days for all stocks are gigabytes as objects. So each stock's stay zipped until they're looked at.
import { gunzipSync, gzipSync } from "node:zlib";
import type { RawBar, RawStock } from "../shared/kept.ts";

/** All of a stock but its days, and those zipped, as text. */
export type Packed = Omit<RawStock, "bars"> & { zipped: string };
type Day = [time: string, open: number | null, high: number, low: number, close: number, volume: number];

export const pack = ({ bars, ...rest }: RawStock): Packed =>
  ({ ...rest, zipped: gzipSync(JSON.stringify(bars.map((b): Day => [b.time, b.open, b.high, b.low, b.close, b.volume])), { level: 1 }).toString("base64") });

/** Like any other stock, but its days are read anew each time they're asked for. */
export const unpack = ({ zipped, ...rest }: Packed): RawStock => ({
  ...rest,
  get bars() {
    return (JSON.parse(gunzipSync(Buffer.from(zipped, "base64")).toString()) as Day[]).map(([time, open, high, low, close, volume]): RawBar => ({ time, open, high, low, close, volume }));
  },
});
