# Looking at a split

Scripts of sunny-lark-58, for whoever takes over. This branch is never merged. Run them from the top of a checkout of today's main with this folder copied in, so that it's main's code that is tried.

| script | says | takes |
|---|---|---|
| `split.mts RWT:5 AAPL` | what the app's own code shows of a stock now: row, chart, first 5-minute bar, and whether the split is in the change | seconds |
| `listed.mts RWT` | which of Yahoo's answers list the split, and on which shares their closes are | seconds |
| `suite.sh 8 4` | the whole unit suite in eight parts, four at once, with each part's count | 3 to 4 minutes |

## When to look
1. **The evening before,** for a price to compare with.
2. **Five minutes after the bell** (9:35 AM ET). Until about 9:45 AM ET Yahoo has the open of the session before for NYSE stocks.
3. **After the first round** (about 4:30 PM ET): the published files, and the log's line "Their last days alone came, put behind the stored ones".
4. **After the evening's build:** earnings per share, share count and price have to be on the same shares. A share count from before a reverse split gives a dash until the next report. That's meant.

## What is no fault
- Yahoo often gives one day alone for a stock on its split's day. The app keeps its stored days and puts them on the new shares once the split is listed.
- A split that isn't listed yet, with prices still on the old shares: nothing is wrong until the two differ.
- A stock that hasn't traded yet stays at its last close.

## If the split is in the change
Look with `listed.mts` whether Yahoo lists it. If it does, the fault is ours. If it doesn't by the evening, and the company's own release gives the ratio, it takes a row in `corrections.ts`, as for MTXL (#638).
