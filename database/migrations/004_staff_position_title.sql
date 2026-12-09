-- Nullable to preserve existing staff records and older registration clients.
ALTER TABLE staff_profiles
    ADD COLUMN IF NOT EXISTS position_title varchar(120);
