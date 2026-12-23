# Speed

`npm run speed` builds the app, starts it on the stored data, drives it in a real browser at 1440x900
and prints a table. It needs Chrome or Chromium installed (`BROWSER` names another program of that family),
as `npm run test:page` does, the tests of the page on made-up stocks. It takes about a minute. Point `DATA_DIR` at a copy of the full data, not at the one you use:

```sh
DATA_DIR=/path/to/copy npm run speed
```

It never downloads all stocks, but prices older than a day are fetched again for the six stocks it
switches between, before anything is timed.

The goals for the online version, and what the free host allows, are in `scripts/goals.ts`. CI fails when the
page itself gets too large, or when a day of five hundred ordinary visitors, or of forty heavy ones, would take more than half of what is free. That sum,
with its assumptions, is `scripts/day-cost.ts`; `node scripts/day-cost.ts` prints it.

## Fifty switches at five per second

Run `npm run speed:page` with Chromium installed. It uses a fresh profile at 1440×900 and an
isolated local server with made-up prices (505 weekdays per stock) and company filings.
No market download is needed. After the first stock loads, the test waits four seconds
to let startup work and the deferred panel script finish. Fifty ArrowDown
events then go to fifty distinct stocks in list order, one every 200 ms.

Each clock starts at the scheduled key time, so a busy page cannot improve its score by
slowing the input. The test checks the symbol, watches for the chart to leave its waiting
state with a populated legend and for annual figures and a numeric RS Rating, then samples after
an animation frame. These are page signals for rendering, not a pixel comparison.
A stock skipped before the sample counts as a miss. The 95th percentile is the 48th
of 50 times, counting missing views last.

The command fails below 48 charts or 48 sets of figures within 50 ms.
Run separately from CI and other jobs because machine load affects both times.
The command prints the one-minute system load and available CPU count before and after
the switches. Windows does not provide this load average. A one-minute average can hide
short bursts of work, so repeat the run on a quiet machine before comparing changes.
Earlier runs without the four-second pause included more startup work.

## First visit, offline return and live prices

Run `npm run speed:visit` on the same local setup. Chromium requests a 25 Mbps connection
with 40 ms latency and no CPU slowdown. This is a simulation. A visit needs the chart,
company title, ratings, fiscal years and table. The targets are 1.5 seconds for the first
visit and 200 ms to open a stock outside the starter list. The test then removes the 40 ms delay to model a home server. A saved price screen, sorting
by price and filtering to flagged stocks each have 50 ms. The fixture has 13 stocks.

For 12 seconds a simulated open market gives a fresh price every time the app asks.
The test checks the displayed price every 100 ms. Its age should stay under 10 seconds.
A reading near 12 seconds is a lower bound. With one request per minute the displayed quote can age for about a minute between requests, and real trades can be older. For the offline check a separate browser uses a simulated signed-in account and waits for the page to be cached. The fixture stops the server, checks that an uncached
request fails and gives the page 500 ms to reopen offline. The command exits with a
failure if any target in `scripts/goals.ts` is missed. A failed offline visit is reported as unavailable.

For the hosted version, the owner can use the browser's Performance panel while signed in.
Record a reload, open a stock outside the list, then run a screen and sort it. Stop recording.
Read the time from each input to the frame showing the new result in the screenshot strip.
For an offline check choose Offline in Network, reload, then restore the connection.
Share only timings. Traces and screenshots may contain private account and list data.

## Reading it

- **Goal online**: what the ready-made version is to reach. The app on one's own computer is measured
  against it meanwhile. "First visit, slow line and processor" starts with an empty cache, 10 Mbit/s with
  40 ms of delay and a processor four times slower. It has no goal of its own yet.

- **Median, slowest**: from the action until the result is painted, which is what a person waits for.
  Anything else the computer is doing makes these longer.
- **Work**: processor time used by the page's main thread (for the server's start, by the whole server).
  Other programs disturb it less, though a very busy computer still raises it. When comparing two
  versions, run them in turn, at least twice each, and trust a difference only if both columns show it.
- A median of an even number of times is the upper of the middle two: the fourth of six.
- The work of a switch takes in the 300 ms after it, for whatever the page still does then.
- "Not seen yet" is a stock's first showing since the page was opened; the server has its data already.
  "Everything" is prices, name, ratings and fiscal years.
