-- Things that a person has kept, changed or deleted on a day in requests that take many.
ALTER TABLE days ADD COLUMN things INTEGER NOT NULL DEFAULT 0;
