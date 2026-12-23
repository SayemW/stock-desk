// Whether a night's files still have to be made. The host's clock, which starts the build, and the build's own
// step go by this one rule.
import { lastClosedSession } from "./calendar.ts";
import { FORM, formOf } from "./ready.ts";

/** Minutes after the close from which on a day is built. */
const SETTLED = 60;

/** Yes unless those of the last session are online, in the form that this code makes. `online` is the night's name. */
export const isDue = (online: string | null, now: number) =>
  !online?.startsWith(`${lastClosedSession(now, SETTLED)}-`) || formOf(online) !== FORM;
