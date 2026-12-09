ALTER TABLE users
    ADD COLUMN IF NOT EXISTS gender text;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS chk_users_gender;

ALTER TABLE users
    ADD CONSTRAINT chk_users_gender
    CHECK (gender IS NULL OR gender IN ('Male', 'Female'));
