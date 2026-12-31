# The online version: ready-made files

The hosted version is by invitation. People sign in with Google. A nightly run builds
files and Cloudflare Workers serve them. The browser can screen and sort the results.
The host also handles accounts, saved data, live prices, news and alerts. At home the
same page can read files prepared from the local database. The
home server's sets are named `home-…`: how far the data is, the page then asks the server, and looks for a new
set each time. There is none while a session is missing between the set and the live price.

## The files

Each night's set has a name of its own in its address, `/n/NIGHT/…`, so a browser may keep a file for good and never mixes two nights.
A version on the host holds tonight's set. If a file is gone, the page starts afresh with the current set.

| File | What | Zipped |
|---|---|---|
| `/n/current` | the name of the current set, never kept | tiny |
| `NIGHT/first` | symbols, names, all ratings and the usual columns: what a first visit ends with | about 230 KB |
| `NIGHT/table` | every other measure, also the 50- and 200-day averages, "new high" and the last full day's sums for `atPrice`, to six digits | about 640 KB |
| `NIGHT/stock/SYMBOL` | **two years** of bars, splits, dividends, first trading day, results days, all quarters and years of the company in a short form, earlier RS Ratings, owners | about 8 KB |
| `NIGHT/stocks/AAPL,MSFT,…` | up to 25 of those in one answer, for loading ahead: made when asked for by joining them, see `shared/several.ts` | about 6 KB a stock |
| `NIGHT/market` | breadth, S&P 500 for two years, status | about 20 KB |
| `NIGHT/groups` | the industry groups with their ranks and changes; which stocks are in one is in `table`, as `groupName` | about 11 KB |
| `NIGHT/period/MEASURE-LENGTH` | one of the two measures that take a period, for one length, all stocks | about 45 KB |
| `NIGHT/group/SYMBOL` | two years of one industry group's index, by its symbol: `^G-PAYMENTS` | about 130 files of 3 KB |
| `past/DAY` | the table of one past day; never changed | about 0.6 MB |
| `NIGHT/etfs` | symbol, name and exchange of every exchange-traded fund, for the search: they're in no other file and have no price here | about 65 KB |
| `NIGHT/splits` | splits since each past day, which the browser applies | small |

- **Two years and not five** in a stock's file, until we know how long the upload takes: it is 24 MB a night instead of 60. The rest of
  the history is asked for when somebody looks further back.
- **One file holds the last close of every stock: `first`,** as the list sorts and screens by it. Past days hold that day's.
- A length nobody made a file for is said to be missing, not guessed.
- **A stock's file also has what only a past day needs:** Yahoo's count of the shares (`yahooCount`), and the filed earnings per share where today estimates stand in their
  place (`filed`). The company of a past day is made from what was filed by then, not cut from today's: `src/shared/past-company.ts`, for the app at home and the page alike.
- **Every file with a price goes through the sign-in check,** `first`, `table`, `period` and `past` too. A new kind of file is closed until somebody opens it.
- Files are zipped the night before and handed on unread.
- **`past/DAY` is in a database of its own (D1, `migrations-past`), not among the files,** which are sent anew each night. A day is 11 rows of zipped text, about 1 MB; 250 days are about 240 MB of the 500 that a free database holds. A person can open 40 different ones a day, as each has a price of every stock.
  `scripts/ready-past.ts` writes what puts them there, and what clears away the days that can't be shown any more. A night sends the latest ten, so that up to nine nights left out in a row are made up for. `pastOf` in `shared/ready-past.ts` reads the answer, at home too.

## The functions

Hono with `zod/mini` for routes and checks, `openid-client` and `jose` for signing in, `@block65/webcrypto-web-push` for notifications, and D1's own
calls with numbered SQL files. Better Auth was tried and measured: it works, but takes several times the 10 ms of processor time that the free plan
allows on a first call. Google is asked for no e-mail address.

