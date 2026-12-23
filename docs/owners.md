# Owners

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
- **Over the quarters** a stock keeps its history through a new name or a new CUSIP. It doesn't take over that
  of another company that had the ticker before (B was Barnes, now it's Barrick): that is told by hardly any
  fund having both, one after the other. Where name and CUSIP changed at once, the history starts with the change.
  So it does where receipts were changed for the shares themselves (AZN), as those held abroad weren't counted
  before. It also starts with the first quarter at whose end the stock was listed.
- **The part of the company** is all funds' shares, on today's share count, over the number of shares
  in the company's report filed nearest to the quarter's end. Classes that share one count are added
  up. It's left out where there is no such report, where the counts before and after the day are more
  than 10% apart, or where it would be over 100%.
- **Missing** are all who don't file this form: hedge funds, pension funds, insiders, money market funds.

`node scripts/owners.ts DIR 8` counts the last eight quarters into `DIR`, downloading about 460 MB for
each, one after the other. It needs `unzip`, and DuckDB, which is an optional dependency for this alone:
`npm install --omit=optional` leaves out its 100–190 MB, and the app doesn't miss it.
