// What the account's menu does, and what it says of things without room. Fetched later, as hardly a visit needs it.
import { own } from "./keep.ts";
import { ENDED, forgetFiles } from "./place.ts";
import { endSession, type makeSync } from "./sync.ts";

/** `person` is who the session is for: where their things couldn't be fetched, the copy here is nobody's, or another's. */
async function leave(path: string, person: string, ended: () => void) {
  const left = await endSession(path, person);
  if (left === "someone else") return ended();
  if (left === "no answer") return alert("The server didn't answer. Please try again.");
  if (own.person === person) own.signedOut();
  await forgetFiles();
  // It may be there from a session that ended before this one, or a request refused just now, and would be said.
  sessionStorage.removeItem(ENDED);
  location.reload();
}

export async function signOut(person: string, sync: ReturnType<typeof makeSync>, ended: () => void) {
  const here = own.person === person;
  if (here) await sync.now();
  const only = here ? own.onlyHere().length : 0;
  if (only && !confirm(`${only === 1 ? "One thing is" : `${only} things are`} only in this browser and would be lost. Sign out all the same?`)) return;
  await leave("/auth/out", person, ended);
}

export async function deleteAccount(person: string, ended: () => void) {
  if (confirm("Delete your account with all lists, notes, screens, alerts, flags, drawn lines and layouts? This can't be undone. Backups of the server may hold them for a while longer.")) await leave("/auth/forget", person, ended);
}

const KINDS: Record<string, string> = { screen: "screens", star: "favourites", alert: "alerts", note: "notes", lines: "drawings", flag: "flags", layout: "layouts", setting: "settings" };

/** The notice of what the account had no room for, by the names of the things. */
export function noRoomFor(left: readonly string[]): string {
  const kinds = Map.groupBy(left, (id) => KINDS[id.slice(0, id.indexOf("/"))] ?? "others");
  const what = [...kinds].map(([kind, ids]) => `${ids.length} of your ${kind}`).join(", ");
  return `No room in your account for ${what}: kept in this browser only. Delete some to make room.`;
}
