-- Per-user appearance (theme, accent, density, navigation) and home widgets
ALTER TABLE user_preferences ADD COLUMN appearance TEXT;
ALTER TABLE user_preferences ADD COLUMN home_layout TEXT;