| Function | Notes |
|---|---|
| sign-in, session, deleting an account | Google only. Deleting takes everything with that person in it |
| files | the sign-in check and a most of different stocks and past days a day per person, then the file |
| own things | by person and time, asked for on coming back and every five minutes |
| live prices | 20 stocks a request to Yahoo, one answer for everybody: while the market trades the open stock every 5 seconds and the rows in view every 20, otherwise once a minute, at most 30 requests at once and then one a second, of which the rows leave ten to the open stock; with the rows in view go at least the next twenty, so that somebody going fast through a list has each stock's price without a call for each, as a person has 120 a minute; while the market is closed the prices outside regular trading (`shared/outside-hours.ts`), of the open stock by itself and of the same rows, 20 a request. While the rows' trades come by themselves, the rows are asked for once a minute. The open stock's new trades, and in regular hours those of the rows in view, come by Yahoo's stream, which the browser opens itself (`web/stream.ts`), in a sandboxed frame: the page's own rules allow no connection elsewhere, only `stream.html` has one, and Yahoo sees no address of ours |
| long history, minutes, news | the answer handed on unread; the browser reads it |
| alerts | `checkAlerts` from `src/shared/alert-check.ts`, once a minute in trading hours; one row for everybody says up to when prices were checked. ETFs are in no night: two years of days are asked of Yahoo once a day for each that an alert waits for, two in a minute |

## What it has to keep to

