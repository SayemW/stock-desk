import assert from "node:assert/strict";
import { test } from "node:test";
import { apart, changed, isOwn, joined, keyOf, together, type ItemId } from "../src/web/own-items.ts";
import { inParts, Own, Refused, type Answer, type Server, type ServerItem } from "../src/web/own.ts";

/** A browser's storage. */
function storage(at: Record<string, string> = {}) {
  const kept = new Map(Object.entries(at));
  return {
    kept,
    get length() { return kept.size; },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

/** One account on the server, by the rules agreed for /api/own. */
function account() {
  const items = new Map<ItemId, { value: unknown; changed: number }>();
  let clock = 0;
  const calls: string[] = [];
  const answer = (since: number | null): Answer => ({
    now: clock, whole: since === null,
    items: [...items].filter(([, i]) => i.changed > (since ?? 0) && (since !== null || i.value !== null))
      .map(([id, i]) => ({ kind: id.split("/")[0]!, item: id.slice(id.indexOf("/") + 1), value: i.value, changed: i.changed })),
  });
  const put = async (id: ItemId, value: unknown) => {
    calls.push(`put ${id}`);
    items.set(id, { value: JSON.parse(JSON.stringify(value)) as unknown, changed: ++clock });
  };
  const server: Server = {
    since: async (time) => answer(time),
    put,
    remove: async (id) => { calls.push(`remove ${id}`); items.set(id, { value: null, changed: ++clock }); },
    many: async (parts) => {
      calls.push(`many ${parts.map(({ kind, item }) => `${kind}/${item}`).join(" ")}`);
      for (const { kind, item, value } of parts) items.set(`${kind}/${item}`, { value, changed: ++clock });
      return { left: [] };
    },
    along: async (parts: ServerItem[]) => {
      for (const { kind, item, value } of parts) if (!items.has(`${kind}/${item}`)) items.set(`${kind}/${item}`, { value, changed: ++clock });
      return {};
    },
  };
  return { server, items, calls, value: (id: ItemId) => items.get(id)?.value };
}

const NOTE = "stock-desk:notes:";
const flags = (own: Own) => JSON.parse(own.getItem("stock-flags") ?? "{}") as Record<string, number>;

async function signedIn(server: Server, at: Record<string, string> = {}) {
  const store = storage(at), own = new Own(store);
  await own.signedIn("7", server);
  return { store, own };
}

test("who checks the alerts is known from the server's answer", async () => {
  const { server } = account(), { own } = await signedIn(server);
  assert.deepEqual([new Own(storage()).checking, own.checking], [{ page: true }, { page: true }]);
  await own.fetch({ ...server, since: async (time) => ({ ...await server.since(time), unchecked: null }) });
  assert.deepEqual(own.checking, { page: false, unchecked: null });
  // Opened again, it waits for the answer.
  assert.equal(new Own(storage({ "own-person": "7" })).checking, undefined);
});

test("what the page keeps comes apart into items and together again", () => {
  const texts = {
    "stock-flags": '{"AAPL":1,"BRK-B":3}',
    "stock-desk:alerts": '[{"symbol":"AAPL","kind":"sma50","above":true,"target":null},{"symbol":"AAPL","kind":"sma50","above":false,"target":null}]',
    "stock-desk:screens": '[{"id":"screen-1","folder":"a/b","name":"x","rules":[]}]',
    "stock-desk:screens:stars": '["eps","sales"]',
    "stock-layouts": '[{"name":"a/b"}]',
    "chart-type": "bars",
    "stock-desk:notes:^GSPC": "a note",
    "stock-desk:drawings:AAPL": '[{"kind":"level","price":3}]',
    parts: '{"table":{"size":90,"away":false}}',
  };
  for (const [key, text] of Object.entries(texts)) {
    const items = apart(key, text)!;
    assert.equal(together(key, items), text, key);
    for (const id of items.keys()) assert.equal(keyOf(id), key, id);
  }
  assert.equal(apart("stock-desk:alerts", texts["stock-desk:alerts"])!.size, 2);
  assert.equal(apart("stock-flags", "{broken"), null);
  assert.equal(together("stock-flags", new Map()), null);
});

test("only what belongs to a person counts as such", () => {
  for (const key of ["timeframe", "panel", "watchlist", "scrolled", "layouts-folded", NOTE, "constructor"]) assert.equal(isOwn(key), false, key);
  for (const id of ["setting/timeframe", "setting/parts", "part/indicators", "other/x", "note/", "flagAAPL"] as ItemId[]) assert.equal(keyOf(id), null, id);
});

test("the items that changed are told from those that didn't", () => {
  assert.deepEqual(changed(new Map<ItemId, unknown>([["flag/A", 1], ["flag/B", 2], ["flag/C", 3]]), new Map<ItemId, unknown>([["flag/A", 1], ["flag/B", 5], ["flag/D", 3]])),
    ["flag/B", "flag/C", "flag/D"]);
});

test("without anyone signed in it's the browser's storage and nothing else", () => {
  const store = storage(), own = new Own(store);
  own.onChange = () => assert.fail("nothing is to be sent");
  own.setItem("stock-flags", '{"AAPL":1}');
  own.setItem("timeframe", "W");
  own.removeItem("timeframe");
  assert.deepEqual([...store.kept], [["stock-flags", '{"AAPL":1}']]);
  assert.deepEqual(own.unsent(), []);
});

test("two devices that change different flags both keep theirs", async () => {
  const { server } = account();
  const one = await signedIn(server), two = await signedIn(server);
  one.own.setItem("stock-flags", '{"AAPL":1}');
  two.own.setItem("stock-flags", '{"MSFT":2}');
  for (const { own } of [one, two, one]) {
    await own.send(server);
    await own.fetch(server);
  }
  assert.deepEqual(flags(one.own), { AAPL: 1, MSFT: 2 });
  assert.deepEqual(flags(two.own), { AAPL: 1, MSFT: 2 });
  one.own.setItem("stock-flags", '{"MSFT":2}');
  await one.own.send(server);
  await two.own.fetch(server);
  assert.deepEqual(flags(two.own), { MSFT: 2 });
});

test("of two changes to the same thing the later wins, and watchers hear of it", async () => {
  const { server, value } = account();
  const one = await signedIn(server), two = await signedIn(server);
  const heard: [string | null, string | null][] = [];
  two.own.watch((key, text) => heard.push([key, text]));
  one.own.setItem(NOTE + "AAPL", "first");
  await one.own.send(server);
  two.own.setItem(NOTE + "AAPL", "second");
  await two.own.fetch(server);
  assert.equal(two.own.getItem(NOTE + "AAPL"), "second");
  await two.own.send(server);
  assert.equal(value("note/AAPL"), "second");
  one.own.removeItem(NOTE + "AAPL");
  await one.own.send(server);
  await two.own.fetch(server);
  assert.equal(two.own.getItem(NOTE + "AAPL"), null);
  assert.deepEqual(heard, [[NOTE + "AAPL", null]]);
});

test("a change that can't be sent waits, also over a reload", async () => {
  const { server, value } = account();
  const { store, own } = await signedIn(server);
  own.setItem(NOTE + "AAPL", "kept");
  const away: Server = { ...server, put: async () => { throw new TypeError("no connection"); } };
  await assert.rejects(own.send(away));
  const again = new Own(store);
  assert.deepEqual(again.unsent(), ["note/AAPL"]);
  await again.send(server);
  assert.equal(value("note/AAPL"), "kept");
  assert.deepEqual(again.unsent(), []);
});

test("one refused for good is told of once and doesn't hold up the rest; an ended session does", async () => {
  const { server, value } = account();
  const { own } = await signedIn(server);
  own.setItem(NOTE + "AAPL", "long");
  own.setItem(NOTE + "MSFT", "short");
  const strict = (status: number): Server => ({ ...server, many: () => Promise.reject(new Refused(status, "no")), put: (id, v) => (id === "note/AAPL" ? Promise.reject(new Refused(status, "no")) : server.put(id, v)) });
  await assert.rejects(own.send(strict(401)));
  assert.equal(own.unsent().length, 2);
  assert.equal(await own.send(strict(413)), "no");
  assert.equal(value("note/MSFT"), "short");
  assert.deepEqual(own.unsent(), []);
  assert.equal(own.getItem(NOTE + "AAPL"), "long");
});

test("a change made while the last one is on its way is sent too", async () => {
  const { server, value } = account();
  const { own } = await signedIn(server);
  own.setItem(NOTE + "AAPL", "a");
  await own.send({ ...server, put: async (id, v) => { own.setItem(NOTE + "AAPL", "ab"); await server.put(id, v); } });
  assert.deepEqual(own.unsent(), ["note/AAPL"]);
  await own.send(server);
  assert.equal(value("note/AAPL"), "ab");
});

test("at the first sign-in what the browser had goes along, once, and the next person doesn't get it", async () => {
  const { server, value, items } = account();
  await server.put("note/MSFT", "from the account");
  await server.put("note/NVDA", "theirs");
  await server.put("flag/AAPL", 4);
  await server.remove("note/KO");
  const { store, own } = await signedIn(server, {
    "stock-flags": '{"AAPL":1,"KO":2}', [NOTE + "MSFT"]: "from here", [NOTE + "KO"]: "new", timeframe: "W", "stock-layouts": "{broken",
  });
  assert.deepEqual(flags(own), { AAPL: 4, KO: 2 });
  assert.equal(own.getItem(NOTE + "MSFT"), "from the account\n\nfrom here");
  assert.equal(own.getItem(NOTE + "NVDA"), "theirs");
  await own.send(server);
  assert.equal(value("note/MSFT"), "from the account\n\nfrom here");
  assert.equal(value("note/KO"), "new");
  assert.equal(value("flag/KO"), 2);
  // What can't be read isn't thrown away, and what is only this browser's stays.
  assert.equal(store.getItem("stock-layouts"), "{broken");
  assert.equal(store.getItem("timeframe"), "W");
  assert.equal(store.getItem("stock-flags"), null);
  const size = items.size;
  await own.signedIn("7", server);
  assert.equal(items.size, size);
  assert.equal(own.getItem(NOTE + "MSFT"), "from the account\n\nfrom here");
  own.signedOut();
  assert.deepEqual([...store.kept.keys()].sort(), ["stock-layouts", "timeframe"]);
  const other = account();
  await own.signedIn("8", other.server);
  assert.equal(other.items.size, 0);
});

test("where the server can't be reached at the sign-in, nothing has changed", async () => {
  const { server } = account(), store = storage({ "stock-flags": '{"AAPL":1}' }), own = new Own(store);
  await assert.rejects(own.signedIn("7", { ...server, along: () => Promise.reject(new TypeError("no connection")) }));
  assert.equal(own.person, null);
  assert.deepEqual([...store.kept], [["stock-flags", '{"AAPL":1}']]);
});

test("a session that only ended loses nothing that wasn't sent", async () => {
  const { server, value } = account();
  const { own } = await signedIn(server);
  own.setItem(NOTE + "AAPL", "not sent");
  await own.signedIn("7", server);
  assert.equal(own.getItem(NOTE + "AAPL"), "not sent");
  await own.send(server);
  assert.equal(value("note/AAPL"), "not sent");
});

test("sizes come along to a browser that has none, and then stay with each", async () => {
  const { server } = account();
  const wide = await signedIn(server, { "bar-width": "12" }), fresh = await signedIn(server);
  assert.equal(fresh.own.getItem("bar-width"), "12");
  fresh.own.setItem("bar-width", "5");
  assert.deepEqual(fresh.own.unsent(), []);
  await wide.own.fetch(server);
  assert.equal(wide.own.getItem("bar-width"), "12");
  const own = await signedIn(server, { "bar-width": "8" });
  assert.equal(own.own.getItem("bar-width"), "8");
});

test("another tab's changes reach this one under the page's own names, and another person's don't", async () => {
  const { own } = await signedIn(account().server);
  const heard: (string | null)[] = [];
  own.watch((key) => heard.push(key));
  own.elsewhere("own:7:stock-flags", "{}");
  own.elsewhere("own:8:stock-flags", "{}");
  own.elsewhere("own:7:unsent", "[]");
  own.elsewhere("stock-flags", "{}");
  own.elsewhere("timeframe", "W");
  own.elsewhere(null, null);
  assert.deepEqual(heard, ["stock-flags", "timeframe", null]);
});

test("what goes along is split into requests that aren't too big", () => {
  const item = (size: number): ServerItem => ({ kind: "note", item: "A", value: "x".repeat(size) });
  assert.deepEqual(inParts([item(50), item(50), item(500), item(10)], 200).map((p) => p.length), [2, 1, 1]);
  assert.deepEqual(inParts(Array.from({ length: 1200 }, () => item(1))).map((p) => p.length), [500, 500, 200]);
  assert.deepEqual(inParts([]), []);
});

test("lines drawn in both places are all kept, and of settings the account's", () => {
  assert.equal(joined("lines/A", '[{"a":1}]', '[{"a":1},{"b":2}]'), '[{"a":1},{"b":2}]');
  assert.equal(joined("setting/chart-type", "bars", "candles"), "bars");
  assert.equal(joined("note/A", "one and two", "two"), "one and two");
});

test("when a session has ended the copy isn't shown, and comes back with its person", async () => {
  const { server, value } = account();
  const { store, own } = await signedIn(server);
  own.setItem(NOTE + "AAPL", "not sent");
  own.ended();
  assert.equal(own.getItem(NOTE + "AAPL"), null);
  own.setItem(NOTE + "KO", "as a visitor");
  // Someone else signs in here meanwhile: they get the visitor's note, and Ann's stays hers.
  const ben = account();
  await own.signedIn("8", ben.server);
  assert.equal(own.getItem(NOTE + "AAPL"), null);
  assert.equal(ben.value("note/AAPL"), undefined);
  own.signedOut();
  await own.signedIn("7", server);
  assert.equal(own.getItem(NOTE + "AAPL"), "not sent");
  assert.equal(own.getItem(NOTE + "KO"), null);
  await own.send(server);
  assert.equal(value("note/AAPL"), "not sent");
  // With nothing left to send, the next person to sign in clears it away.
  own.ended();
  await own.signedIn("8", ben.server);
  assert.deepEqual([...store.kept.keys()].filter((key) => key.startsWith("own:7:")), []);
});

test("a visitor who keeps something is offered to sign in, and nobody else", async () => {
  const store = storage(), own = new Own(store), asked: string[] = [];
  own.onHere = (key) => asked.push(key);
  own.setItem("stock-flags", '{"AAPL":1}');
  own.setItem("timeframe", "W");
  await own.signedIn("7", account().server);
  own.setItem("stock-flags", '{"AAPL":2}');
  assert.deepEqual(asked, ["stock-flags"]);
});

test("what the account has no room for stays in this browser, and goes there once there's room", async () => {
  const { server, value } = account(), along = server.along;
  let full = true;
  server.along = async (items) => {
    await along(items.filter((one) => one.item !== "MSFT"));
    return { left: items.filter((one) => one.item === "MSFT") };
  };
  const put = server.put;
  server.put = async (id, one) => {
    if (full) throw new Refused(413, "There is no more room.");
    return put(id, one);
  };
  const { own } = await signedIn(server, { "stock-flags": '{"AAPL":1,"MSFT":2}' });
  assert.deepEqual([own.left(), own.unsent()], [["flag/MSFT"], []]);
  await own.fetch(server);
  assert.deepEqual(flags(own), { AAPL: 1, MSFT: 2 });

  own.setItem("stock-flags", '{"AAPL":1,"MSFT":3}');
  assert.equal(await own.send(server), "There is no more room.");
  assert.deepEqual([own.left(), own.onlyHere()], [["flag/MSFT"], ["flag/MSFT"]]);

  full = false;
  own.setItem("stock-flags", '{"MSFT":3}');
  await own.send(server);
  await own.send(server);
  assert.deepEqual([own.onlyHere(), value("flag/MSFT"), value("flag/AAPL")], [[], 3, null]);
});

test("many changes are one request, but for alerts; what there's no room for stays here and is told of", async () => {
  const { server, calls, value } = account();
  const { own } = await signedIn(server);
  own.setItem("stock-flags", '{"A":1,"B":2,"C":3}');
  await own.send(server);
  assert.deepEqual(calls.splice(0), ["many flag/A flag/B flag/C"]);
  own.setItem("stock-flags", '{"C":3,"D":4,"E":5}');
  own.setItem("stock-desk:alerts", '[{"symbol":"A","kind":"sma50","above":true,"target":null}]');
  const full: Server = { ...server, many: async (items) => {
    await server.many(items.filter((i) => i.item !== "E"));
    return { left: [{ kind: "flag", item: "E", error: "full" }] };
  }, put: (id, v) => (id === "flag/E" ? Promise.reject(new Refused(413, "full")) : server.put(id, v)) };
  assert.equal(await own.send(full), "full");
  assert.deepEqual([value("flag/A"), value("flag/D"), value("flag/E"), calls.includes("put alert/A sma50 above")], [null, 4, undefined, true]);
  assert.deepEqual([own.unsent(), own.left(), flags(own)], [[], ["flag/E"], { C: 3, D: 4, E: 5 }]);
});

test("many that can't be sent wait, and one changed meanwhile goes again", async () => {
  const { server, value } = account();
  const { own } = await signedIn(server);
  own.setItem("stock-flags", '{"A":1,"B":2}');
  await assert.rejects(own.send({ ...server, many: () => Promise.reject(new TypeError("no connection")) }));
  assert.equal(own.unsent().length, 2);
  let once = true;
  await own.send({ ...server, many: async (items) => {
    if (once) own.setItem("stock-flags", '{"A":5,"B":2}');
    once = false;
    return server.many(items);
  } });
  assert.deepEqual([value("flag/A"), value("flag/B"), own.unsent()], [5, 2, []]);
});
