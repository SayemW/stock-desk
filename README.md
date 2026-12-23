# <img src="src/web/logo.svg" alt="" width="32" height="32"> Stock Desk

[![Daily data](https://github.com/SayemW/stock-desk/actions/workflows/daily.yml/badge.svg)](https://github.com/SayemW/stock-desk/actions/workflows/daily.yml)

A web app for people who pick US growth stocks: one screen with a chart, the company's earnings and
sales beside it, our own ratings, and screens and lists to flip through quickly. It runs on your own
computer with one command, for your own use, and needs no account or key.

The name, logo, colors, icons, styling and wording are our own: nothing is copied from another
product, in looks, text or data.

Everything happens on one screen, so nothing has to be opened to compare stocks: the chart on top with
the company's figures beside it, the table of stocks below, and panels that open at the side.

## Run it

You need git and [Node](https://nodejs.org) 22.18 or newer (`node --version` says which you have).

```sh
git clone https://github.com/SayemW/stock-desk.git && cd stock-desk
./start
```

Then open http://localhost:4600. The first start installs the packages (about 270 MB) and builds the
page, which took a few seconds in our test. `Ctrl+C` in the terminal stops the app, `./start` starts it
again, and `git pull` before that gets the newest version. Without a Unix shell, as on Windows, use
`npm install` and then `npm start`; we haven't tried it there.

Tried in Chromium 161 and Firefox 153, both on Linux. Not tried: Safari, and any browser on Windows or a Mac.

**What you see, and when:**

- **Within seconds:** the chart, earnings, sales and ratings of any stock you open. The ratings are the
  ones this project publishes once a day, and the top bar says of which day.
- **After about 40 minutes:** reports, screens, the table's other columns and past days, for all stocks.
  They need two years of prices for each stock, which the app downloads from Yahoo in the background
  (slow on purpose: Yahoo refuses fast callers). The top bar says how far it is. Until it's done,
  reports are marked "Partial". You can close the app; it carries on where it stopped.
- **From then on:** the app works out its own ratings from those prices. While it runs, it looks every
  hour for new prices and published data.

Everything is kept in `data/`, a few hundred MB. Your lists are there too, and no download touches them.

The published data holds every company's figures and the ratings, about 3 MB, checked against its
checksums and put in place all at once. If that fails, the data already here stays in use. Only when it's
missing or more than two sessions late does the app get the figures from SEC itself. The first time that
takes an hour or two and a few GB of download, little of it kept; later only new filings are fetched.

Two settings turn downloads off: `PUBLISHED=0` the published data, and `BULK=0` everything for all stocks.
With `BULK=0` reports and rankings come from what is already stored, as of its latest day.

SEC asks automated clients to say who to contact. Most company figures come through without it, but
if some are missing, start with your own address, which is sent to SEC and nowhere else:

```sh
SEC_CONTACT=you@example.com ./start
```

While the market is open, the open stock and the table rows in view follow the price about once a
minute, from a few Yahoo requests that all tabs share; the top bar says when the newest price is
from. After the close and before the open, only the open stock is asked for, for its price outside
regular trading; once those hours are over, once an hour. Nothing is asked for while the page is
hidden. Ratings stay as of the last download's close.

Other settings: `PORT` (4600), `HOST` (127.0.0.1), `DATA_DIR` (`data`), `PUBLISHED` (this project's releases).

## About the figures

Earnings per share are GAAP diluted EPS as filed with SEC, not adjusted ("non-GAAP") EPS: SEC's data
doesn't carry adjusted figures, and we haven't found a free source for them that needs no key.
A company that reports in another currency has its figures in that one, per ordinary share, and no P/E or
price to sales, as the price is in dollars.

Reports above the table use stocks with prices on the latest stored session. New highs exceed every
high in the preceding 252 sessions and are sorted by daily price change. Biggest volume rises lists
stocks above their prior 50-session average volume, largest percentage increase first.
Just reported earnings lists results announced (8-K item 2.02) from a week before the latest session
on; growth stays blank until the figures are in SEC's data. All reports leave out stocks under $10 or
with an average of less than 100,000 shares a day over the preceding 50 sessions.

## Working on it

`npm test`, `npm run typecheck`, `npm run lint`; CI runs all three and the build. Lint holds each file
to 400 lines and each function to 60 lines, complexity 15, 5 arguments and nesting 4, and fails on
any warning. There are no exceptions: don't add one. `src/server` gets and serves the data, `src/web` is the screen, and
`src/shared` is what both use: the types and the arithmetic on price bars.

Nearly all weights and limits of the ratings are in `src/shared/formulas.ts`. The steps are beside it:
`strength.ts` (RS Rating), `group-index.ts` (industry groups), `earnings-rating.ts` (EPS Rating),
`company-ratings.ts` (sales, margins and return on equity), `pressure.ts` (pressure from price and
volume, which isn't shown but counts in the Composite Rating) and `combined.ts` (Composite Rating).
What each is called on the page is in `src/shared/names.ts`.
`company-shares.ts` says which stocks the others are rated against. To see what a change does to all stocks,
run `npm run ratings -- save before.json` first and `npm run ratings -- compare before.json NVDA` after
it. Both read the stored data (`DATA_DIR`) and take about ten seconds.

`npm run reference -- reference.csv` compares all ratings with another source's, from a file of yours, and
tries other rules on one half of the stocks and judges them on the other. The file needs a column for the
symbol and any of: strength over 12, 6 and 3 months, earnings, overall (1 to 99), and letters for business,
industry and buying. Say what a column is with `--as "Its name=buying"` if it isn't recognised. It
works without the network, on a copy of `DATA_DIR`. The answer goes into `reference-result.txt`, which names some of
the stocks with the other source's ratings. Git ignores both files if they are called that and lie here.

`npm run speed` times the app in a real browser; [docs/speed.md](docs/speed.md) says how and has the results.

What would stop by itself if nobody worked on the app any more, and what to do then: [docs/what-ends.md](docs/what-ends.md).

## What it does

### Finding and flipping through stocks
- Search by symbol or company name: just start typing, anywhere on the page.
- Screens (saved sets of rules, in folders), lists, and reports, each opening as a table.
  Choose Screens… to combine ratings, quarterly growth, industry ranks, market value and other measures.
  Set minimums, maximums, grades, dates or yes/no conditions. Add a period measure again to compare
  different windows. The count beside each rule shows how many stocks still match. Missing values fail
  that rule. Select a rule to edit it. Save and run stores screens in this browser. Stars save immediately.
  Dollar and share amounts accept K, M, B and T (for example, 500M or 10B). Checklist uses the selected stock’s chart data and shows when the last screen used another date.
- The table sorts, lets you choose, save and lock columns, and exports as CSV. Keys 1 to 5 put
  coloured flags on stocks, which it filters and sorts by. Many rows can be selected and flagged,
  listed or copied at once.
  Every table shows each stock's Composite, RS and EPS Ratings
  once all figures are in.
  Print table, in the table's menu, puts all its rows on paper, and the printer among the chart's tools puts the chart with the
  stock's header on one page. The browser's own Print takes the table where it fills the window, and
  the chart otherwise.
- Selecting a row changes the chart. Play steps through the rows by itself.
- Drag the line over the table to make it higher or lower, down to its title row.

### The chart
- Daily, weekly and monthly, from the first trading day on, and 1, 5, 15, 30 and 60 minutes a bar as far
  back as the data goes: about a week, two months and, by the hour, three years.
  The chart reopens on the timeframe last used, and another stock or timeframe shows with bars as wide
  and as far from the latest one as you left them.
  Under the volume, a box for each quarter: its GAAP EPS and sales against the same quarter a year before,
  with the change and the after-tax margin (fiscal years on the monthly chart).
  Compare with up to three other stocks or indexes, each scaled to meet this one at the left of
  the view.
- Price bars, candles or a line of closes, volume, the averages of 50 and 200 days (10 and 40 weeks,
  10 months, 50 bars within a day), the S&P 500, and the RS line: the stock's price
  divided by the S&P 500, with the RS Rating at its end.
- The line between prices and volume stays where you drag it. On a low chart the quarters' figures go
  first, then the volume, so that the price bars keep the room.
- Highs and lows marked with their prices, and earnings dates with the change; pointing at one opens a card
  with the quarter's EPS and sales. Under Indicators you can
  switch on splits, the first trading day, an index's days of heavy selling, and average volume.
- A quarter that's reported but not in SEC's data yet has its box all the same: "reported 9 Dec, figures to follow".
- Five colours of your choice, for the bars and lines. Ours can be told apart by people who don't see
  red and green apart, which a test measures.
- Over the chart, the company at a glance: last price and change, volume against its
  50-day average, average volume in shares and dollars, distance from the 52-week high, average daily
  range, market value, and the industry group with its rank among all groups.
- Drawing tools, comparing stocks, a crosshair.
- Layouts kept under a name, in the table's menu: chart type, indicators, timeframe, columns,
  the open side panel, and what was made smaller or put away.
- Indicators to add over or under the prices, on every timeframe: simple and exponential averages, bands, RSI, MACD
  and average true range, each with lengths of your choice.
- Seeing everything as it was on a past day of the last year: prices, RS Ratings, tables, screens
  and reports, with only the figures that were out by then.

### The company
- Yearly and quarterly earnings per share and sales, with the change from a year before.
- Ratings from 1 to 99 against US-listed companies: RS Rating (12 months, and one each for 6 and 3),
  EPS Rating, and the Composite Rating, which combines these (the 12-month RS Rating only) with the
  letter below, the rank of the industry group, buying and selling pressure from price and volume, and
  the distance from the 52-week high. The EPS Rating uses the official figures filed with SEC, one-off items included.
  Where SEC's data has no earnings per share for a company, such as V, they are estimated from its
  profit for common shares and share count, and marked ~.
- A letter from A to E, a fifth of the companies each, for sales, margins and return on equity. The help page says how each rating is worked out.
- Growth over 3 years, Earnings Stability, margins, return on equity, cash flow, debt, price to
  earnings and to sales, beta, dividend, market value, shares.
- Its industry group: rank among all groups now, a week and 3 months ago, and a chart of its index.
  The groups are the app's own: themes built from SEC's industry codes, with a few stocks placed by
  hand, and split at $10B of market value where both sides have enough members. Where SEC's data
  has no share count, $200M traded a day counts as large. Each group has a daily index, its stocks'
  changes weighted by market value, and the groups are ranked by the 6-month RS Rating of those.
- News headlines as links, alerts, and notes of your own.

### Side panels
- Alerts compare cached daily prices with a price, or a 50- or 200-day average.
  The in-app count refreshes every five minutes while open. Alerts stay in this browser.
- Owners: how many funds hold the stock by quarter, from filings.
- Industry: the group's change, rank, value, new highs and lows, this stock's place in it by each
  rating, and the other groups of its sector. Buttons put the group's index on the chart, and its
  stocks, the sector's or all groups in the table.
- News: headlines, a filter, and a switch to mark them on the chart.
- Checklist: the stock against a chosen screen's rules, each met or not.
- Technical: the change over a day to a year, and the RS Rating now, a week, a month, 6 months
  and a year ago.
- Notes save automatically for each symbol in this browser only. Clearing site data removes them.

### The market
- Index charts, days of heavy selling, and how much of the market is rising.
- Industry groups as a report: their rating, changes, value, and rank now, a week and 3 months ago.
  A click puts a group's index on the chart, a line from its stocks' closes over two years.
- Reports: new highs, biggest rises in volume, earnings just reported, top ratings, and earnings expected
  within two weeks. No free source gives the days of coming results, so those are estimates from the
  day each company reported a year before.

### Planned
- Chart patterns found by the app (cup with handle, double bottom, flat base). The code is there but
  switched off (`PATTERNS` in `src/shared/bases.ts`) until it goes by the well-known rules.

## Owners

The panel shows how many funds hold a stock, how much of the company they have, and the twenty that
hold most, from [SEC's files of Form N-PORT](https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets).
There is nothing to start: a run of its own counts a quarter once SEC has published it, and the app
takes the result along with the day's data.

That run (`.github/workflows/owners.yml`) looks on Sundays whether SEC has a new quarter, and ends at
once if not. It publishes only what `scripts/owner-gate.ts` finds nothing against: a usual change from
the quarter before, and hardly a stock of which funds would have more than all shares. Otherwise it
fails, and the app keeps the last count. It also fails when SEC's page lists no files or nothing new
for months. The very first count is published by hand: start it with `publish`.

- **Counted** is each fund's latest report within a month of the quarter's end, as funds report by
  their own fiscal quarters, and of that the shares it owns. Funds are told apart by their series
  number, and trusts without one, such as SPY, by the company's.
- **Which stock it is** comes from the CUSIP, and its ticker from the funds: at least two must give
  it and nine in ten agree.
- **The part of the company** is all funds' shares, on today's share count, over the number of shares
  in the company's report filed nearest to the quarter's end; classes that share one count are added
  up. It's left out where there is no such report, or where it would be over 100%.
- **Missing** are all who don't file this form: hedge funds, pension funds, insiders, money market funds.

`node scripts/owners.ts DIR 8` counts the last eight quarters into `DIR`, downloading about 460 MB for
each, one after the other. It needs `unzip`, and DuckDB, which is an optional dependency for this alone:
`npm install --omit=optional` leaves out its 100–190 MB, and the app doesn't miss it.

## Data

These answered without a key on 22 December 2026:

| What | Where |
|---|---|
| Daily prices and volume, full history, splits, dividends | `https://query1.finance.yahoo.com/v8/finance/chart/AAPL?period1=0&period2=9999999999&interval=1d` |
| Company figures from filings | `https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json` |
| Every US stock and fund, with its exchange | `https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt` |

The prices are for personal use, so downloaded data stays out of this repository. After each
close the [daily build](.github/workflows/daily.yml) works out the company figures and ratings for all
stocks and publishes them as a release. Yahoo's prices aren't part of it unless the repository's owner
sets the variable `PUBLISH_PRICES` to `yes`, nor are they kept between runs. If a day is
still missing the next morning, the page says so in its top bar, and the build opens an issue, of
which GitHub sends the owner a mail. It closes by itself once the data is there. A secret `SEC_CONTACT` is sent to SEC as described above. Tests use small
made-up data or a few recorded answers. Analysts' estimates aren't in any of these; where a number
can't be had, the app says so instead of showing a made-up one.

## Worth knowing

- [Lightweight Charts](https://github.com/tradingview/lightweight-charts) is TradingView's free chart
  library (Apache 2.0, with a credit to them).
- Other open projects do parts of this and show how they solved it, such as
  [stock-screener](https://github.com/xang1234/stock-screener) and
  [relative-strength](https://github.com/skyte/relative-strength). Their licenses say what may be
  reused.

## Good means

- **Right.** Prices, volume, moving averages, highs, earnings, sales and growth match the filings and
  the exchanges' own numbers for any stock you try, across splits, odd fiscal years and loss-making
  quarters. Each rating says how it's worked out.
- **Whole.** Everything above works on all US stocks, not a sample.
- **Quick.** The next stock shows at once, and a screen over all stocks takes a second or two.
- **Good to look at** in a small window and a large one.
- **Easy to start.** One command after cloning, and it says how far the first download is.

## License

MIT.