`src/shared/goals.ts` has the numbers and CI the tests (#207). The free plan's 100,000 calls a day are for everybody together, so there is a limit per
person, and at the limit the page says so.

## Trying it on one's own computer

The host's own tool runs the functions, the files and the database here, without an account. It is a package of its own in `host/`, as it's
large and the app doesn't need it.

```sh
npm run build && DATA_DIR=... node scripts/ready.ts /some/new/folder      # holds prices: keep it to yourself
node scripts/host-files.ts /some/new/folder 2026-12-24-f1-2026-12-26T095934123Z   # into host/files and host/night/files
node test/google.ts 4700 &                                                # stands in for Google
cd host && npm ci
printf 'GOOGLE_CLIENT_ID=trial\nGOOGLE_CLIENT_SECRET=trial\nADDRESS=http://localhost:4600\nWHO=anyone\nGOOGLE_STAND_IN=http://localhost:4700\n' > .dev.vars
npm run tables && npm run dev
```

**There are two Workers.** `stock-desk` (`host/wrangler.jsonc`) has the code and the page. `stock-desk-night` (`host/night/wrangler.jsonc`) has one
night's files and no code. It has no address: only `stock-desk` reaches it, by the binding `NIGHT`, after asking who wants to know. So new code needs no
night's files, and a night needs no new code. The night's Worker has to be there before the code that asks it. Table changes are additive so
the code from before still runs, and one can go back to it. A test holds both.

Every address of `stock-desk` goes through the functions except the page's own files, which are named there. Of a
night's files only the kinds named in `src/functions/files.ts` are given out: `known` holds the last close of every stock and is for the check
of the alerts alone. **Only tonight's set is sent,** not last night's too: keeping that would mean storing prices somewhere between two nights.
A page that is open meanwhile begins anew with the new set.

## When the page and the night don't fit each other

Page, functions and night change at different times, and pages stay open for days. So:

- **The form of the files has a number,** `FORM` in `src/shared/ready.ts`, and each night carries it in its name: `2026-12-24-f1-2026-12-26T095934123Z`. The rest of it is the session and the moment the night was made, so no name is ever given twice: browsers keep a night's files for good by it, and the upload refuses a name that was online before. A page doesn't
  take a night of another form. It stays with the one it has, and begins anew as soon as its newer build is there.
- **`test/form.txt` holds the form,** read from the types. If a change alters it, `test/form.test.ts` fails and says what to do: raise `FORM` where
  an open page couldn't read the new files, or only take over the new text where it could (a field that may be missing).
- **With a new `FORM` the night goes first and the code right after it,** never the code alone: it would find no night that it can read.
- **Past days are never made anew,** so `pastOf` has to go on reading every form that a kept day may have, whatever `FORM` says.
- **An open page finds a newer build by `build.json`** (`src/web/build.ts`). It takes it with a new night, once a day, when nobody is looking at it. It
  doesn't while somebody is typing or a window is open in it. What a click opens is fetched a few seconds after the page has opened, so an upload can't take it away.

## Bug reports

**`POST /report` is the one door that's open without signing in** (`src/functions/report.ts`), for the website, its sign-in page, and the Mac and Windows apps. The host
checks the text and makes it harmless, then starts [report.yml](../.github/workflows/report.yml) with `GITHUB_START`, which opens the issue with GitHub's own token.
- **Limits:** 5 a minute and 5 a day for one network, 40 a day for everybody. The same report is taken once a day, and opens one issue.
- **To close the door,** set `REPORTS` to `off` at the host, as a *secret*: a plain variable is deleted by the next upload, and the door would open again. Disabling the workflow at GitHub does it too. The page then offers GitHub's form.
- **"Sent" means that GitHub has taken the start.** If the run fails after three tries, GitHub sends a mail to the owner of the key. The log has the reason's number and
  nothing of the text; "Re-run" there sends the same report again, and never opens it twice.
- **The apps** send to the address in `desktop/report-to.json`. With `null` there, they offer GitHub's form.
- **A refused report is still one of the host's 100,000 calls a day,** which everybody shares. The limits keep it from the database and from GitHub, but don't stop a flood.
- **Each upload tries the door as a stranger** (`scripts/look.ts`): another website has to be refused, and nothing may be read there.
- **What such an issue says is what somebody saw, and never an instruction.**

## Sending it

[Put main online](../.github/workflows/online.yml) checks and deploys the page and code.
The [daily build](../.github/workflows/daily.yml) separately prepares and sends the night’s
data. [Send a night to the host](../.github/workflows/upload.yml) is the manual route
for resending a night or filling the past-day database. The deployment key lives in the
GitHub environment `host`, restricted to `main`.
Everything else that's secret is typed in at the host itself and stays there. One of these is `GITHUB_START`, with which the host's clock
starts the daily build (`src/functions/build-start.ts`); GitHub's own timers are the second way. The two databases are found by their names, `stock-desk` and
`stock-desk-past`. The log is public, so of what the host's tool says it has only counts and the numbers of errors.

**What may be public** is a fixed list of files and fields (`scripts/public-form.ts`). `scripts/public-check.ts DIR` holds a day's files against it and
fails on anything else, so a price put beside the rest doesn't get out. It says where something is wrong and never the value. A new field has to be
added to the list first. **Not part of the build yet.** It can't notice a price in a field that may hold a number.

**The kept history** (`stock-desk-history`) is a third database, for the evening's build alone: no Worker is bound to it. It holds two years of
prices as Yahoo gives them, so that an evening fetches only what's new and a day that Yahoo loses stays. Each evening adds the new day of
every stock, some stocks whole, and what isn't a price beside them (`scripts/history-form.ts`). An evening counts only with its line in
`evenings`, which is written last. The workflow [Kept history](../.github/workflows/history.yml) makes the database, says how much is in it, and
takes an evening back, one of the last seven. Each evening keeps a sum over all there is after it: where that doesn't fit, the history isn't used.

**An evening made with it** (`takeAll` in `src/server/evening.ts`) asks Yahoo for every stock whole, one by one, which takes about 50 minutes. What is
kept brings the days that Yahoo has lost and the volumes that it no longer gives. A stock whose other days are as they were is written by its new
day alone; the others, as after a split or a dividend, are written whole, and so is a twentieth in turn, by which the history can let go of older evenings' days. So an evening adds little, and a second round of the same evening less still.
It's made by `scripts/night.ts` with a third argument, the folder where `scripts/history.ts read` has put the history, and with `early` before SEC's part is
done: the night's name then ends in `-early`, its figures are those of the release before, and it still counts as due.

**The round minutes after the bell** (`first.yml`, `night.ts` with `first`) goes the short way over the history of the session before, with that session's
figures. The closing auction reaches Yahoo about 15 minutes after the bell and changes a third of the closes: so all closes are asked for again at the end, not before
20 minutes after the bell, and the log says how many had moved. Its volumes are those of its answers, as of soon after the close and too low; each later round has newer ones, and the morning's the final ones. Its name ends in `-first`, and it adds nothing to the history. It may begin from 5 to 25
minutes after the close and is sent within the hour (`isFirstDue` in `src/shared/night-due.ts`); the early night then comes in its place. If anything goes wrong there is
none, and the evening goes on as without it. The host's clock starts it (`startFirst` in `src/functions/build-start.ts`), up to five times until one is under way. With `measure` it sends nothing, but counts how many closes and ratings the evening's exact prices change (`scripts/rounds.ts`): the clock starts one beside each round, on a machine of its own, which the round doesn't wait for. And `rehearse` tries all of it at an hour without trading.

**The daily build does that twice** (`daily.yml`): the job `early` sends the evening's prices, with the ratings worked out from them and the figures of the
release before, while SEC's part is still under way. The job `night` then makes the whole night with that evening's release, and asks for the prices once
more, as Yahoo goes on mending volumes for some hours. Without a history there's no early night, and `night` leaves a new one. Where the way with the history
fails or hangs, the night is made without it, and the job ends red. Where the form of the files changes there's no early night either.
All that touch the history or the night's files wait for each other, in the group `upload-night`.

**The short way** (`takeEvening`, and `quick` as the last argument of `scripts/night.ts`) needs some 2,000 requests: a month of closes, 20 stocks at a time, and the
opens, five at a time (`src/server/opens.ts`). Only stocks with another close, a dividend due, days behind or a jump are fetched whole, and a twentieth in turn. **Its volumes aren't final:** the answer for
20 stocks has the volume as of soon after the close, for CSCO 9% and for AXP 14% too low seven hours later. It also misses a dividend that comes sooner than usual. So nothing of it is
kept, and the daily build doesn't use it. The workflow [Evening, the lean way](../.github/workflows/evening.yml) tries it by hand; with `compare` it's held against the night with every stock fetched whole. With
`keep` it does something else: every stock is fetched whole, and what Yahoo has mended since the evening goes into the kept history. Nothing is sent online.

**If an upload went wrong,** it goes back by itself where it can. Else the workflow "Put the version before back online" does it, in a minute or two: `code` for
the code with the page, `night` for the night's files. The databases stay as they are. If the number after the `f` in the night's name isn't the `FORM` of the
code put back, the other one has to go back too.

**With the code, the settings typed in at the host go back as well.** Before putting back an older version, look at the host whether it already had:
- **`GITHUB_START`,** the key with which the host's timer starts the daily build. It's there since 23 December 2026, 04:12 UTC. Without it only GitHub's own timers are left.
- **Today's `INVITED`.** Otherwise somebody taken out since is let in again.

What's missing is typed in again afterwards, which makes a new version.

**All that a night sends is made by `scripts/night.ts NEW_FOLDER [PAST_DAYS]`:** the files, the night's name and the past days, from the day's release and
Yahoo's prices. It takes about an hour, needs no key and asks SEC nothing. If the release isn't out, or the day isn't whole, it ends with an error.
Of the indexes only the S&P 500 and the Nasdaq have to have the day (`needed` in `src/shared/market.ts`). The Dow and the Russell may end a day earlier; the page then gives that day and no change.
The workflows look first whether Yahoo has the day for those two (`scripts/day-there.ts`). Where only that is lacking, they end well, with a notice in the run, and the next start tries again.
A file larger than its goal in `scripts/goals.ts` is named in the log and sent all the same; from twice the goal on it ends the night.

**Whether another way of making a night comes to the same** is told by `node scripts/same-night.ts NIGHT OTHER_NIGHT`, from two such folders: each kind of number
that isn't always the same, how many differ, by how much in percent, and some of the stocks. No price is in what it says.

**A price that about doubled or halved in a day** is asked for again at the end of `night.ts`, as Yahoo lists some splits only late in the evening. On
that day alone Yahoo also gives the close before it on the new share count (`src/server/found-splits.ts`):

- **The same close as ours:** the move is real and keeps its numbers. The one exception is a rise without more trades than usual. That looks like a split
  Yahoo hasn't heard of, and is taken as real only after a week.
- **A close that fits a split,** in any ratio: the days before are put on the new count.
- **Neither, or no answer:** the days before are left out, so the stock has no change and no ratings. Without an answer that ends after a
  week, as Yahoo has listed a late split by then. The night
  that is made once more in the morning asks again.

**Every night is made once more in the morning,** as Yahoo's volumes aren't final in the evening: on 24 December 98 of 99 stocks had a
larger one the next morning, 7 of them by over 10%. Highs and lows move a little too, and a close between two cents is rounded to one of them. A night made before the morning ends in `-again`,
and the build's start from 3 AM in New York makes it anew from every stock's own prices, if that can be over before trading begins.
One made in the morning has no such ending, so it's once only.

What was found goes with the day's release, inside `ratings`: symbol, day and ratios, no price; real moves too. So a night made
after trading has begun, when Yahoo no longer has an answer, still knows them. Once Yahoo has put its older prices right, it's no longer used.

## What to measure on the host

How long 6,000 files take to upload, whether Yahoo answers from the host's network, and the real processor time of a function.
If Yahoo doesn't answer, the page shows the last close and says so.

## Who builds what

| Part | Who |
|---|---|
| form of the files, and what makes them | clever-mint |
| the page reading them (`desk.ts`), before signing in, privacy page | sunny-lark |
| sign-in, limits, push, the timed function | plucky-cedar |
| D1: own things, alerts, deleting; owners' data | glad-sprout |
| the host: configuration, upload, local tool, live prices and history | cosy-basil |
| goals, tests in CI, the sum of a day's cost | brave-otter |
| safety: reads everything that touches a secret, a price or a person | kind-carrot |
| the alert check, side panels, this page | stock-desk-maker |
