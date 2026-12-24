// What the host starts by the clock: the check of everybody's alerts each minute, and once a day the
// clearing away of what has ended.
import { alertChecks, markMet, saveChecked, waitingAlerts, type Waiting } from "./alert-store.ts";
import { onlineOf, type Env } from "./app.ts";
import { pastDays } from "./limits.ts";
import { days, daysBefore, minutes } from "./prices.ts";
import { ruleOf } from "../server/online.ts";
import { tagOf } from "../shared/alerts.ts";
import { pastPush, inLine, sendNext, type Message, type Sent } from "./push.ts";
import { askedOnce, checkAlerts, turn, type Known, type Met, type Source } from "../shared/alert-check.ts";
import { newYork } from "../shared/calendar.ts";
import { phaseAt, settledAt } from "../shared/live.ts";
import { FORM, formOf, type KnownFile } from "../shared/ready.ts";

/**
 * Stocks looked at in one minute; with more, they take turns. The host allows 50 requests a call, but
 * its 10 ms of processor time are the narrower limit.
 */
export const MOST_WATCHED = 300;
/** The clock's settings at the host, in UTC. Trading hours in New York, summer and winter, with an hour after for a last look. */
export const EVERY_MINUTE = "* 13-22 * * MON-FRI";
export const DAILY = "7 0 * * *";

/** Alerts marked as met in one minute, which takes five of the 50 statements each. The others are found again in the next. */
export const MOST_MET = 4;

/** Kept from one minute to the next, as long as this copy of the function lives. */
interface Memory { alerts?: { version: number; all: Waiting[] }; known?: { night: string; file: KnownFile } }

/** Its text is ours, so it may be logged; that of any other error may quote a file, with its prices. */
class NoFile extends Error {}

async function fileAt({ NIGHT, ADDRESS }: Env, path: string): Promise<Response> {
  const file = await NIGHT.fetch(new URL(path, ADDRESS).href);
  if (!file.ok || !file.body) throw new NoFile(`No ${path.split("/").at(-1)}: ${file.status}`);
  return file;
}

/** What each night's set is called, and its file for this check, which lies there zipped. */
async function nightOf(env: Env): Promise<string> {
  const night = (await (await fileAt(env, "/n/current")).text()).trim();
  // For some minutes after an upload the night may be there before the code that can read it, or after.
  if (formOf(night) !== FORM) throw new NoFile("It's of another form than this code reads");
  return night;
}
const knownFile = async (env: Env, night: string) =>
  new Response((await fileAt(env, `/n/${night}/known`)).body!.pipeThrough(new DecompressionStream("gzip"))).json() as Promise<KnownFile>;

function readKnown({ day, stocks }: KnownFile, symbol: string): Known | null {
  if (!Object.hasOwn(stocks, symbol)) return null;
  const [close, mean49, mean199, splits = []] = stocks[symbol]!;
  return { day, close, mean49, mean199, splits: splits.map(([date, ratio]) => ({ date, ratio })) };
}

const AVERAGES = { sma50: "50-day average", sma200: "200-day average" };
/** Says little: which stock, which level and when. */
export function messageOf({ symbol, kind, above }: Waiting, { at, level }: Pick<Met<unknown>, "at" | "level">): Message {
  const way = above ? "above" : "below", price = level.toFixed(2);
  const { minutes: past } = newYork(at), clock = `${Math.floor(past / 60)}:${String(past % 60).padStart(2, "0")}`;
  return { symbol, tag: tagOf({ symbol, kind, above }, { at, level }), title: `${symbol} ${way} ${kind === "price" ? price : `its ${AVERAGES[kind]}, ${price}`}`, body: `At ${clock}, New York time` };
}

/** The earliest first, by turns: each person's first, then each one's second. Nobody's many hold up the others. */
function inTurns(met: readonly Met<Waiting>[]): Met<Waiting>[] {
  const counts = new Map<string, number>();
  return met.toSorted((a, b) => a.at - b.at).map((one) => {
    const { person } = one.alert, place = counts.get(person) ?? 0;
    counts.set(person, place + 1);
    return { one, place };
  }).sort((a, b) => a.place - b.place).map(({ one }) => one);
}

