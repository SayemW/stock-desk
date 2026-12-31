-- The evenings that are whole. An evening's line is written last, so one that stopped halfway isn't here.
-- `made` is its name, when it was made in UTC, as in 2026-12-23T22:31, and `day` the session it goes up to.
CREATE TABLE evenings (made TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL) WITHOUT ROWID;

-- What each evening brought, zipped and as text (base64), in parts: a statement may have 100 KB. By `kind`:
-- stock: all that is kept of the stock `name`. changes: the days that are new or other, of all stocks. beside: by `name`, what isn't a price.
CREATE TABLE pieces (
  kind TEXT NOT NULL, name TEXT NOT NULL, made TEXT NOT NULL, part INTEGER NOT NULL, parts INTEGER NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (kind, name, made, part)
) WITHOUT ROWID;
