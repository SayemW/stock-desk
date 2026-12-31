# Two evenings side by side, and the count of the fourth quarters

Not part of the app: what kind-carrot-53 looked at. On a branch only, never to be merged. The two scripts for the
fourth quarters are as they were written for one evening: dense, and right only for the files named here.

```
for day in 2026-12-30 2026-12-31; do gh release download data-$day -R SayemW/stock-desk -D $day; gunzip -k $day/*.gz; done
node evening-checks/filed.mjs 2026-12-30 2026-12-31          # every filed figure, share count, letter, rating and rank that moved
node evening-checks/filed.mjs 2026-12-30 2026-12-31 SBS HG   # some stocks in full
```

`glad-sprout/evening-checks` has the same for adjusted figures and for who lost or got all figures.

**A number that looks wrong in these files needn't be wrong online.** Run it through the app's own code, or look at the
page: `inSingleShares` puts JBS right, for one.

## The fourth quarters

`fourth-quarters.csv` is in the artifact `release-quarters` of the workflow "How often a release has the filing's
figures" (run 52882048096; kept 14 days, and made again by a new run).

```
export DATA_DIR=$(mktemp -d) BULK=0
node evening-checks/fourth-quarters.mts fourth-quarters.csv 2026-12-30          # what moves by the rule, by name
node evening-checks/fourth-quarters-profit.mts fourth-quarters.csv 2026-12-30   # the larger moves against the quarter's profit
```

## The fourth quarters as built, for the build of 31 December

- `fourth-quarters-taken.csv`: every quarter that becomes the figure of a release, with ours of today, on the data of 30 December and the releases read by run 52882048096. A company with a new filing or a newly read release may come in addition.
- `fourth-quarters-ratings.csv`: the EPS Ratings that move by it alone, before and after.
- `fourth-quarters-in-app.mts`: made both, with the code of `kind-carrot/fourth-quarters`; its paths are those of my folders.
