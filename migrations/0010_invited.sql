-- Whom the owner has invited beside the address in the settings. Never the e-mail address: only what a key
-- makes of it, and a name that the owner typed. `key` stands for the key it was made with.
CREATE TABLE invited (hash TEXT PRIMARY KEY NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, added INTEGER NOT NULL) WITHOUT ROWID;
