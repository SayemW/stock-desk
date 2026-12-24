import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { easternHour, easternTime, timeOfDay } from "../src/shared/eastern.ts";
import { messageOf } from "../src/functions/timed.ts";
import { momentText } from "../src/web/format.ts";
import { wallClock } from "../src/web/intraday-chart.ts";
import { UsedUp } from "../src/web/own.ts";

test("a time is New York's, in twelve hours, with ET in winter and in summer", () => {
  assert.deepEqual([0, 5, 570, 720, 785, 1439].map(timeOfDay), ["12:00 AM", "12:05 AM", "9:30 AM", "12:00 PM", "1:05 PM", "11:59 PM"]);
  assert.equal(easternTime(Date.parse("2026-12-22T21:00:00Z")), "4:00 PM ET");
  assert.equal(easternTime(Date.parse("2026-07-01T20:00:00Z")), "4:00 PM ET");
  assert.deepEqual(["2026-12-22T23:00:00Z", "2026-12-22T22:30:00Z", "2026-12-23T00:00:30Z"].map((at) => easternHour(Date.parse(at))), ["6 PM ET", "5:30 PM ET", "7 PM ET"]);
});

test("a reader in Los Angeles, Berlin or Tokyo sees the same words", (t) => {
  const before = process.env.TZ, at = Date.parse("2026-12-22T15:35:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: at });
  t.after(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });
  for (const zone of ["America/Los_Angeles", "Europe/Berlin", "Asia/Tokyo"]) {
    process.env.TZ = zone;
    assert.equal(momentText(wallClock([{ at: at / 1000 }])[0]!), "Tue 22 Dec, 10:35 AM ET", zone);
    assert.match(new UsedUp().message, /It goes on at 7:00 PM ET\.$/, zone);
    assert.equal(messageOf({ symbol: "A", kind: "price", above: true } as never, { at, level: 1 }).body, "At 10:35 AM ET", zone);
  }
});

/** `calendar.ts` works out New York's clock for all; the others name a day, and in a zone that is given. */
test("no other place writes a time in a way of its own", () => {
  const root = new URL("../", import.meta.url), found: string[] = [];
  for (const folder of ["src/web/", "src/shared/", "src/functions/", "src/server/"]) {
    for (const name of readdirSync(new URL(folder, root), { recursive: true }) as string[]) {
      if (!/\.(ts|html)$/.test(name) || folder + name === "src/shared/calendar.ts") continue;
      const text = readFileSync(new URL(folder + name, root), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      for (const line of text.split("\n")) {
        const own = /toLocaleTimeString|toDateString|toTimeString|\.get(Hours|Minutes|Date|Day)\(|\bhour: "|timeStyle|in New York|New York time|midnight UTC|time zone|\b(EST|EDT)\b/.test(line);
        const zoneless = /toLocaleDateString|DateTimeFormat\(/.test(line) && !/timeZone/.test(line);
        if (own || zoneless) found.push(`${folder}${name}: ${line.trim().slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(found, []);
});
