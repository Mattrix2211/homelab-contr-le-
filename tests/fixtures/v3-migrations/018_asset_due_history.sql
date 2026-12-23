-- Due dates keep their history: "done" no longer erases the date; an optional renewal period creates the next occurrence.
ALTER TABLE asset_records ADD COLUMN done_at TEXT;
ALTER TABLE asset_records ADD COLUMN renew_months INTEGER;
ALTER TABLE asset_records ADD COLUMN renewed_from TEXT;
