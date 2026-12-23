// Which version opens. The one that was installed is always there to go back to: it opens the newest that was put
// beside it, waits until that one shows its page, and otherwise goes back to the one before and at last to itself.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { before, chosen, highest, revert } from "./versions.ts";

/** The file that a version writes once its page is there, and whether it's only being tried, with nothing shown. */
export const READY = "STOCK_DESK_READY", TRIAL = "STOCK_DESK_TRIAL";
/** Set for a version that opens because a newer one didn't: it says so itself, on its own window. */
export const BACK = "STOCK_DESK_WENT_BACK";
/** The program that was installed, for a version that starts the app anew: only the installed one opens the newest. */
export const INSTALLED = "STOCK_DESK_INSTALLED";
/** How a version ends that can't have the one-window lock: another is open or opening, so nothing is wrong with it. */
export const BUSY = 75;
/** A slow computer's first start with a virus scanner at work; ours take under ten seconds. */
const PATIENCE = 60_000;

const NAME = "Stock Desk";
export function program(slot: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return join(slot, `${NAME}.app`, "Contents", "MacOS", NAME);
  return join(slot, platform === "win32" ? `${NAME}.exe` : NAME);
}

/** "not now": nothing is wrong with it, but it can't be opened safely, and the next start tries again. */
export type Start = "up" | "busy" | "failed" | "not now";
/** A trial stays off the network. */
const OFFLINE = { NODE_USE_ENV_PROXY: "1", HTTP_PROXY: "http://127.0.0.1:9", HTTPS_PROXY: "http://127.0.0.1:9", NO_PROXY: "" };

/** Ends it, by force if asking doesn't help: as long as it runs, no other can have the window. */
async function end(child: ChildProcess, over: () => boolean, grace: number): Promise<void> {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    child.kill(signal);
    for (const until = Date.now() + grace; Date.now() < until && !over(); await sleep(20));
    if (over()) return;
  }
}

/** Starts the version in `slot`: "up" once its page is there. One that "failed" has ended by then. */
export async function comesUp(slot: string, args: readonly string[], trial = false, patience = PATIENCE, grace = 5000): Promise<Start> {
  const folder = await mkdtemp(join(tmpdir(), "stock-desk-ready-")), file = join(folder, "ready");
  const env = { ...process.env, [READY]: file, ...(trial ? { ...OFFLINE, [TRIAL]: "1" } : {}) };
  const child = spawn(program(slot), args, { env, detached: !trial, stdio: "ignore" });
  let ended = false, code: number | null = null;
  child.once("error", () => { ended = true; }).once("exit", (status) => { ended = true; code = status; });
  try {
    for (const until = Date.now() + patience; Date.now() < until; await sleep(50)) {
      if (existsSync(file)) return "up";
      if (ended) return code === BUSY ? "busy" : "failed";
    }
    await end(child, () => ended, grace);
    return "failed";
  } finally {
    child.unref();
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

type Open = (slot: string) => Promise<Start>;

async function openBefore(folder: string, start: Open): Promise<"itself" | "opened"> {
  const slot = await before(folder);
  return slot && ["up", "busy"].includes(await start(slot)) ? "opened" : "itself";
}

/**
 * Called by the installed version, whose number is `own`. "opened" if another now runs in its place. "went back" if one
 * didn't come up: that one isn't tried or fetched again.
 */
export async function openNewest(folder: string, own: number, start: Open): Promise<"itself" | "opened" | "went back"> {
  // Installed by hand since, it's as new as any of them.
  if (own >= await highest(folder)) return "itself";
  let failed = false;
  for (let slot = await chosen(folder); slot; slot = await chosen(folder)) {
    const how = await start(slot);
    if (how === "busy") return "opened";
    if (how === "not now") return openBefore(folder, start);
    if (how === "up") return failed ? "went back" : "opened";
    await revert(folder);
    failed = true;
  }
  return failed ? "went back" : "itself";
}
