import assert from "node:assert/strict";
import { test } from "node:test";
import { expect, forgetValues, get, getHistory, getValues } from "../src/web/kept.ts";

// A browser that holds nothing yet.
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });

test("answers are kept, the ones unused for longest are let go, and a failed one is asked for again", async (t) => {
  const asked: string[] = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", (url: string) => {
    // No ready-made files here: the server is asked.
    if (url === "/n/current") return Promise.resolve(new Response("", { status: 404 }));
    asked.push(url);
    return Promise.resolve(Response.json({ url, bars: [] }, { status }));
  });
  expect("A");
  await getHistory("A");
  assert.deepEqual(asked, ["/api/history/A", "/api/financials/A", "/api/values/A"], "the prices asked for ahead are used");

  for (let i = 0; i < 73; i++) {
    await get(`row/${i}`);
    await getHistory("A");
  }
  asked.length = 0;
  await getHistory("A");
  await get("row/72");
  assert.deepEqual(asked, []);
  await get("financials/A");
  assert.deepEqual(asked, ["/api/financials/A"]);

  status = 502;
  await assert.rejects(get("news/A"));
  status = 200;
  await get("news/A");
  assert.equal(asked.filter((url) => url === "/api/news/A").length, 2);
});

test("a stock's ratings that were asked for ahead are used, and asked for again once there are new ones", async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url === "/n/current") return Promise.resolve(new Response("", { status: 404 }));
    asked.push(url);
    return Promise.resolve(Response.json({ url, bars: [] }));
  });
  expect("B");
  await getValues("B");
  assert.deepEqual(asked, ["/api/history/B", "/api/financials/B", "/api/values/B"]);
  forgetValues();
  await Promise.all([getValues("B"), getHistory("B")]);
  assert.deepEqual(asked.slice(3), ["/api/values/B"], "the prices are still kept");
});

test("figures that are only for until the real ones are there aren't kept", async (t) => {
  let coming: true | undefined = true, asked = 0;
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url === "/n/current") return Promise.resolve(new Response("", { status: 404 }));
    asked++;
    return Promise.resolve(Response.json({ quarters: [], years: [], note: null, coming }));
  });
  await get("financials/C");
  coming = undefined;
  await get("financials/C");
  await get("financials/C");
  assert.equal(asked, 2);
});
