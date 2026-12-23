-- The key that signs the messages to devices. Made at first use and then never another one: that would
-- silently end what every device has agreed to.
CREATE TABLE push_key (id INTEGER PRIMARY KEY CHECK (id = 1), public TEXT NOT NULL, private TEXT NOT NULL);

-- Where a browser takes messages: one for each session, so that signing out ends them,
-- and one session for each: who allows them last in a browser gets them there, and nobody else.
CREATE TABLE push_devices (
  session TEXT PRIMARY KEY NOT NULL, person TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX push_devices_person ON push_devices (person);

-- Messages in line, one for each device. `met` is when the alert's level was reached, in ms.
CREATE TABLE push_waiting (id INTEGER PRIMARY KEY, session TEXT NOT NULL, person TEXT NOT NULL, text TEXT NOT NULL, met INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0);
CREATE INDEX push_waiting_person ON push_waiting (person);

-- Alerts told to a person on a day.
ALTER TABLE days ADD COLUMN told INTEGER NOT NULL DEFAULT 0;
