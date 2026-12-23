// Going through all companies in as many runs as it takes: when to stop, whom to read next, and what to
// say of it. What is read of one company is stored by `read` itself, so a run that ends anywhere loses
// only those it was reading.

/** How a company ended; the rest are still to be read. */
export const OUTCOMES = ["read", "no adjusted EPS", "no release", "not sure", "failed"] as const;
export type Outcome = (typeof OUTCOMES)[number];

const HOUR = 3_600_000;
/** GitHub ends a job after 6 hours, without a word to it. */
const LONGEST = 5 * HOUR;
/** The daily build asks SEC too, from 22:17 UTC on weekdays. It waits for this to end, so this ends before. */
const DAILY = { hour: 22, minute: 5 };

/** When a run that starts now has to stop taking companies. */
export function stopAt(now: number): number {
  const daily = new Date(now);
  daily.setUTCHours(DAILY.hour, DAILY.minute, 0, 0);
  while (daily.getTime() <= now || [0, 6].includes(daily.getUTCDay())) daily.setUTCDate(daily.getUTCDate() + 1);
  return Math.min(now + LONGEST, daily.getTime());
}

/** Those not read yet, and after them those that failed in an earlier run. */
export function toRead(symbols: readonly string[], before: ReadonlyMap<string, Outcome>): string[] {
  return [...symbols.filter((s) => !before.has(s)), ...symbols.filter((s) => before.get(s) === "failed")];
}

/** So many failures one after another mean SEC, or the way there, and not the companies. */
const IN_A_ROW = 25;
const WORKERS = 4;

interface Run {
  symbols: readonly string[];
  /** Reads and stores one company. What it throws counts as failed. */
  read(symbol: string): Promise<Outcome>;
  failed(symbol: string): void;
  until: number;
  now?(): number;
  say?(line: string): void;
}

/** Reads one after another until all are through, time is up, or nothing works any more; says which. */
export async function carryOn({ symbols, read, failed, until, now = Date.now, say = console.log }: Run): Promise<"all read" | "time is up" | "too many failures"> {
  const queue = [...symbols];
  let inARow = 0, done = 0, failures = 0;
  const goesOn = () => queue.length > 0 && now() < until && inARow < IN_A_ROW;
  const work = async () => {
    while (goesOn()) {
      const symbol = queue.shift()!;
      try {
        await read(symbol);
        inARow = 0;
      } catch {
        // The log is public, and an error's text may hold anything.
        inARow++;
        failures++;
        failed(symbol);
      }
      if (++done % 100 === 0) say(`${done} of ${symbols.length} companies, ${failures} failed`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  if (inARow >= IN_A_ROW) return "too many failures";
  return queue.length ? "time is up" : "all read";
}

/** How all companies stand after this run. */
export function counts(symbols: readonly string[], outcomes: ReadonlyMap<string, Outcome>): string {
  const of = (wanted: Outcome | undefined) => symbols.filter((s) => outcomes.get(s) === wanted).length;
  return [`${symbols.length} companies`, ...OUTCOMES.map((o) => `${o}: ${of(o)}`), `still to be read: ${of(undefined)}`].join("; ");
}
