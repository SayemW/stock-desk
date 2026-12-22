// The stock and day on the page, kept while someone is away signing in: Google's way back has no room for them.
const PLACE = "own-place";
/** Set when a session ended, for a word about it on the page that follows. */
export const ENDED = "own-ended";

export function goSignIn() {
  // The page before signing in may still hold the place that the app left.
  if (location.hash) sessionStorage.setItem(PLACE, location.hash);
  location.assign("/auth/start?to=/");
}

/** To be called before the page reads its address. */
export function backToPlace() {
  const place = sessionStorage.getItem(PLACE);
  sessionStorage.removeItem(PLACE);
  if (place && !location.hash) history.replaceState(null, "", place);
}

/** The name of the night whose files this browser keeps, and the store they're in (files.ts). */
export const NIGHT = "night", STORE = "nights";

/** Nothing with a price stays behind in the browser of someone who isn't signed in any more. */
export async function forgetFiles() {
  localStorage.removeItem(NIGHT);
  if (typeof caches !== "undefined") await caches.delete(STORE).catch(() => false);
}
