-- The past days that a person has opened on a day, as " 2026-12-01 2026-12-02 ", so that each counts once.
ALTER TABLE days ADD COLUMN past TEXT NOT NULL DEFAULT ' ';
