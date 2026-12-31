-- A person's calls for live prices, counted apart: a tab in view makes one every few seconds.
ALTER TABLE days ADD COLUMN live INTEGER NOT NULL DEFAULT 0;
