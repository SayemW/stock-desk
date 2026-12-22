# Speed

`npm run speed` builds the app, starts it on the stored data, drives it in a real browser at 1440x900
and prints a table. It needs Chromium (`BROWSER` names another program of that family) and takes about
a minute. Point `DATA_DIR` at a copy of the full data, not at the one you use:

```sh
DATA_DIR=/path/to/copy npm run speed
```

It never downloads all stocks, but prices older than a day are fetched again for the six stocks it
switches between, before anything is timed.

## Reading it

- **Median, slowest**: from the action until the result is painted, which is what a person waits for.
  Anything else the computer is doing makes these longer.
- **Work**: processor time used by the page's main thread (for the server's start, by the whole server).
  Other programs disturb it less, though a very busy computer still raises it. When comparing two
  versions, run them in turn, at least twice each, and trust a difference only if both columns show it.
- A median of an even number of times is the upper of the middle two: the fourth of six.
- The work of a switch takes in the 300 ms after it, for whatever the page still does then.
- "Not seen yet" is a stock's first showing since the page was opened; the server has its data already.
  "Everything" is prices, name, ratings and fiscal years.

## 22 December 2026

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
