// One look for a newer version at a time, whether the clock, the menu or the page wants it, and what came of it.
import type { AppUpdate } from "../src/shared/app-update.ts";
import { NotTaken, type Step } from "./updates.ts";

/** Between two looks that somebody asks for, in ms. */
const PAUSE = 60_000;
/** The same where there was no connection: it may be back a moment later. */
const NO_CONNECTION = 5_000;

interface Settings {
  version: string;
  looks: boolean;
  /** Takes an update; the newer version's name, or null where there is none. */
  take(step: Step): Promise<string | null>;
  now?: () => number;
}

export function makeLook({ version, looks, take, now = Date.now }: Settings) {
  let state: AppUpdate = { version, looks, what: "nothing yet" }, running: Promise<void> | null = null, last = -Infinity;
  const be = (what: AppUpdate["what"], more: Pick<AppUpdate, "next" | "percent"> = {}) => { state = { version, looks, what, ...more }; };

  async function look() {
    be("looking");
    try {
      const next = await take((next, percent) => be("getting", { next, percent }));
      if (next === null) be("newest");
      else be("ready", { next });
    } catch (error) {
      console.error("No update taken:", (error as Error).message);
      be(error instanceof NotTaken ? error.why : "failed", state.next ? { next: state.next } : {});
    }
  }

  return {
    howFar: () => state,
    /** One was taken before this start, and hasn't been opened yet. */
    waits() { be("ready"); },
    /** Does nothing where one is on its way or there already, or the last look has only just been. */
    async look(): Promise<void> {
      if (!looks || state.what === "ready" || (!running && now() - last < (state.what === "offline" ? NO_CONNECTION : PAUSE))) return;
      running ??= look().finally(() => { running = null; last = now(); });
      await running;
    },
  };
}
