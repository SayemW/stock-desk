# Reading the ratings

Ratings compare stocks with one another. A stock can move down even if its own
results improve. Check the date above the chart before comparing two readings.
A dash means a measure is unavailable. A group rank of 1 is best, while a stock
rating of 99 is best.

## RS Rating

A 12-month RS Rating of 80 means a stock outperformed roughly 80% of the
comparison group on a weighted measure of price strength. Split-adjusted closes
exclude dividends. Stock Desk ranks each period’s return first, combines those
positions and ranks the total again.

| Window | Trading sessions and weights |
| --- | --- |
| 12 months | 65 sessions counts twice. 130, 195 and 251 count once each. |
| 6 months | 19 periods from 1 to 130 sessions. The 100- and 130-session periods carry the most weight. |
| 3 months | 1, 2, 3, 5, 8, 13, 21, 34, 55 and 65 sessions, weighted 1, 1, 1, 1, 2, 3, 5, 6, 8 and 12. |

The ranking includes foreign companies. Funds and notes can receive ratings but
do not set the benchmark. The size test uses $35 million in market value 84
sessions ago, or the first close for younger stocks. When shares are unknown
the fallback is $50,000 in daily trading. Individual returns are compared with
stocks with a year of history. For a young stock, the first period beyond its
history starts at its first close. Longer periods count as flat.

Blank-check companies, stocks below $16 million in market value and stocks with
no trade for 21 sessions have no displayed RS Rating. Nor does a stock whose
stored prices cover less than a year though it has traded for longer, or though
our source names no first day of trading: that is how an old stock looks for its
first days under a new symbol.

## EPS Rating

Each company’s position on each measure contributes to its EPS Rating.

| Measure | Weight |
| --- | ---: |
| Latest quarter’s EPS change from a year earlier | 5 |
| Previous quarter’s year-over-year change | 4 |
| Quarter before that | 2 |
| Annualized growth over three years | 5 |
| Annualized growth over five years | 1 |
| How steadily earnings have run | 2 |

Quarterly changes and three-year growth go by the company's adjusted earnings
where its releases give them for both sides, and else by the official (GAAP)
ones. The year before is what the company first gave for it, as on the page;
the three-year growth adds up what the releases of each time say. Five-year growth and the last row always use the official ones.
So one rating can hold both kinds: where the releases give the latest quarters but not the years for the growth, that
growth is the official one. At managers of funds the two can lie far apart.

A missing three-year growth rate receives the tenth percentile. Other missing
inputs drop out. After a loss, the denominator for quarterly change is the
absolute value of the earlier EPS. A move from −$0.28 to $0.07 is a 125%
improvement. A zero denominator leaves the change blank.

The last row is how closely consecutive four-quarter EPS totals follow a
straight line. It counts inside the EPS Rating only and isn't shown by itself.
Even declining earnings can be steady. The calculation needs at least five
totals and at least one positive total. See [data and estimates](data.md).

Blank-check companies have no EPS Rating and no letter for their business, and nobody is placed against them: what they
earn is interest on their cash.

## Sales, margins and return on equity

A is the top fifth and E the bottom fifth. The latest annual return on equity
and the four-quarter mean after-tax margin each count three times. The mean
of four quarters of sales changes counts twice. Five-year average return on
equity, latest annual sales change and three- and five-year sales growth each
count once. Missing measures drop out. Profit is that of the company's own
shareholders, without the part of other owners of its businesses, and so is
the equity: as filed, or the whole less that part where a report gives only the two.
A partnership's is its partners' capital.

## Composite Rating

Stocks need both a 12-month RS Rating and an EPS Rating. The app ranks a
weighted score. RS has weight 1, EPS 0.84, industry group 0.4, price and volume
pressure 0.34 and the sales, margins and return on equity grade 0.275.
A missing group or grade gets the midpoint. A price 10% below its 52-week
high reduces the score by 0.0145. The group’s rank and buying and selling pressure from price and volume
both count, even though the desk hides the pressure grade.

See [the group indexes](using.md#the-company) and the
[formula constants](../src/shared/formulas.ts) for details.
