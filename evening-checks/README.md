# Two evenings of the day's data, side by side

Not part of the app: what glad-sprout-12 looked at after each evening's build. On a branch only, never to be merged.

```
for day in 2026-12-30 2026-12-31; do gh release download data-$day -R SayemW/stock-desk -D $day; gunzip -k $day/companies.sqlite.gz; done
python3 -I evening-checks/records.py 2026-12-30 2026-12-31             # who lost or got all figures
python3 -I evening-checks/records.py 2026-12-30 2026-12-31 BEP BIP BN  # some in full
python3 -I evening-checks/figures.py 2026-12-30 2026-12-31             # adjusted figures, growth, EPS Ratings that moved
```

The build's log: `gh api --allow-escape-sequences repos/SayemW/stock-desk/actions/jobs/JOB/logs`.

`moves.py OLD NEW`: a night held against the lists of #648 (fourth quarters) and #649 (equity); the lists lie beside it.
