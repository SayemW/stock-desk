# After an evening's build, and an evening at home

Not part of the app: what brave-otter-31 looked at. On a branch only, never to be merged. Nothing here holds a price or a key.

## The day's file, through the app's own code

`release-look.ts` puts single rows of a day's file through the app's own reading, so it says what the page will show, not what the
file holds: two numbers that were called wrong from the file alone were right online. With the day before as a second file it also names who
lost or got a number of shares and whose marks of an old split are others. Some 5 seconds. Use the code of main.

What it can't know, as it isn't in the file: a split that only the prices have, since the row was read (it takes those the row was read with,
and those in `corrections.ts`), and Yahoo's number of shares. For these, look at the page.

```
for day in 2026-12-30 2026-12-31; do gh release download data-$day -R SayemW/stock-desk -D $day; gunzip -k $day/companies.sqlite.gz; done
DATA_DIR=$(mktemp -d) node evening-checks/release-look.ts 2026-12-31/companies.sqlite 2026-12-30/companies.sqlite
```

## An evening at home

The app itself on 299 stocks, from before the bell to the final volumes the next morning. `E` is a new folder outside of the repository: the
snapshots in it have Yahoo's prices, so they are never put anywhere.

1. `E=… FROM=a/full/stock-desk.sqlite node evening-checks/make.ts` makes the folder's data: 299 stocks whose last day is some days back.
   The day it counts back from is written in the script (2026-12-21).
2. The server, with each of its requests noted without prices, and the net taken away for four minutes at a set time:
   `DATA_DIR=$E/data PORT=4631 NET=$E/net.jsonl CUT=$E/cut CUT_AT=2026-12-30T21:20:45Z node --import ./evening-checks/net.mjs src/server/main.ts > $E/server.log`
   Build the page first (`npm run build`), or it shows an old one.
3. `E=… evening-checks/sched.sh` looks at set times (they are in the script) with `look.ts`: which day each stock has, what the lists, groups and
   ratings go by, how long answers take, with a picture of the page.
4. `E=… node evening-checks/diff.cjs night volumes` compares two looks: how many closes and volumes moved.

Stop the server by its own number. Not looked at this way: all 5,900 stocks, a computer that sleeps, the desktop app's window.
