-- Per-user calendar display preferences (layout, first weekday, colours per source, hidden calendars).
ALTER TABLE user_preferences ADD COLUMN calendar_prefs TEXT;
