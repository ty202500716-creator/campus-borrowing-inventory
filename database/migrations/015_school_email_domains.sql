DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM users
     WHERE role_id IN (1, 2)
       AND length(split_part(email, '@', 1) || '@school.edu.ph') > 150
  ) THEN
    RAISE EXCEPTION 'Cannot normalize student/staff email addresses: a target address exceeds 150 characters.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM users AS source
      JOIN users AS existing
        ON lower(existing.email) = lower(split_part(source.email, '@', 1) || '@school.edu.ph')
       AND existing.user_id <> source.user_id
     WHERE source.role_id IN (1, 2)
       AND lower(existing.email) <> lower(source.email)
  ) THEN
    RAISE EXCEPTION 'Cannot normalize student/staff email addresses: a target address is already in use.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM users
     WHERE role_id IN (1, 2)
     GROUP BY lower(split_part(email, '@', 1) || '@school.edu.ph')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize student/staff email addresses: multiple accounts would share a target address.';
  END IF;
END $$;

UPDATE users
   SET email = lower(split_part(email, '@', 1) || '@school.edu.ph')
 WHERE role_id IN (1, 2)
   AND email <> lower(split_part(email, '@', 1) || '@school.edu.ph');
