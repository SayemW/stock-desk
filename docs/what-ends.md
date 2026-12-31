# What would stop by itself within a year

For when nobody works on the app any more. State: 23 December 2026. No year is fixed anywhere in the code: holidays, quarters and past
days are worked out, and old files are cleared away. What's left depends on others, or on a date.
**Nothing breaks at once:** where new data stops coming, at home or online, the app goes on with its last day.

**Where one notices it.** In the app, "Ratings from …, …'s are late" stands in the top bar when a session's are missing 12 hours after its close. Before that, once their usual time has passed, "Taking longer than usual".
On GitHub, the issue "The daily data needs a look" comes with a mail to the owner, and closes by itself. That issue is opened by the same workflow as
the build, so it can't tell when nothing starts it at all. That line can.

## With a date

| What stops | When | How one notices | What to do |
|---|---|---|---|
| **GitHub's timers:** no new Owners. The daily build goes on: the online version starts it too, by its own clock | after 60 days without activity in the repository. Whether a nightly release counts as activity, GitHub doesn't say | an old quarter's date in the Owners panel, no issue | on GitHub: Actions → Owners → "Enable workflow", the same for "Start the daily build". A workflow that keeps itself on isn't the way: GitHub has blocked a well-known tool for it over its terms of service |
| **The key that starts the build** (`GITHUB_START`, a secret of the online version) | never by date, if made without one; when somebody deletes it, or puts back a version from before it was set | not at all while GitHub's timers still run; once they are off too, the line in the top bar and no issue | make a new one at GitHub: fine-grained, this repository alone, only "Actions: read and write"; type it in at the host |
| **The host's key** (Cloudflare token): no upload | on the end date chosen when it was made | the upload is red, the online app says "Prices from …" | make a new one with the same rights and put it into the environment `host` |
| **Node 22:** no more security fixes | end of April 2027 | not at all, it goes on running | raise the version in the workflows and in `package.json` |
| **Old versions of GitHub's own steps** (`checkout@v4` and others) | when GitHub retires them, announced in the runs' notes | runs turn red, the line in the top bar | raise the version |
| **What the build has downloaded** (GitHub's cache) | after 7 days in which no build used it, or over 10 GB | the next build takes about 3.5 hours | nothing, it fetches the figures again. **Adjusted earnings** aren't kept anywhere else yet: up to 10 hours of reading |
| **Signing in with Google** | as far as we know, after about six months in which nobody signs in | a mail from Google before it | sign in once |

## When others change something

| What stops | How one notices | What to do |
|---|---|---|
| **Yahoo's prices:** the address is unofficial, and there is no second source. Without them no build, live prices, alerts or longer history | the line in the top bar and an issue; the alerts panel says when prices were last checked | change the reader of Yahoo's answer |
| **Yahoo loses a single day,** as it did with 22 December 2026: listed, but without a price | the log of the build and the night: for how many stocks the day was kept, put together, or is missing | nothing: the day is put together from its hours (`src/shared/lost-day.ts`), with its volume as "not known", which averages leave out (`src/shared/volume.ts`), until Yahoo has it again. Both take about 40 minutes longer meanwhile |
| **Yahoo refuses only the host:** online no minutes, headlines or history over two years, while the daily data stays fine | **neither the line in the top bar nor the issue tells.** "No prices for … right now" in a chart by minutes, or one by week that goes back only two years | the same; whether Yahoo lets the host ask, only trying shows |
| **SEC refuses, or moves its files** | the build is red: the line in the top bar and an issue. Owners: a red run on Sunday and an old quarter's date in the panel, no issue | read the run's log; is the contact address still right? |
| **A company names a line in its reports differently:** its newest quarter stays empty | **only when many do.** The build is red, with the line in the top bar and an issue, once fewer than 88% of companies have earnings for a recent quarter, or fewer than 82% sales. A single company shows only on its own page | add the name in `src/server/` (`sales.ts` for sales) |
| **A company words its earnings release differently:** no adjusted earnings for that quarter | **not by itself**, the quarter is empty, and nothing counts such quarters | teach the reader of releases in `src/server/` the new words |
| **A split that Yahoo leaves out:** a false jump and a false RS Rating | a jump in the chart that no news explains | most are found by the build; the others go into `src/shared/corrections.ts` by hand |
| **The exchange closes on a day nobody planned** | the line in the top bar and an issue for a session that never was; both go with the next one | add the day to `CLOSED` in `src/shared/calendar.ts`, for the history |
| **Trading ends early on a day no rule knows** | nothing by itself: prices count as open until 16:00 in New York | add the day and the minute of its end to `EARLY` in `src/shared/calendar.ts`, before that day if it was announced |
| **A new browser version breaks something** | only by using it: the page tests run when code changes, and only in Chromium | run the checks on GitHub again |

## What doesn't stop

- **Room on the host:** past days stay at about 240 of 500 MB, as each night clears what is over a year old. Up to nine nights left out in a row
  are made up for.
- **A failed or missed build:** there are up to five starts a night, and each looks first whether the day is there. GitHub may start one
  hours late or not at all: on the first night one of two came, at 02:25 UTC.
- **Alerts and people's own things:** the key for messages has no end. It must never be lost, though: it's in the database, and with a new one
  everybody would have to switch messages on again.
- **Ratings:** only the limits in dollars lose a little of their meaning, over many years.
