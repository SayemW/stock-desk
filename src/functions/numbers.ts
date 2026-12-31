// The owner's page of numbers, /numbers. For everybody else there is no such page.
import { Hono } from "hono";
import { html } from "hono/html";
import type { Database } from "./d1.ts";
import type { Sessions } from "./sessions.ts";
import { readNumbers, type DayNumbers, type Numbers } from "./visits.ts";
import { sessionToken, type whoAsks } from "./who.ts";

const WIDTH = 640, HEIGHT = 140, LEFT = 30, TOP = 10, BOTTOM = 20;
const short = (day: string) => new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const several = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** People active on each day, as a line; pointing at a day says its number. */
function chart(days: readonly DayNumbers[]) {
  const inOrder = days.toReversed(), most = Math.max(1, ...days.map((d) => d.active)), step = (WIDTH - LEFT - 10) / (days.length - 1);
  const x = (i: number) => LEFT + i * step, y = (n: number) => HEIGHT - BOTTOM - (n / most) * (HEIGHT - BOTTOM - TOP);
  const line = inOrder.map((d, i) => `${x(i).toFixed(1)},${y(d.active).toFixed(1)}`).join(" ");
  return html`<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" role="img" aria-label="People active on each of the last 30 days; the table below has the numbers" font-size="11" fill="var(--dim)">
    ${[0, most].map((n) => html`<line x1="${LEFT}" x2="${WIDTH - 10}" y1="${y(n)}" y2="${y(n)}" stroke="var(--line)"/><text x="${LEFT - 6}" y="${y(n) + 4}" text-anchor="end">${n}</text>`)}
    <text x="${LEFT}" y="${HEIGHT - 4}">${short(inOrder[0]!.day)}</text><text x="${WIDTH - 10}" y="${HEIGHT - 4}" text-anchor="end">${short(inOrder.at(-1)!.day)}</text>
    <polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    ${inOrder.map((d, i) => html`<rect x="${x(i) - step / 2}" y="0" width="${step}" height="${HEIGHT}" fill="transparent"><title>${short(d.day)}: ${d.active} active, ${several(d.visits, "visit", "visits")}</title></rect>`)}
  </svg>`;
}

export const numbersPage = ({ people, week, month, days }: Numbers) => html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Stock Desk · Numbers</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css">
</head>
<body class="help">
<main>
  <a class="brand" href="/"><img src="/logo.svg" alt="" width="24" height="24">Stock Desk</a>
  <h1>Numbers</h1>
  <p>Only you can open this page.</p>
  <table style="width: auto">
    <tr><td class="text">Signed up in total</td><td>${people}</td></tr>
    <tr><td class="text">Active today</td><td>${days[0]!.active}</td></tr>
    <tr><td class="text">Active in the last 7 days</td><td>${week}</td></tr>
    <tr><td class="text">Active in the last 30 days</td><td>${month}</td></tr>
  </table>
  <h2>Active each day</h2>
  ${chart(days)}
  <h2>The last 30 days</h2>
  <table>
    <tr><th class="text">Day</th><th>New</th><th>Active</th><th>Visits</th></tr>
    ${days.map((d) => html`<tr><td class="text">${short(d.day)}</td><td>${d.made}</td><td>${d.active}</td><td>${d.visits}</td></tr>`)}
  </table>
  <p>A visit begins with the first request after half an hour without one. Days are those of Eastern time (ET). Deleted accounts stay in the numbers of their days, and in none of those at the top but today's.</p>
</main>
</body>
</html>`;

export function numbersRoutes(db: Database, sessions: Pick<Sessions, "find">, { byAddress }: Pick<ReturnType<typeof whoAsks>, "byAddress">) {
  const app = new Hono();
  app.get("/numbers", byAddress, async (c) => {
    const person = await sessions.find(sessionToken(c));
    if (!person?.isOwner) return c.notFound();
    return c.html(numbersPage(await readNumbers(db)), 200, { "cache-control": "no-store" });
  });
  return app;
}
