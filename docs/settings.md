# Running Stock Desk at home

You need git and [Node](https://nodejs.org) 22.18 or newer (`node --version` says which you have).

```sh
git clone https://github.com/SayemW/stock-desk.git && cd stock-desk
./start
```

Then open http://localhost:4600. The first start installs the packages (about 270 MB) and builds the
page, which took a few seconds in our test. `Ctrl+C` in the terminal stops the app, `./start` starts it
again, and `git pull` before that gets the newest version. Without a Unix shell, as on Windows, use
`npm install` and then `npm start`. We haven't tried it there.

The project has tested Chromium and Firefox on Linux. Other platforms may behave differently.

**What you see, and when:**

- **Within seconds:** the chart, earnings, sales and ratings of any stock you open, with its industry group's
  rank. The ratings and ranks are the ones this project publishes once a day, and the top bar says of which day.
- **After a few minutes:** prices, changes and averages of all stocks, and screens on them. For this the app
  fetches two years of closing prices, 20 stocks at a time, the stocks on your lists and those that most
  funds hold first. The table shows the first 200 after some ten seconds.
- **After about 40 minutes more:** everything that needs volume, highs or lows, the Industry panel and past
  days. Market value, shares, P/E and price to sales wait too: only the full prices tell whether a stock has
  split since its figures were worked out. Those prices come from Yahoo stock by stock (slow on purpose: Yahoo refuses fast callers). Until a
  stock has them, its dash says "Still loading", and a screen on such a figure says how many stocks it
  could look at; it takes in the new ones when you open it again. A stock you open has all of it at once.
  This is only for the first start. While the closing prices come, a small sign in the top bar says how long
  that still takes; how far the full prices are stands in the menu (⋯). You can close the app. It carries on where it stopped.
- **From then on:** the app works out its own ratings from those prices. While it runs, it looks every
  hour for new prices and published data. A trading day's own prices come from five minutes after its
  close, 20 stocks at a time, in some minutes, and the ratings with them. An hour and a quarter after the close,
  when they're final, all of them are asked for once more. The day's volume isn't settled in that
  quick answer, so it's a dash until each stock has been asked for by itself, the most widely held first: about
  40 minutes. For some hours of the night Yahoo itself doesn't have it for many stocks, and then it comes later. A twentieth of the stocks is fetched whole each day.
- **After days off:** the closing prices of all stocks come first, in a few minutes, as on the first start,
  and then the missing days in full. Until a stock has its new close, what rests on a price is a dash
  and not an old number. A day that Yahoo has lost is asked for again each day, with a few stocks first.

The local database in `data/` holds downloaded data and watchlists. Downloads leave lists alone.
Screens, alerts, notes and preferences stay in this browser. Clearing site data removes them.

The published data holds every company's figures, the ratings and the industry groups' ranks, about 8 MB, checked against its
checksums and put in place all at once. If that fails, the data already here stays in use. Only when it's
missing or more than two sessions late does the app get the figures from SEC itself. The first time that
takes an hour or two and a few GB of download, little of it kept. Later only new filings are fetched.

Two settings turn downloads off: `PUBLISHED=0` the published data, and `BULK=0` everything for all stocks.
With `BULK=0` reports and rankings come from what is already stored, as of its latest day.

`SEC=0` keeps the app from asking SEC for anything. The companies' figures are then the published ones, also
where those are late, and the top bar says so. What they lack stays blank. Prices still come from Yahoo.

SEC asks automated clients to say who to contact. Most company figures come through without it, but
if some are missing, start with your own address, which is sent to SEC and nowhere else:

```sh
SEC_CONTACT=you@example.com ./start
```

While the market is open, the open stock and the table rows in view follow the price about once a
minute, from a few Yahoo requests that all tabs share. A line in the top bar says whether they are
coming in; a click on it says what each part of the data is from. After the close, in the night and before the open, the open stock, the rows in view and
the ten next to them on either side are asked for their price outside regular trading; on weekends and holidays once an hour. While there is trading, in regular hours and
outside them, the page itself is also connected to Yahoo's stream of prices (`src/web/stream.ts`), in a hidden frame that keeps the site's address from Yahoo, and hears the open stock's trades as they
happen, in regular hours also those of the rows in view and five on either side, 60 stocks at most. In regular hours they move the price, its row and the chart's last bar; the day's volume, the averages
and the other lines follow with the server's next answer. Nothing is asked for, and no connection is open, while the page is hidden. Ratings stay as of the last download's close.

Other settings: `PORT` (4600), `HOST` (127.0.0.1), `DATA_DIR` (`data`), `PUBLISHED` (this project's releases).
