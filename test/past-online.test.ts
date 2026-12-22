import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { Hono } from "hono";
import { pastRoutes } from "../src/functions/past.ts";
import { daySql, forgetSql } from "../src/server/past-sql.ts";
import { pastOf } from "../src/shared/ready-past.ts";
import { testD1, wholeTables } from "./d1.ts";

/** It hardly gets smaller by zipping, so that it takes several parts. */
const file = { table: { asOf: "2026-12-01", names: Array.from({ length: 9000 }, (_, i) => `Zürich ${Math.sin(i)}`) }, reports: {}, splits: {} };
const zipped = gzipSync(JSON.stringify(file));

function host(isIn = true) {
  const asked: string[] = [], { d1, sqlite } = testD1({ asked, folder: "migrations-past" });
  const byTicket = async (c: { json(body: unknown, status: number): Response }, next: () => Promise<void>) => (isIn ? next() : c.json({ error: "Please sign in." }, 401));
  const app = new Hono().route("/", pastRoutes(d1, { byTicket } as unknown as Parameters<typeof pastRoutes>[1]));
  return { sqlite, asked, ask: (day: string) => app.request(`https://desk.example/n/past/${day}`) };
}

test("a past day comes back from the database as it was, and is kept for good", async () => {
  const { sqlite, ask, asked } = host(), sql = daySql("2026-12-01", zipped);
  sqlite.exec(sql);
  sqlite.exec(sql);
  const statements = sql.split("\n");
  assert.ok(statements.length > 3 && statements.every((s) => s.length < 100_000), "no statement is too long for the host");
  const answer = await ask("2026-12-01");
  assert.match(answer.headers.get("cache-control")!, /^private.*immutable$/);
  assert.deepEqual(await pastOf(answer), file);
  assert.deepEqual(asked.flatMap((one) => wholeTables(sqlite, one)), []);
});

test("one that's only there in part, or not at all, isn't given out", async () => {
  const { sqlite, ask, asked } = host();
  sqlite.exec(daySql("2026-12-01", zipped));
  sqlite.exec("DELETE FROM past_days WHERE part = 1");
  for (const day of ["2026-12-01", "2026-12-02"]) assert.deepEqual([(await ask(day)).status, (await ask(day)).headers.get("cache-control")], [404, "no-store"]);
  asked.length = 0;
  assert.equal((await ask("latest")).status, 404);
  assert.deepEqual(asked, []);
});

test("nobody gets one without signing in", async () => {
  const { sqlite, ask, asked } = host(false);
  sqlite.exec(daySql("2026-12-01", zipped));
  assert.equal((await ask("2026-12-01")).status, 401);
  assert.deepEqual(asked, []);
});

test("days that can't be shown any more are cleared away, and a name that isn't a day makes no statement", async () => {
  const { sqlite, ask } = host();
  sqlite.exec(daySql("2025-12-19", zipped) + daySql("2025-12-22", zipped) + forgetSql("2025-12-22"));
  assert.deepEqual([(await ask("2025-12-19")).status, (await ask("2025-12-22")).status], [404, 200]);
  assert.throws(() => daySql("2026-12-01'; DROP TABLE people; --", zipped), /A day is written/);
});

test("at home the same function reads the plain answer", async () => {
  assert.deepEqual(await pastOf(Response.json(file)), file);
});
