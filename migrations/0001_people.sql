-- Who has signed in, and in which browsers: Google's id and the name to show, never the e-mail address,
-- and of a session only the hash of what the browser holds. A person's number is never given twice.
CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, google TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY, person TEXT NOT NULL, rule TEXT NOT NULL, ends INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_person ON sessions (person);
