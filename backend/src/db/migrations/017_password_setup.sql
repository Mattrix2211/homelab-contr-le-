-- Users can change their own password (password_changed_at also tells "still the installer's initial password")
ALTER TABLE users ADD COLUMN password_changed_at TEXT;
-- First-steps checklist can be hidden per user
ALTER TABLE user_preferences ADD COLUMN setup_dismissed INTEGER NOT NULL DEFAULT 0;
