-- The table of each past day, zipped and as text (base64), in parts: a statement may have 100 KB, and a day
-- has about 1 MB. `parts` is how many a day has, so that one that came only in part isn't given out.
CREATE TABLE past_days (
  day TEXT NOT NULL, part INTEGER NOT NULL, parts INTEGER NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (day, part)
) WITHOUT ROWID;
