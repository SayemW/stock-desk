-- Whose app this is: one row at most, the account that signed in while nobody else was invited.
CREATE TABLE owner (id INTEGER PRIMARY KEY CHECK (id = 1), person TEXT NOT NULL);
