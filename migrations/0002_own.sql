-- What each person keeps: notes, flags, drawn lines, screens, alerts, layouts, settings, and lists of stocks.
-- `person` is the account's number as text. `value` is JSON, null for the mark of a deleted item. `changed` goes up with
-- each of a person's changes. Without row numbers, as every index costs another row written.
CREATE TABLE own (
  person TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, changed INTEGER NOT NULL, size INTEGER NOT NULL, value TEXT,
  PRIMARY KEY (person, kind, item)
) WITHOUT ROWID;

-- Everybody's alerts, for the check once a minute.
CREATE INDEX own_alerts ON own (kind) WHERE kind = 'alert' AND value IS NOT NULL;

-- A person's sums, so that no change has to go through all their things: the latest change, up to when marks were let go,
-- characters of all values, items of each kind (JSON), and marks. `stamp` is the change that was let in last.
-- Made only while the account is there, never by a change: what comes in for a deleted one finds none, and nothing is kept.
CREATE TABLE own_people (
  person TEXT NOT NULL PRIMARY KEY, changed INTEGER NOT NULL DEFAULT 0, forgotten INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0, counts TEXT NOT NULL DEFAULT '{}', marks INTEGER NOT NULL DEFAULT 0, stamp TEXT
) WITHOUT ROWID;

-- One row for everybody. `version` goes up with each change to any alert; `checked` is up to when prices were compared.
CREATE TABLE alert_checks (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, checked INTEGER NOT NULL);
INSERT INTO alert_checks VALUES (1, 0, 0);
