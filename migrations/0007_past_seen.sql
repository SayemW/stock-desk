-- The past days a person has looked at on a day, as " 2026-12-01 2026-11-30 ", so that each counts once.
ALTER TABLE days ADD COLUMN past TEXT NOT NULL DEFAULT ' ';
