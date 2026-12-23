import assert from "node:assert/strict";
import { test } from "node:test";
import { expect, get, getHistory } from "../src/web/kept.ts";

// A browser that holds nothing yet.
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });

test("answers are kept, the ones unused for longest are let go, and a failed one is asked for again", async (t) => {
  const asked: string[] = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", (url: string) => {
    // No ready-made files here: the server is asked.
    if (url === "/n/current") return Promise.resolve(new Response("", { status: 404 }));
    asked.push(url);
    return Promise.resolve(Response.json({ url }, { status }));
  });
  expect("A");
  await getHistory("A");
  assert.deepEqual(asked, ["/api/history/A", "/api/financials/A"], "the prices asked for ahead are used");

  for (let i = 0; i < 59; i++) {
    await get(`row/${i}`);
    await getHistory("A");
  }
  asked.length = 0;
  await getHistory("A");
  await get("row/58");
  assert.deepEqual(asked, []);
  await get("financials/A");
  assert.deepEqual(asked, ["/api/financials/A"]);

  status = 502;
  await assert.rejects(get("news/A"));
  status = 200;
  await get("news/A");
  assert.equal(asked.filter((url) => url === "/api/news/A").length, 2);
});
