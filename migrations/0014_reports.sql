-- Bug reports of a day, so that the same one is sent once and nobody sends too many. Gone the day after.
-- Neither what was written nor who sent which: `id` stands for the text, `sender` for a network address, and nothing joins the two.
CREATE TABLE reports (day TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, id)) WITHOUT ROWID;
CREATE TABLE report_senders (day TEXT NOT NULL, sender TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, sender)) WITHOUT ROWID;
