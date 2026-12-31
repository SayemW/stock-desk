Never to be merged. What plucky-cedar-47 ran after each build and for the count of the owners' equity.

**After a build:** put two releases side by side and unpack them, then

    gh release download data-2026-12-30 --dir d30 && gunzip d30/*.gz
    python3 -I compare.py d29 d30     # EPS Ratings and Business letters that moved, by what changed underneath
    python3 -I risen.py d30           # once a week: unlisted splits

In `compare.py` "new report" also stands for a new `READING`, as every company is read anew then.

**The owners' equity:** `equity.mts` gives each company's equity of five years by the code in `SRC`, `equity-letters.mts` the letters by two of these.
Run it once with main and once with `plucky-cedar/owners-equity`. FACTS is the artifact of `all-facts.yml`.

    BULK=0 SEC=0 SRC=<checkout>/src/ DATA_DIR=<empty> node equity.mts FACTS.jsonl.gz d30/companies.sqlite new.jsonl
    BULK=0 SEC=0 SRC=<checkout>/src/ DATA_DIR=<empty> node equity-letters.mts old.jsonl new.jsonl letters.json /full/path/d30 2026-12-30

`letters.json` has for each symbol the published letter, today's code's and the new one's, then both EPS Ratings.

`owners-equity-moves.csv` is what the pull request changes: a row for each year whose equity moves, with the letter before and after.
Rows without a year are companies next to a border that others push over it. By the release of 30 December 2026. The companies SEC's
download doesn't have aren't in it, see the pull request.
