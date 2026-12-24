// How far the prices on their way are, for the sign in the top bar.
import { HttpError } from "./fetch.ts";
import { minutesLeft } from "./first-start.ts";
import type { Arriving } from "../shared/arriving.ts";

/** Anything done within this isn't worth a sign. */
const SHORT = 2000;

type Step = "first" | "behind" | "days";

let run: { what: Step; from: string | null; since: number; begun: number; done: number; of: number } | null = null;
let trouble: Pick<Arriving, "what" | "from" | "again"> | null = null;

/** A step begins or goes on; each has a pace of its own, and so has a second round of the same one, which counts from the start again. */
export function coming(what: Step, from: string | null, done: number, of: number, now = Date.now()): void {
  if (run?.what === what && done >= run.done) Object.assign(run, { done, of });
  else run = { what, from, since: now, begun: run?.begun ?? now, done, of };
  trouble = null;
}

/** Nothing is on its way any more: all is there, or what came between. */
export function arrived(): void {
  run = null;
  trouble = null;
}

/** `again`: when it's tried the next time. */
export function stopped(error: unknown, from: string | null, again: number): void {
  run = null;
  const { name } = error as Error, isAnswer = error instanceof HttpError || name === "TimeoutError" || name === "SyntaxError";
  trouble = { what: isAnswer ? "refused" : "offline", from, again: new Date(again).toISOString() };
}

export function arriving(now = Date.now()): Arriving | null {
  if (trouble) return { ...trouble, minutes: null, done: 0, of: 0 };
  if (!run || now - run.begun < SHORT) return null;
  const { what, from, since, done, of } = run;
  return { what, from, minutes: minutesLeft(done, of, now - since), again: null, done, of };
}
