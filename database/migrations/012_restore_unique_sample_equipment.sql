-- Restore the existing sample inventory after confirming there are no duplicate
-- names within its categories or collisions with the other inventory.
UPDATE equipment
   SET is_archived = false,
       is_active = true,
       updated_at = now()
 WHERE (equipment_code LIKE 'SMP-%'
     OR description ILIKE '%[SAMPLE DATA]%'
     OR image_path LIKE 'samples/%')
   AND EXISTS (
       SELECT 1
         FROM equipment_categories c
        WHERE c.category_id = equipment.category_id
          AND c.is_active
   );
