DO $$
DECLARE
    canonical_category_id int;
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM equipment_categories
         WHERE category_name ~* '^Musical Instruments[[:space:]]+[[:alnum:]]{8}$'
    ) THEN
        RETURN;
    END IF;

    INSERT INTO equipment_categories (category_name, description)
    VALUES ('Musical Instruments', 'Musical instruments and related equipment.')
    ON CONFLICT (category_name) DO NOTHING;

    SELECT category_id
      INTO canonical_category_id
      FROM equipment_categories
     WHERE category_name = 'Musical Instruments';

    UPDATE equipment_categories
       SET is_active = true
     WHERE category_id = canonical_category_id;

    UPDATE equipment
       SET category_id = canonical_category_id
     WHERE category_id IN (
        SELECT category_id
          FROM equipment_categories
         WHERE category_id <> canonical_category_id
           AND category_name ~* '^Musical Instruments[[:space:]]+[[:alnum:]]{8}$'
     );

    UPDATE equipment_categories
       SET is_active = false
     WHERE category_id <> canonical_category_id
       AND category_name ~* '^Musical Instruments[[:space:]]+[[:alnum:]]{8}$';
END $$;
