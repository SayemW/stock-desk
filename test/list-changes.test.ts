import assert from "node:assert/strict";
import { test } from "node:test";
import type { Watchlist } from "../src/shared/types.ts";
import { listChanges } from "../src/web/list-changes.ts";

/** Lists on a server that takes what list-routes.ts takes. */
function lists() {
  let all: Watchlist[] = [{ id: 1, name: "Watchlist", symbols: ["A", "B", "C", "D"] }];
  let works = true;
  const asked: string[] = [];
  function answer(path: string, method: string) {
    const url = new URL(path, "http://x/"), id = Number(url.pathname.split("/")[2]), symbols = url.searchParams.get("symbol")?.split(",");
    if (!id) all = [...all, { id: 2, name: url.searchParams.get("name")!, symbols: [] }];
    else if (!symbols) all = all.filter((l) => l.id !== id);
    else all = all.map((l) => {
      if (l.id !== id) return l;
      if (method === "DELETE") return { ...l, symbols: l.symbols.filter((s) => !symbols.includes(s)) };
      return { ...l, symbols: [...new Set(url.searchParams.has("first") ? [...symbols, ...l.symbols] : [...l.symbols, ...symbols])] };
    });
  }
  const change = (path: string | null, method: "PUT" | "DELETE", then: () => void) => {
    asked.push(`${method} ${path}`);
    if (!works || path === null) return Promise.resolve(false);
    answer(path, method);
    then();
    return Promise.resolve(true);
  };
  return { ...listChanges({ all: () => all, change, create: () => "watch?name=New", redraw() {}, now: () => 1 }), asked, now: () => all.map((l) => `${l.name}: ${l.symbols.join("")}`), refuse: () => { works = false; } };
}

test("many stocks are one request, and what's taken off comes back to its places", async () => {
  const { put, now, asked } = lists(), done = (await put(1, ["D", "B"], false))!;
  assert.deepEqual([done.count, now(), asked.length], [2, ["Watchlist: AC"], 1]);
  await done.undo();
  assert.deepEqual(now(), ["Watchlist: ABCD"]);
});

test("taking back an addition leaves those that were there before", async () => {
  const { put, now } = lists(), done = (await put(1, ["A", "E"], true))!;
  assert.deepEqual([done.count, now()], [1, ["Watchlist: ABCDE"]]);
  await done.undo();
  assert.deepEqual(now(), ["Watchlist: ABCD"]);
});

test("a new list goes again, unless something else was put into it meanwhile", async () => {
  const { make, put, now } = lists();
  await (await make(["A", "B"]))!.undo();
  assert.deepEqual(now(), ["Watchlist: ABCD"]);
  const made = (await make(["A", "B"]))!;
  await put(2, ["E"], true);
  await made.undo();
  assert.deepEqual(now(), ["Watchlist: ABCD", "New: E"]);
});

test("nothing was done where the server refuses", async () => {
  const { put, make, refuse, now } = lists();
  refuse();
  assert.deepEqual([await put(1, ["E"], true), await make(["A"]), now()], [null, null, ["Watchlist: ABCD"]]);
});
