-- Archive test/demo equipment without deleting its borrowing history.
ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_equipment_archived_active
    ON equipment (is_archived, is_active);

UPDATE equipment
   SET is_archived = true,
       is_active = false,
       updated_at = now()
 WHERE equipment_code LIKE 'SMP-%'
    OR description ILIKE '%[SAMPLE DATA]%'
    OR image_path LIKE 'samples/%'
    OR equipment_code LIKE 'E2E-%'
    OR equipment_name ILIKE 'E2E %';
