-- What a pending "post to Finances" needs to be retried safely after a crash (the transaction itself is idempotent via imported_id).
ALTER TABLE asset_records ADD COLUMN finance_target TEXT;
