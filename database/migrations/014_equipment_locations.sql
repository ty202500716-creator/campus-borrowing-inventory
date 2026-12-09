ALTER TABLE equipment_categories
    ADD COLUMN IF NOT EXISTS pickup_location varchar(150),
    ADD COLUMN IF NOT EXISTS return_location varchar(150),
    ADD COLUMN IF NOT EXISTS office_hours varchar(100),
    ADD COLUMN IF NOT EXISTS location_notes text;

ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS pickup_location_override varchar(150),
    ADD COLUMN IF NOT EXISTS return_location_override varchar(150);

ALTER TABLE borrowing_request_items
    ADD COLUMN IF NOT EXISTS pickup_location varchar(150),
    ADD COLUMN IF NOT EXISTS return_location varchar(150),
    ADD COLUMN IF NOT EXISTS office_hours varchar(100),
    ADD COLUMN IF NOT EXISTS location_notes text;

UPDATE equipment_categories AS c
   SET pickup_location = seed.pickup_location,
       return_location = seed.return_location,
       office_hours = seed.office_hours,
       location_notes = seed.location_notes
  FROM (VALUES
    ('Computer and IT Equipment', 'IT Office, Computer Laboratory', 'IT Office, Computer Laboratory', 'Mon-Fri, 8:00 AM-5:00 PM', 'Bring your student ID. IT staff will check the item with you.'),
    ('Audio-Visual Equipment', 'AV Room, Media Center', 'AV Room, Media Center', 'Mon-Fri, 8:00 AM-5:00 PM', 'Test the equipment before leaving the room.'),
    ('Laboratory Equipment', 'Laboratory Stockroom', 'Laboratory Stockroom', 'Mon-Fri, 8:00 AM-4:30 PM', 'Lab staff must be present at pickup and return.'),
    ('Office Equipment', 'Property and Supply Office', 'Property and Supply Office', 'Mon-Fri, 8:00 AM-5:00 PM', 'Report any missing parts at return.'),
    ('Sports Equipment', 'PE Office, Gym Equipment Room', 'PE Office, Gym Equipment Room', 'Mon-Sat, 8:00 AM-5:00 PM', 'Return items clean and dry.'),
    ('Photography and Media Equipment', 'Media Center, Student Affairs Office', 'Media Center, Student Affairs Office', 'Mon-Fri, 8:00 AM-5:00 PM', 'Cameras and lenses are checked for scratches at return.'),
    ('Electrical Equipment', 'Electrical Workshop, Tool Room', 'Electrical Workshop, Tool Room', 'Mon-Fri, 8:00 AM-4:30 PM', 'Wear safety gear when required.'),
    ('Other Campus Equipment', 'Property and Supply Office', 'Property and Supply Office', 'Mon-Fri, 8:00 AM-5:00 PM', 'Ask the staff if you are unsure where an item is kept.')
  ) AS seed(category_name, pickup_location, return_location, office_hours, location_notes)
 WHERE c.category_name = seed.category_name
   AND c.pickup_location IS NULL;
