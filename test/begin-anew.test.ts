// When an open page takes a newer build of itself, with a page that is only made up. In a browser: test/page/upload.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";

const MINUTE = 60_000;
const state = { online: "one", typing: false, reloads: 0 };
const kept = new Map<string, string>();
Object.assign(globalThis, {
  document: {
    querySelector: (what: string) => (what.startsWith("meta") ? { content: "one" } : null),
    get activeElement() { return { matches: () => state.typing }; },
  },
  sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) },
  location: { reload: () => { state.reloads++; } },
  fetch: async () => (state.online ? Response.json({ build: state.online }) : new Response(null, { status: 404 })),
});
const { mustBeginAnew } = await import("../src/web/build.ts");
const settled = () => new Promise((done) => { setImmediate(() => setImmediate(done)); });

test("a page that can't read the newest night looks each minute for its newer build, and leaves whoever is typing alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const minute = async () => { t.mock.timers.tick(MINUTE); await settled(); };
  mustBeginAnew();
  mustBeginAnew();
  await settled();
  state.online = "";
  await minute();
  assert.equal(state.reloads, 0, "the same build, and then no answer");
  Object.assign(state, { online: "two", typing: true });
  await minute();
  assert.equal(state.reloads, 0);
  state.typing = false;
  await minute();
  assert.equal(state.reloads, 1);
});
