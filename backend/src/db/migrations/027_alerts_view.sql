-- Permission "see the alerts of the resources explicitly granted to me" (restricted technical accounts). Off by default.
-- It never opens the global alert stream: the server only returns neutral alerts (resource name + severity) for granted resources.
ALTER TABLE users ADD COLUMN alerts_view INTEGER NOT NULL DEFAULT 0;
