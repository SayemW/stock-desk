-- Days that Yahoo has lost, given from somebody's own computer (scripts/give-day.ts). An evening puts one in where the history lacks it.
-- Zipped and as text (base64), in parts, like `pieces`: of each stock the day's prices and volume, and the close of the day before.
CREATE TABLE given_days (
  day TEXT NOT NULL, part INTEGER NOT NULL, parts INTEGER NOT NULL, given TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (day, part)
) WITHOUT ROWID;
