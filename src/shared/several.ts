// The files of several stocks in one answer, as in /n/NIGHT/stocks/AAPL,MSFT: loading ahead is then one call
// and not one for each. The zipped files are passed on unread, and each keeps its own: a browser unzips only
// the first of several that follow each other, without a word. So a first line says how long each one is.
import { SYMBOL } from "./symbols.ts";

/** The most stocks in one answer. */
export const MOST_AT_ONCE = 25;
const LINE_END = 10;

/** The symbols asked for, as in "AAPL,MSFT", each once; null where that isn't a list of a few stocks. */
export function readSeveral(list: string): string[] | null {
  const symbols = [...new Set(list.split(","))];
  return symbols.length <= MOST_AT_ONCE && symbols.every((s) => SYMBOL.test(s)) ? symbols : null;
}

/** `file` is null for a stock that has none, which doesn't stop the others. */
export function joinFiles(files: readonly { symbol: string; file: Uint8Array | null }[]): Uint8Array<ArrayBuffer> {
  const line = new TextEncoder().encode(`${JSON.stringify(files.map(({ symbol, file }) => [symbol, file?.length ?? 0]))}\n`);
  const all = new Uint8Array(files.reduce((sum, { file }) => sum + (file?.length ?? 0), line.length));
  all.set(line);
  let at = line.length;
  for (const { file } of files) {
    if (file) all.set(file, at);
    at += file?.length ?? 0;
  }
  return all;
}

/** Each stock's file as text; null for one that has none. An error where the answer was cut short. */
export async function readFiles(all: Uint8Array<ArrayBuffer>): Promise<Map<string, string | null>> {
  const end = all.indexOf(LINE_END), lengths = JSON.parse(new TextDecoder().decode(all.subarray(0, end))) as [string, number][];
  if (end + 1 + lengths.reduce((sum, [, length]) => sum + length, 0) !== all.length) throw new Error("Some of the stocks didn't arrive");
  let at = end + 1;
  return new Map(await Promise.all(lengths.map(async ([symbol, length]) => {
    const part = all.subarray(at, at += length);
    return [symbol, length ? await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : null] as const;
  })));
}
