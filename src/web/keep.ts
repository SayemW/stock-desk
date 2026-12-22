// The page's own keeping place. Whatever belongs to a person is kept through it, instead of straight
// in the browser's storage; what is only this browser's may be, such as the timeframe and the open panel.
import { Own } from "./own.ts";

const storage = () => globalThis.localStorage;

export const own = new Own({
  // Read once before anything is kept, where tests have no storage yet.
  getItem: (key) => storage()?.getItem(key) ?? null,
  setItem: (key, value) => storage().setItem(key, value),
  removeItem: (key) => storage().removeItem(key),
  key: (index) => storage().key(index),
  get length() { return storage().length; },
});

/** Hears of what other tabs keep. */
export function hearOtherTabs() {
  window.addEventListener("storage", ({ key, newValue }) => own.elsewhere(key, newValue));
}
