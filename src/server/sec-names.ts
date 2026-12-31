// Which company at SEC a listed name may mean.

export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, "") // the exchange's "(REIT)", "(New)", "(D/B/A)"
    .replace(/\/.*$/, "") // SEC's "/MA/" for the state
    .replace(/&/g, "and")
    .replace(/[.']/g, "") // "N.V." is one word,
    .replace(/[^a-z0-9]+/g, " ") // but "Networks,Inc" is two.
    .replace(/\b(the|inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings?|group|nv|sa|ag|llc|lp)\b/g, "")
    .replace(/\s+/g, "");
}

/** Where the wording about the kind of share starts in a listed name, or a "New" at its end. */
const SHARE_WORDING = new RegExp(String.raw`(?<=\S.*)\b(?:${[
  "class [a-z]", "series [a-z0-9]+", "common", "ordinary share", "sponsored", "sponosred", "american deposit[ao]ry", "(?:global )?depositary",
  "subordinate", "(?:limited )?voting", "ads", "adrs?", "(?:ny|new york) registry", "shares of beneficial", "beneficial unit",
  "(?:limited|operating) partnership unit", "reit", "new$",
].join("|")})s?\b.*$`, "i");

export type Names = Record<string, number[]>;

/** What a listed name is among SEC's names: as it stands, and without the wording about the share. */
export const listedKeys = (listed: string) => [...new Set([companyKey(listed), companyKey(listed.replace(SHARE_WORDING, ""))])].filter(Boolean);

/** At least this much of a name, as a key, has to be the same. */
const SURE = 6;
/** More than this many look alike by chance. */
export const ALIKE = 5;

/**
 * The numbers of the companies a listed name may mean, likeliest first: those with that name, with it
 * before the wording about the share, or with one that is longer or shorter at the end.
 */
export function namedLike(listed: string, names: Names): number[] {
  const name = listed.replace(/^d\/?b\/?a\s+/i, "");
  const key = companyKey(name.replace(SHARE_WORDING, ""));
  const same = [...(names[companyKey(name)] ?? []), ...(names[key] ?? [])];
  const alike = key.length < SURE ? [] : Object.keys(names).filter((k) => k !== key && k.length >= SURE && (k.startsWith(key) || key.startsWith(k)));
  alike.sort((a, b) => Math.abs(a.length - key.length) - Math.abs(b.length - key.length));
  return [...new Set([...same.slice(0, ALIKE), ...(alike.length <= ALIKE ? alike.flatMap((k) => names[k]!).slice(0, ALIKE) : [])])];
}
