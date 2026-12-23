-- How much the app is used, for its owner. Of a person only when they were last here, in ms.
CREATE TABLE seen (person TEXT PRIMARY KEY NOT NULL, last INTEGER NOT NULL) WITHOUT ROWID;
-- Of a day (UTC) only sums for everybody together: accounts made, people here, and visits.
CREATE TABLE visit_days (
  day TEXT PRIMARY KEY NOT NULL, made INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 0, visits INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
