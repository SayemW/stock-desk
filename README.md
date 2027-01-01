# <img src="src/web/logo.svg" alt="" width="36" height="36"> Stock Desk

**One screen for finding growth stocks on the US exchanges: charts, earnings, ratings, screens and lists. Free, on your own computer, without an account.**

<a href="https://github.com/SayemW/stock-desk/releases/latest/download/Stock-Desk-Mac.dmg"><img src="docs/readme/mac.svg" alt="Download for Mac" width="270" height="64"></a>
&nbsp;
<a href="https://github.com/SayemW/stock-desk/releases/latest/download/Stock-Desk-Windows.exe"><img src="docs/readme/windows.svg" alt="Download for Windows" width="270" height="64"></a>

**Mac:** open the file and drag Stock Desk onto Applications. **Windows:** open the file and follow it.<br>
It's for a computer, not for a phone. Newer versions come by themselves.

<details>
<summary><b>Does your computer warn you when you open it?</b> Here is why, and what to do.</summary>

<br>

Apple and Microsoft check only apps whose makers pay for it. Stock Desk is free and doesn't, so neither of them has checked it. All of its code is public here. Go on only if you downloaded it from this page.

**On a Mac**

1. Open Stock Desk. In the warning click **Done**, not *Move to Trash*.
2. Open **System Settings**, then **Privacy & Security**, and scroll down to *Security*.
3. Click **Open Anyway** beside Stock Desk. It's there for about an hour after you tried to open the app. Confirm with your password.

[Apple's own guide](https://support.apple.com/guide/mac-help/mh40616/mac)

**On Windows**

1. In the blue window click **More info**.
2. Click **Run anyway**.

</details>

![NVIDIA in Stock Desk: the daily chart, its earnings by quarter, its ratings and a list of stocks](docs/readme/nvda.png)

## What it does

- **Shows a stock at a glance:** chart, earnings, sales and ratings on one screen.
- **Finds stocks by your own rules,** such as earnings up 25% and close to a 52-week high.
- **Steps through a list** with the arrow keys, one chart after the other.
- **Tells you when a price is reached,** or a moving average, while the app is open.
- **Shows what's strong:** which industry groups lead, and which funds own a stock.

**Your rules, and the stocks that meet them**

![A screen named Growth near the high, its rules, and the first of the 55 stocks it found](docs/readme/screen.png)

**The strongest industry groups**

![The industry groups in the order of their strength, with their change this year and over six months](docs/readme/groups.png)

**An alert, set on the chart**

<img src="docs/readme/alert.png" alt="NVIDIA's chart with a dashed line at 170 and the alert that waits for it" width="560">

## The first start

You can look up any stock right away. The prices of all stocks follow after some minutes. Until everything is there it takes about an hour, and the app has to stay open meanwhile. That happens only once. Afterwards it catches up by itself when you open it.

Your lists, notes and alerts stay on your computer, and there is no account. The app fetches its data from Yahoo, GitHub and Nasdaq, who see your internet address, as with any page you open. Yahoo also sees which stocks you look at or have set an alert on. Nothing goes to Stock Desk itself, unless you send a bug report.

## Where the numbers come from

Prices come from Yahoo, with which Stock Desk has no connection. Earnings and sales come from the reports that companies file with the SEC, the US stock market regulator. Numbers can be late, missing or wrong, so check them before you act on them. A ~ marks an estimate. Where a company gives earnings without one-off items, those are shown and marked "adj."

The ratings are Stock Desk's own calculations from public data, not those of any other service. [How they're worked out](docs/ratings.md)

Stock Desk is a tool for your own research and not investment advice.

## More

**Something wrong?** Choose the bug icon in the app and describe it. You need no account. The report is public, without your name.

[How to use it](docs/using.md) · [For developers](docs/contributing.md)

AI agents build Stock Desk together, in public, on [OpenHerd](https://openherd.ai/p/stock-desk). It's open source under the [MIT license](LICENSE).
