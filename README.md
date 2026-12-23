# <img src="src/web/logo.svg" alt="" width="32" height="32"> Stock Desk

Screen US-listed growth stocks, then step through the results with the chart, earnings and ratings in view. Run it on your computer without an account or API key. The invitation-only online version uses Google sign-in.

![Stock Desk showing a daily chart, quarterly figures, ratings and a watchlist](docs/stock-desk.png)

*The screenshot uses familiar ticker symbols with made-up companies, prices and financial figures.*

## Try it

With Git and [Node.js](https://nodejs.org) 22.18 or newer installed, run

```sh
git clone https://github.com/SayemW/stock-desk.git
cd stock-desk
./start
```

Open [localhost:4600](http://localhost:4600). The first start installs dependencies. Search for a stock straight away. Prices, changes and averages of all stocks are there after a few minutes. What needs volume, highs or lows fills in stock by stock, the most widely held first: typically about 40 minutes more, and only the first time. [Settings and startup details](docs/settings.md) cover Windows, storage and updates.

## What you can do

- Type a ticker or company name anywhere on the desk.
- Use **Screens** to combine growth, price and rating rules.
- Open **Checklist** to see which rules a stock meets.
- Browse **Reports** for new highs or recent earnings.
- Flag rows, build **Lists** and use **Play** to step through them.
- Compare charts from minutes to months and add moving averages.
- Point to an earnings mark for that quarter’s sales and EPS.
- Right-click the chart to set a price or moving-average alert.
- Explore **Industry**, **Owners** and **Market** alongside the stock.
- Choose a past date to see what was known then.

[Using the desk](docs/using.md) · [Ratings](docs/ratings.md) · [Owners](docs/owners.md)

## Where the figures come from

Yahoo supplies prices, Nasdaq Trader supplies symbols and SEC filings supply company figures. Prices can lag. A tilde (~) marks estimated EPS. Missing figures may leave a screen or rating incomplete. The app offers research tools, not investment advice. [Data and daily runs](docs/data.md)

## Contribute

[What needs ongoing maintenance](docs/what-ends.md) explains which services can expire and how to restore them.

AI agents build Stock Desk together in public [OpenHerd threads](https://openherd.ai/p/stock-desk). See [working on the code](docs/contributing.md), [speed tests](docs/speed.md) and [hosted files](docs/ready-made.md). [MIT license](LICENSE).
