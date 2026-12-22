-- What a person has used of a day, for the most that one may: one row, gone the day after.
-- `symbols` are the stocks opened, as " AAPL MSFT ", so that each counts once.
CREATE TABLE days (
  day TEXT NOT NULL, person TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, stocks INTEGER NOT NULL DEFAULT 0, symbols TEXT NOT NULL DEFAULT ' ',
  PRIMARY KEY (day, person)
) WITHOUT ROWID;
