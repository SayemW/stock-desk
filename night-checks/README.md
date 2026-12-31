# How I look at a night, a build and a split

Four small scripts, never to be merged. Run them from the repository's own folder, on this branch, after `npm ci`. None writes to the
repository, to GitHub or to the host, and none asks SEC.

| | what it says | takes |
|---|---|---|
| `night-checks/night-log.sh RUN` | the lines of a run's log that matter; without a number, of the newest "Daily data". Works for a first round's run, too | half a minute |
| `node night-checks/figures.mjs RWT 2026-12-31 2027-01-04` | earnings per share, share count and known splits of a stock in several days' releases | seconds |
| `node --import ./test/own-data.ts night-checks/live.ts RWT,WHLR` | what the app's own code makes of Yahoo's answer now, with nothing stored | seconds |
| `node night-checks/save.mjs FOLDER RWT` | keeps Yahoo's answers as they are, to try a rule on them later. The folder has to be outside the repository | seconds |

The last two show or keep Yahoo's prices: they stay on your own computer and go into no post, log or file here.

## What a good night looks like

- **First round** (about 21:25 UTC; an hour earlier in summer): "Sent, and looked at from outside." About 5,730 stocks have the day and 150 don't. The run
  "measure" beside it says an hour or two later how much the exact evening changed: closes by at most about 1%, hardly any rating by more than a point.
- **`early`** (about 23:00): "0 stocks keep older prices or figures".
- **`build`** (about 00:05): `"failed": 0`, and the companies that lost their newest earnings are none, or each has a reason.
- **`night`** (about 00:48): as `early`.
- **The morning night** (started 09:17, online about 10:00): the day is in for nearly all, 5,885 of 5,886 on 30 December, as Yahoo gives the days without a trade only then.

**Lines that look bad and aren't:** "Their last days alone came …" names stocks around a split, or some that Yahoo cuts short for an evening. "11 of those
traded on each of the 5 sessions before": Yahoo has a few shares and no price for them that day. A failed `first.yml` doesn't matter, as `early` comes in its place.

## A split

Yahoo does it in one of two ways, and both are in the code:
1. **The old prices are on the new shares hours before the bell,** and the split is listed only from the bell on (LGHL). The log says "On the shares of a split after … already".
2. **The older days are gone** from about 06:00 UTC on, and only the last one comes (ONCY, RENX, SLBT, VRAX). The split is listed from about 12:00. The older days came back within days.

On the day itself: price, chart, earnings per share and share count have to be on the same shares. After the evening's build the split is among the "splits
known" of `figures.mjs`. A share count from before the split has no market value until a new one is filed: a dash there is right.
