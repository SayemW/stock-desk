import type { Row } from "../shared/types.ts";
import { enc, get } from "./kept.ts";

/** How many rows are asked for at once. */
const AT_ONCE = 3;

/** Fills in a list's rows one by one. A late answer never replaces what the table shows since. */
export function makeRowLoader(update: (row: Row | { symbol: string; loadFailed: true }) => void) {
  let generation = 0;
  return {
    cancel: () => void generation++,
    async load(symbols: readonly string[]) {
      const mine = ++generation;
      const queue = [...symbols];
      const worker = async () => {
        for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
          const asked = symbol;
          const row = await get<Row>(`row/${enc(asked)}`).catch(() => ({ symbol: asked, loadFailed: true as const }));
          if (generation !== mine) return;
          update(row);
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
    },
  };
}