/** Marks those met and puts their messages in line. One that fails stops no other, and is found again. */
async function tell(env: Env, met: readonly Met<Waiting>[], now: number): Promise<number> {
  let failed = 0;
  for (const { alert, ...found } of met) {
    try {
      await markMet(env.DB, alert, found, now, inLine(env.DB, alert.person, messageOf(alert, found), found.at, now));
    } catch (error) {
      failed++;
      console.error("An alert:", (error as Error).name);
    }
  }
  return failed;
}

/** What a minute did, for the log: numbers only, never who or what. */
export interface Minute extends Sent { stocks: number; met: number; later: number; failed: number }

/** So long after a minute's end Yahoo nearly always has it: of 40, 29 were there by 6 s, 34 by 15 s and 39 by 19 s, eight stocks on 23 December 2026. */
const SETTLED = 20_000;

/** How long to wait before a check, in ms. Right on the minute, a price that only touched a level would show at the next check. */
export const untilSettled = (now: number) => Math.max(0, SETTLED - (now % 60_000));

export function makeTimed(source: Pick<Source, "days" | "minutes" | "others"> = { days, minutes, others: askedOnce((symbol) => daysBefore(symbol)) }) {
  const memory: Memory = {};

  async function alertsOf(env: Env, version: number): Promise<Waiting[]> {
    if (memory.alerts?.version !== version) memory.alerts = { version, all: await waitingAlerts(env.DB) };
    return memory.alerts.all;
  }

  /** Without the file only the averages can't be checked, and wait until it's there. */
  async function knownOf(env: Env): Promise<KnownFile | null> {
    try {
      const night = await nightOf(env);
      if (memory.known?.night !== night) memory.known = { night, file: await knownFile(env, night) };
    } catch (error) {
      console.error("The night's file:", error instanceof NoFile ? error.message : (error as Error).name);
    }
    return memory.known?.file ?? null;
  }

  async function check(env: Env, now: number): Promise<Omit<Minute, keyof Sent>> {
    const nothing = { stocks: 0, met: 0, later: 0, failed: 0 }, { version, checked } = await alertChecks(env.DB);
    // In the evening once is enough, after the closing prices are there.
    if (phaseAt(now) === "after" && checked >= settledAt(now)) return nothing;
    const all = await alertsOf(env, version), stocks = turn([...new Set(all.map((a) => a.symbol))].sort(), MOST_WATCHED, now);
    if (!stocks.length) {
      await saveChecked(env.DB, now);
      return nothing;
    }
    const looked = new Set(stocks), alerts = all.filter((a) => looked.has(a.symbol)), file = await knownOf(env);
    const found = await checkAlerts(alerts, { ...source, ...(!file && { others: undefined }), known: (symbol) => file && readKnown(file, symbol) }, now);
    const met = inTurns(found.met), first = met.slice(0, MOST_MET), failed = await tell(env, first, now);
    // Without any prices nothing was compared. In the evening it goes on until all is looked at and told.
    const isWhole = file !== null || alerts.every((a) => a.kind === "price");
    const isDone = phaseAt(now) === "open" || (first.length === met.length && !failed && isWhole && !found.later.length);
    if (found.failed.length < alerts.length && isDone) await saveChecked(env.DB, now);
    return { stocks: stocks.length, met: first.length - failed, later: met.length - first.length, failed: found.failed.length + failed };
  }

  return {
    /** Null while there is no trading, and the evening's last look is over. */
    async minute(env: Env, now = Date.now()): Promise<Minute | null> {
      if (phaseAt(now) === "closed") return null;
      // What is in line goes out also if the check fails.
      const checked = await check(env, now).catch((error: unknown) => {
        console.error("The check of the alerts:", (error as Error).name);
        return { stocks: 0, met: 0, later: 0, failed: 1 };
      });
      return { ...checked, ...await sendNext(env.DB, onlineOf(env).address, now) };
    },
    /** Once a day: ended sessions, the limits of the days before, and what is left of devices. */
    async daily(env: Env, now = Date.now()): Promise<void> {
      const { DB } = env;
      await DB.batch([DB.prepare("DELETE FROM sessions WHERE ends <= ? OR rule <> ?").bind(now, ruleOf(onlineOf(env))), pastDays(DB, now), ...pastPush(DB, now)]);
    },
  };
}
