-- 001_reference_data.sql : official colleges, programs and equipment categories.
-- Idempotent: safe to run more than once.

INSERT INTO colleges (college_code, college_name) VALUES
    ('CLA',   'College of Liberal Arts'),
    ('CSM',   'College of Science and Mathematics'),
    ('CTE',   'College of Teacher Education'),
    ('CHE',   'College of Home Economics'),
    ('CSWCD', 'College of Social Work and Community Development'),
    ('CCS',   'College of Computing Studies')
ON CONFLICT (college_code) DO NOTHING;

INSERT INTO programs (college_id, program_code, program_name)
SELECT c.college_id, p.program_code, p.program_name
FROM (VALUES
    -- College of Liberal Arts (7)
    ('CLA','BSA',        'Bachelor of Science in Accountancy (BSA)'),
    ('CLA','BSE',        'Bachelor of Science in Economics (BSE)'),
    ('CLA','AB-ENG',     'Bachelor of Arts in English / English Language Studies'),
    ('CLA','AB-HIST',    'Bachelor of Arts in History'),
    ('CLA','AB-POLSCI',  'Bachelor of Arts in Political Science'),
    ('CLA','AB-MASSCOM', 'Bachelor of Arts in Mass Communication (Journalism and Broadcasting)'),
    ('CLA','BS-PSYCH',   'Bachelor of Science in Psychology (BS Psych)'),
    -- College of Science and Mathematics (5)
    ('CSM','BS-BIO',     'Bachelor of Science in Biology'),
    ('CSM','BS-CHEM',    'Bachelor of Science in Chemistry'),
    ('CSM','BS-MATH',    'Bachelor of Science in Mathematics'),
    ('CSM','BS-PHYS',    'Bachelor of Science in Physics'),
    ('CSM','BS-STAT',    'Bachelor of Science in Statistics'),
    -- College of Teacher Education (9)
    ('CTE','BECED',      'Bachelor of Early Childhood Education (BECED)'),
    ('CTE','BEED',       'Bachelor of Elementary Education (BEED)'),
    ('CTE','BSED-FIL',   'Bachelor of Secondary Education (BSED) – Filipino'),
    ('CTE','BSED-MATH',  'Bachelor of Secondary Education (BSED) – Mathematics'),
    ('CTE','BSED-SCI',   'Bachelor of Secondary Education (BSED) – Sciences'),
    ('CTE','BSED-SS',    'Bachelor of Secondary Education (BSED) – Social Studies'),
    ('CTE','BSED-VE',    'Bachelor of Secondary Education (BSED) – Values Education'),
    ('CTE','BSED-ENG',   'Bachelor of Secondary Education (BSED) – English'),
    ('CTE','BCAED',      'Bachelor of Culture and Arts Education (BCAED)'),
    -- College of Home Economics (4)
    ('CHE','BSND',       'Bachelor of Science in Nutrition and Dietetics (BSND – Ladderized)'),
    ('CHE','BSFT',       'Bachelor of Science in Food Technology (BSFT)'),
    ('CHE','BSHE',       'Bachelor of Science in Home Economics (BSHE)'),
    ('CHE','AHSE',       'Associate in Health Science Education (AHSE)'),
    -- College of Social Work and Community Development (2)
    ('CSWCD','BSSW',     'Bachelor of Science in Social Work (BSSW)'),
    ('CSWCD','BSCD',     'Bachelor of Science in Community Development (BSCD)'),
    -- College of Computing Studies (4)
    ('CCS','BSIT',       'Bachelor of Science in Information Technology (BSIT)'),
    ('CCS','BSCS',       'Bachelor of Science in Computer Science (BSCS)'),
    ('CCS','ACT-APPDEV', 'Associate in Computer Technology (ACT) – Application Development'),
    ('CCS','ACT-NET',    'Associate in Computer Technology (ACT) – Networking')
) AS p(college_code, program_code, program_name)
JOIN colleges c ON c.college_code = p.college_code
ON CONFLICT (program_code) DO NOTHING;

INSERT INTO equipment_categories (category_name, description) VALUES
    ('Computer and IT Equipment',        'Laptops, desktops, peripherals and networking devices.'),
    ('Audio-Visual Equipment',           'Projectors, screens, speakers, microphones and sound equipment.'),
    ('Laboratory Equipment',             'Instruments and apparatus for laboratory work.'),
    ('Office Equipment',                 'Printers, scanners, shredders and office supplies.'),
    ('Sports Equipment',                 'Equipment used for campus sports and physical education.'),
    ('Photography and Media Equipment',  'Cameras, tripods, lighting and media production gear.'),
    ('Electrical Equipment',             'Electrical tools, power and testing equipment.'),
    ('Other Campus Equipment',           'Other equipment available for campus activities.')
ON CONFLICT (category_name) DO NOTHING;
