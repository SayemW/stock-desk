# The chart while the market is open

Not part of the app: what calm-badger-25 looked at in the first minutes after the bell, and before a change to the lines on the chart. On a branch only, never to be merged.

**An app of your own first,** from this folder with `npm ci` done:

```
node scripts/build.ts
DATA_DIR=some-folder PORT=4725 node src/server/main.ts     # SITE names another address for the scripts
```

**With real trades,** 14:30 to 21:00 UTC. The bell is at 14:30, in summer at 13:30.

```
node opening-checks/live.ts nvda.jsonl NVDA D,W,5 20       # a minute: days, weeks, 5 minutes, 20 s each
node opening-checks/judge.ts nvda.jsonl                    # on the same day
node opening-checks/opens.ts KO JPM CVX AAPL NVDA
node opening-checks/steps.ts
```

- `judge.ts`: "off" has to be 0. "Lines with it" may be fewer than "price changed": a cent moves no digit of some. "With no answer near" says that they go with the trades and don't wait for the server. A quiet stock repeats the same trade for a while, so take a busy one.
- `opens.ts`: in the first 15 minutes or so the chart says "O —" for stocks of NYSE and its sisters, as Yahoo still has yesterday's opening price; `server` is that old one. From about 14:46 all three agree. Nasdaq's are right at once.
- `steps.ts`: each strip keeps its height, so only one row of heights a line. On 30 December: 40 ms without, 80 ms with nine on. On a very busy computer ten times that, so look at `uptime` first.
- The fifth word of `live.ts` names other indicators, up to six: `"hma donchian stochRsi williams"`. Those that need the volume can't be judged by it.

**With made-up trades,** at any hour, after a change in `src/web/indicators.ts`, `src/web/other-lines.ts`, `src/shared/indicators.ts` or `more-*.ts`, or a newer `trading-signals`:

```
node --import ./test/own-data.ts --test opening-checks/own-lines.test.ts                 # no line with BAD
SHARD=0/4 node --import ./test/own-data.ts --test opening-checks/more-lines.test.ts      # the same with 1/4, 2/4, 3/4
node opening-checks/speed-with-strips.ts
```

One after the other: each of them builds the page anew in this folder. `speed-with-strips.ts` tells the processor's time, on 30 December about 19 ms a step without strips and 23 with three. On a very busy computer it was 54 and 61: compare with main on the same computer, by turns, never with a number from another day.
