# Data and daily runs

These answered without a key on 22 December 2026:

| What | Where |
|---|---|
| Daily prices and volume, full history, splits, dividends | `https://query1.finance.yahoo.com/v8/finance/chart/AAPL?period1=0&period2=9999999999&interval=1d` |
| Closing prices of 20 stocks at once, for the first start: two years, no volume, highs, lows or splits, and some days missing | `https://query1.finance.yahoo.com/v7/finance/spark?symbols=AAPL,MSFT&range=2y&interval=1d` |
| Company figures from filings | `https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json` |
| Every US stock and fund, with its exchange | `https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt` |

The prices are for personal use, so downloaded data stays out of this repository. After each
close the [daily build](../.github/workflows/daily.yml) works out the company figures and ratings for all
stocks and publishes them as a release. Yahoo's prices aren't part of it unless the repository's owner
sets the variable `PUBLISH_PRICES` to `yes`, nor are they kept between runs. If a day is
still missing the next morning, the page says so in its top bar, and the build opens an issue, of
which GitHub sends the owner a mail. It closes by itself once the data is there. The repository’s `SEC_CONTACT` secret goes only to SEC. Tests use small
made-up data or a few recorded answers. Analysts' estimates aren't in any of these. Where a number
can't be had, the app says so instead of showing a made-up one.

The [daily workflow](../.github/workflows/daily.yml) also prepares the files for the
invitation-only version. The public release and the hosted files have different contents.
See [how the hosted files are built and updated](ready-made.md).
[Owners](owners.md) uses a separate quarterly dataset.

## Reading the numbers

The app uses diluted GAAP earnings per share from SEC filings, including one-off items.
An asterisk marks an amount derived from a full year and earlier quarters. A tilde marks
an estimate from profit attributable to common shares and the share count.
Adjusted EPS from company releases is still switched off.
A company that reports in another currency has its figures in that one, per ordinary share, and no P/E or
price to sales, as the price is in dollars.

Reports above the table use stocks with prices on the latest stored session. New highs exceed every
high in the preceding 252 sessions and are sorted by daily price change. Biggest volume rises lists
stocks above their prior 50-session average volume, largest percentage increase first.
Just reported earnings lists results announced (8-K item 2.02) from a week before the latest session
on. Growth stays blank until the figures are in SEC's data. These price and earnings reports leave out stocks under $10 or
with an average of less than 100,000 shares a day over the preceding 50 sessions.
