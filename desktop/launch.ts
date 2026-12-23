// Which version opens. The one that was installed is always there to go back to: it opens the newest that was put
// beside it, waits until that one shows its page, and otherwise goes back to the one before and at last to itself.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chosen, highest, revert } from "./versions.ts";

/** The file that a version writes once its page is there, and whether it's only being tried, with nothing shown. */
export const READY = "STOCK_DESK_READY", TRIAL = "STOCK_DESK_TRIAL";
/** A slow computer's first start with a virus scanner at work; ours take under ten seconds. */
const PATIENCE = 60_000;

const NAME = "Stock Desk";
export function program(slot: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return join(slot, `${NAME}.app`, "Contents", "MacOS", NAME);
  return join(slot, platform === "win32" ? `${NAME}.exe` : NAME);
}

/** Starts the version in `slot`; true once its page is there. Otherwise it's ended, and false. */
export async function comesUp(slot: string, args: readonly string[], trial = false, patience = PATIENCE): Promise<boolean> {
  const folder = await mkdtemp(join(tmpdir(), "stock-desk-ready-")), file = join(folder, "ready");
  const env = { ...process.env, [READY]: file, ...(trial ? { [TRIAL]: "1" } : {}) };
  const child = spawn(program(slot), args, { env, detached: !trial, stdio: "ignore" });
  let ended = false;
  child.once("error", () => { ended = true; }).once("exit", () => { ended = true; });
  try {
    for (const until = Date.now() + patience; Date.now() < until; await sleep(50)) {
      if (existsSync(file)) return true;
      if (ended) return false;
    }
    child.kill();
    return false;
  } finally {
    child.unref();
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Called by the installed version, whose number is `own`. "opened" if another now runs in its place. "went back" if one
 * didn't come up: that one isn't tried or fetched again.
 */
export async function openNewest(folder: string, own: number, start: (slot: string) => Promise<boolean>): Promise<"itself" | "opened" | "went back"> {
  // Installed by hand since, it's as new as any of them.
  if (own >= await highest(folder)) return "itself";
  let failed = false;
  for (let slot = await chosen(folder); slot; slot = await chosen(folder)) {
    if (await start(slot)) return failed ? "went back" : "opened";
    await revert(folder);
    failed = true;
  }
  return failed ? "went back" : "itself";
}
