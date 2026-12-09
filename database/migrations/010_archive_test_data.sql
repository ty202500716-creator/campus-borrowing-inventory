-- Hide test accounts and generated/demo inventory while preserving borrowing and audit history.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_users_archived_role_status
    ON users (is_archived, role_id, account_status);

UPDATE users
   SET is_archived = true,
       account_status = 'suspended'
 WHERE role_id <> 3
   AND lower(email) LIKE '%@test.edu';

UPDATE equipment
   SET is_active = false,
       updated_at = now()
 WHERE equipment_code LIKE 'SMP-%'
    OR description ILIKE '%[SAMPLE DATA]%'
    OR image_path LIKE 'samples/%'
    OR equipment_code LIKE 'E2E-%'
    OR equipment_name ILIKE 'E2E %';
