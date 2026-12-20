CREATE TABLE notification_settings (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  revision INTEGER NOT NULL CHECK (revision>=1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  deadline INTEGER NOT NULL CHECK (deadline IN (0,1)),
  first_hours INTEGER NOT NULL CHECK (first_hours BETWEEN 1 AND 168),
  second_hours INTEGER NOT NULL CHECK (second_hours BETWEEN 1 AND 168 AND second_hours<=first_hours),
  brief INTEGER NOT NULL CHECK (brief IN (0,1)),
  clock TEXT NOT NULL,
  enabled_since INTEGER NOT NULL CHECK (enabled_since>=0),
  deadline_since INTEGER NOT NULL CHECK (deadline_since>=0),
  brief_since INTEGER NOT NULL CHECK (brief_since>=0)
) STRICT;