- The six stocks are fetched before anything is timed, so waiting for Yahoo and SEC isn't in the table. A
  stock the server hasn't fetched lately takes that wait on top: see "Stepping through a list".

## 22 December 2026, evening

Commit da43514, before the speed work, against 3ce5014. One run of each on a quiet machine (load about 2),
one on a busy one (load about 11). Each cell has quiet, then busy.

| | Before | After | Work before | Work after |
|---|---|---|---|---|
| First page: prices drawn | 724, 1082 ms | 255, 552 ms | | |
| First page: name, ratings and years too | 850, 1297 ms | 272, 584 ms | 377, 535 ms | 219, 295 ms |
| Switch to a stock not seen yet: everything | 596, 667 ms | 115, 222 ms | 255, 309 ms | 81, 197 ms |
| Switch to a stock seen before: everything | 391, 432 ms | 69, 136 ms | 221, 236 ms | 89, 187 ms |
| Run a screen of seven rules | 108, 163 ms | 45, 54 ms | 103, 131 ms | 11, 24 ms |
| Open every stock in the table | 925, 1538 ms | 63, 81 ms | 884, 1491 ms | 18, 32 ms |
| Sort every stock | 695, 891 ms | 17, 17 ms | 699, 901 ms | 8, 15 ms |
| Scroll a screenful, slowest of 20 (work: all 20) | 34, 41 ms | 23, 25 ms | 210, 333 ms | 47, 113 ms |
| Server ready, with every rating | 6.3, 12.0 s | 3.7, 5.2 s | 7, 11 s | 3, 6 s |
| Server memory once ready | 469, 391 MB | 411, 330 MB | | |
| Script (zipped) | 246 KB (85) | 268 KB (92) | | |

### Stepping through a list

Arrow down through nine stocks the server hadn't fetched, resting 1.5 s on each, with and without asking
for the next stock ahead. Two runs of each in turn, load 6 to 8, each through its own stretch of a report;
each cell has the medians of the two. Measured by hand, not by `npm run speed`.

| | Without | Ahead |
|---|---|---|
| Prices drawn | 230, 231 ms | 35, 36 ms |
| Everything | 886, 655 ms | 48, 77 ms |

The first stock, and any that is left before the next one has come, still take as long as without. The page
keeps its last 60 answers, about fifteen stocks, where it used to keep all of them until it was closed.

## 22 December 2026, morning

Commit da43514, before the speed work, against bba0e1f. Two runs of each in turn, on a shared 10-core
machine without a graphics card, with load between 10 and 16. Each cell has the medians of the two runs.

| | Before | After | Work before | Work after |
|---|---|---|---|---|
| First page: name, ratings and years too | 1339, 2929 ms | 687, 2033 ms | 612, 959 ms | 511, 1221 ms |
| Switch to a stock not seen yet: prices drawn | 1389, 1141 ms | 191, 284 ms | | |
| Switch to a stock not seen yet: everything | 1651, 1412 ms | 359, 511 ms | 617, 674 ms | 340, 490 ms |
| Switch to a stock seen before: everything | 868, 865 ms | 243, 396 ms | 573, 502 ms | 225, 360 ms |
| Run a screen of seven rules | 102, 449 ms | 44, 38 ms | 100, 236 ms | 14, 11 ms |
| Open every stock (5,911) in the table | 896, 3472 ms | 102, 70 ms | 854, 2376 ms | 43, 18 ms |
| Sort every stock | 681, 2711 ms | 18, 17 ms | 680, 2192 ms | 20, 14 ms |
| Scroll a screenful, slowest of 20 (work: all 20) | 28, 92 ms | 26, 24 ms | 216, 495 ms | 59, 41 ms |
| Server ready, with every rating | 8.3, 14.0 s | 9.4, 15.3 s | 9, 14 s | 10, 15 s |
| Server memory once ready | 314, 311 MB | 326, 315 MB | | |
| Script (zipped) | 246 KB (85) | 256 KB (88) | | |

What most likely did it: the table draws only the rows in view (#76), and a stock's ratings no longer
read every stored price again (#67), which had also held up its prices. The other changes in between
weren't timed one by one. What didn't change: the server's start, its memory, and the first page, whose two
runs differ more from each other than before from after.
