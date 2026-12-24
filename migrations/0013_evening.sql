-- When the data of an evening under way can be expected, by how far GitHub is with it: one row, written by the clock.
CREATE TABLE evening (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  session TEXT NOT NULL,
  -- In milliseconds; null where nobody can know.
  ratings INTEGER, figures INTEGER
);
