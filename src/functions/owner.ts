// Whose app this is, for what only they may open. No setting and no address says so: it is who signs
// in while exactly one address is invited, by that address: never somebody from the owner's own list.
import type { Online } from "../server/online.ts";
import type { Statement } from "./d1.ts";
import type { Arriving, Part } from "./sessions.ts";

/**
 * At each sign-in: marks the account, unless there's an owner already. The mark stays when others are
 * invited. It goes with the account, so whoever is then invited alone would be the next one.
 */
export function markOwner({ who, invited }: Pick<Online, "who" | "invited">): Arriving {
  const isAlone = who === "invited" && invited.size === 1;
  return (db, person, entry): Statement[] => (isAlone && entry === undefined ? [db.prepare("INSERT INTO owner (id, person) SELECT 1, id FROM people WHERE id = ? ON CONFLICT DO NOTHING").bind(person)] : []);
}

export const forgetOwner: Part = (db, person) => [db.prepare("DELETE FROM owner WHERE id = 1 AND person = ?").bind(person)];
