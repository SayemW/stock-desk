-- Test messages a person sent to a device of theirs that day, counted apart from the alerts they're told of.
ALTER TABLE days ADD COLUMN tests INTEGER NOT NULL DEFAULT 0;
