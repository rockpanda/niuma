CREATE TABLE report_delivery_settings (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  revision INTEGER NOT NULL CHECK(revision>=1),
  daily INTEGER NOT NULL CHECK(daily IN (0,1)),
  daily_clock TEXT NOT NULL,
  daily_template TEXT NOT NULL,
  daily_since INTEGER NOT NULL CHECK(daily_since>=0),
  weekly INTEGER NOT NULL CHECK(weekly IN (0,1)),
  weekly_clock TEXT NOT NULL,
  weekly_day INTEGER NOT NULL CHECK(weekly_day BETWEEN 0 AND 6),
  weekly_template TEXT NOT NULL,
  weekly_since INTEGER NOT NULL CHECK(weekly_since>=0)
) STRICT;
