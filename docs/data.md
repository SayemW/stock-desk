# Data and daily runs

These answered without a key on 22 December 2026:

| What | Where |
|---|---|
| Daily prices and volume, full history, splits, dividends | `https://query1.finance.yahoo.com/v8/finance/chart/AAPL?period1=0&period2=9999999999&interval=1d` |
| Closing prices of 20 stocks at once, for the first start: two years, no volume, highs, lows or splits, and some days missing | `https://query1.finance.yahoo.com/v7/finance/spark?symbols=AAPL,MSFT&range=2y&interval=1d` |
| Company figures from filings | `https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json` |
| Which companies filed something: a day's index, made overnight, and the latest filings since | `https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/master.20261222.idx`, `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=100&output=atom` |
| Every US stock and fund, with its exchange | `https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt` |

Left out of the stocks are warrants, preferred shares, notes and units, and "when issued" lines, which trade for some days
before the shares themselves are given out.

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

**The figures and ratings are in one release that stays, `data`** (`scripts/data-release.ts`), so that "Latest" can be the app. Each
file there has the day and the time of its build in its name and never changes. Only `manifest.json` and `manifest-spare.json` do:
both are the newest manifest, exchanged one after the other, so that one is always there. The newest seven builds stay.

**If a day is wrong,** the workflow [Take a day's data back](../.github/workflows/data-back.yml) puts the build before it in use again.
It counts as built at that moment, so copies that have the bad day take it too. The day isn't built anew unless "Daily data" is started with `force`,
and the watch says that it's missing.

Until the first version of the app is out, each day has a release of its own as well, for copies of the app that still read "Latest".

The build asks SEC about every company, each evening. `SEC_LISTS` in the workflow is for asking only those that
SEC's own lists of filings name. With `compare` everyone is still asked, and the log says which companies with
something new the lists would have missed. With `on` the others are left alone, except for a twentieth of all,
those not asked about for the longest. A list that is missing or looks wrong has everyone asked.

## Reading the numbers

Where a company's earnings release at SEC gives adjusted earnings per share, the app uses those and marks
them "adj."; the official figure stands in the hint. Their change is against what the company itself first gave
for the same period a year ago, in its release of then. Only where that one couldn't be read, it's against the
year before as the new release has it. So a change can include a part of the company that was sold since.
Where a release is a set of slides, the headings over a row tell which figure is of which quarter; if they leave any
doubt, no figure is taken. Managers of funds and lenders on property often have names of their own for theirs:
distributable earnings, ANI (adjusted net income), DE and after-tax realized income per share. These count as adjusted,
whatever the industry, but only where no quarter of the company has a figure that's called adjusted. Fee-related
earnings and anything before taxes, per unit or paid out don't count.
Elsewhere it's diluted GAAP earnings per share from SEC filings, including one-off items.
An asterisk marks an amount derived from a full year and earlier quarters. A tilde marks
an estimate from profit attributable to common shares and the share count, or a figure that rests on one
among the latest four quarters. Where a company files EPS for each class of
shares alone, the app takes the one of the class that the report's cover names beside the stock's
symbol, from the report's own file; that is filed EPS, not an estimate. These files are read for the newest six reports.
For periods they lack, the app divides the profit for common shares by the average number of shares, both as filed,
if that comes within 5% of the filed EPS for the latest period that has both. A tilde marks these too.
A company's numbers of shares are those on the covers of its reports of the last two years, or, where the newest cover gives
none that can be used, the average numbers in earnings per share: always of one kind, so that two days can be compared. Where a
cover gives a number for each class of shares alone, SEC's collected data lacks it; it's read from the report's own file, once,
and the classes are added. If a night can't read all of them, the newest comes first and the older ones follow the night after.
A blank check that merges with a company goes on under the same number at SEC. Its reports from before SEC's notice of that (item 5.06
of [form 8-K](https://www.sec.gov/files/form8-k.pdf)) give another company's number of shares, so there's none until its first report after it;
Yahoo's number counts only if it's from no earlier day than the notice, too.
A company that gets a new parent keeps its figures: while SEC has the ticker under neither, or the new parent hasn't
filed any accounts, they're those of the one company of exactly that name that has lost its ticker and announced results
in the last 200 days. From the parent's first report on, the two have to agree.
A parent from abroad doesn't say by a form whose place it took, and the company under it can keep tickers of its preferred
shares or notes. So while the parent has filed no report, its figures are those of the one company of exactly that name
that has filed one in the last 500 days and has no other stock listed. This takes one new share for one old one, which
nothing at SEC says before that first report; so the build's log names each such stock, to be looked up.
If SEC gives no report at all for a stock that had some the day before, its figures stay as they were, unless the industry
is another now or the shares have split since, and only while its newest quarter is recent enough for a rating (200 days).
No report gives a fourth quarter by itself: SEC did away with the table of quarters in yearly reports in 2020 (release
33-10890). So the build takes its official earnings per share from the company's results release, where the year in the
same row is the one that was filed, and the quarter is within 3 cents or a tenth of the year less its first nine months,
or the quarter's profit agrees with it. The others stay worked out. The log says how many were taken and which moved.
A receipt for shares abroad (ADR) can split while the shares stay as they are: only the number of shares behind one
receipt changes then, and earnings per share stay as filed. So a receipt's split counts for them only where the
company's own later reports have put earlier earnings right for it, from the report on that has it first: one from
shortly before the split can have it already. Until a report tells, the figures from before the split are shown as
filed, marked "pre-split", and aren't compared with later ones. What a company files per receipt goes with the
receipt's splits.
A company that reports in another currency has its figures in that one, per ordinary share (per ADS where its report
gives EPS for the ADS alone), and no P/E or price to sales, as the price is in dollars.

Reports above the table use stocks with prices on the latest stored session. New highs exceed every
high in the preceding 252 sessions and are sorted by daily price change. Biggest volume rises lists
stocks above their prior 50-session average volume, largest percentage increase first.
Just reported earnings lists results announced (8-K item 2.02) from a week before the latest session
on. Growth stays blank until the figures are in SEC's data. These price and earnings reports leave out stocks under $10 or
with an average of less than 100,000 shares a day over the preceding 50 sessions.
