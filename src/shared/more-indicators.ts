/*! trading-signals 8.4.1, https://github.com/bennycode/trading-signals

MIT License

Copyright (c) 2020 Benny Neugebauer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// What works out the chart's further indicators, whose names and settings are in more-kinds.ts. Loaded when one is first used, so nothing of the
// first picture may import it. Each is held against another source in test/more-indicators.test.ts; one without that has no place here.
import type { Lines, NamedLine, Values } from "./more-help.ts";
import { MOMENTUM, TREND, VOLUME } from "./more-in-strips.ts";
import { MORE_KINDS, type MoreKind, type MoreName } from "./more-kinds.ts";
import { AVERAGES, CHANNELS } from "./more-over-prices.ts";
import type { Bar } from "./types.ts";
import { hasVolume } from "./volume.ts";

export type { NamedLine } from "./more-help.ts";

const LINES: Record<MoreName, Lines> = { ...AVERAGES, ...CHANNELS, ...MOMENTUM, ...TREND, ...VOLUME };

const HAS = { volume: hasVolume, open: (b: Bar) => b.open > 0 };

/** The lines of one, with a value or null for each of `bars`. Those that lack what it needs are passed over, as in our averages of the volume. */
export function moreLines(kind: MoreName, bars: readonly Bar[], values: readonly number[], days: readonly string[] = []): NamedLine[] {
  const { needs }: MoreKind = MORE_KINDS[kind], lines = LINES[kind], has = needs ? bars.map(HAS[needs]) : [];
  if (!has.includes(false)) return lines(bars, values, days);
  const places = bars.flatMap((_, i) => (has[i] ? [i] : [])), found = lines(places.map((i) => bars[i]!), values, places.map((i) => days[i] ?? ""));
  return found.map((line) => {
    const all: Values = bars.map(() => null);
    places.forEach((place, i) => { all[place] = line.values[i] ?? null; });
    return { ...line, values: all };
  });
}
