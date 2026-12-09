CREATE TABLE IF NOT EXISTS units (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(120) NOT NULL,
    type text NOT NULL CHECK (type IN ('department', 'office')),
    college_id int REFERENCES colleges(college_id),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_units_college_name UNIQUE (college_id, name),
    CONSTRAINT ck_units_type_college CHECK (
        (type = 'department' AND college_id IS NOT NULL)
        OR (type = 'office' AND college_id IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_units_office_name
    ON units (name) WHERE type = 'office' AND college_id IS NULL;

INSERT INTO units (name, type, college_id)
SELECT d.name, 'department', c.college_id
FROM (VALUES
    ('College of Science and Mathematics', 'Department of Mathematics and Statistics'),
    ('College of Science and Mathematics', 'Department of Biology'),
    ('College of Science and Mathematics', 'Department of Chemistry'),
    ('College of Science and Mathematics', 'Department of Physics'),
    ('College of Computing Studies', 'Department of Computer Science'),
    ('College of Computing Studies', 'Department of Information Technology'),
    ('College of Teacher Education', 'Department of Elementary Education'),
    ('College of Teacher Education', 'Department of Secondary Education'),
    ('College of Teacher Education', 'Department of Early Childhood Education'),
    ('College of Teacher Education', 'Department of Special Needs Education'),
    ('College of Teacher Education', 'Integrated Laboratory School'),
    ('College of Liberal Arts', 'Department of English'),
    ('College of Liberal Arts', 'Department of Filipino'),
    ('College of Liberal Arts', 'Department of History'),
    ('College of Liberal Arts', 'Department of Political Science'),
    ('College of Liberal Arts', 'Department of Psychology'),
    ('College of Liberal Arts', 'Department of Mass Communication'),
    ('College of Home Economics', 'Department of Home Economics'),
    ('College of Home Economics', 'Department of Hospitality Management'),
    ('College of Home Economics', 'Department of Nutrition and Dietetics'),
    ('College of Social Work and Community Development', 'Department of Social Work'),
    ('College of Social Work and Community Development', 'Department of Community Development')
) AS d(college_name, name)
JOIN colleges c ON c.college_name = d.college_name
ON CONFLICT DO NOTHING;

INSERT INTO units (name, type, college_id)
SELECT o.name, 'office', NULL
FROM (VALUES
    ('Office of the President'),
    ('Office of the Vice President for Academic Affairs'),
    ('Office of the Vice President for Administration and Finance'),
    ('Office of the Vice President for Research, Extension and Development'),
    ('Office of the University Registrar'),
    ('Admission Office'),
    ('Office of Student Affairs'),
    ('Guidance and Counseling Office'),
    ('Scholarship Office'),
    ('University Health Services'),
    ('Alumni Affairs Office'),
    ('Accounting Office'),
    ('Budget Office'),
    ('Cashier''s Office'),
    ('Human Resource Management Office'),
    ('Supply and Property Management Office'),
    ('Procurement Office'),
    ('Records Office'),
    ('Internal Audit Office'),
    ('Legal Office'),
    ('Physical Plant and General Services Office'),
    ('Security Office'),
    ('ICT / Management Information Systems Office'),
    ('University Library'),
    ('Research Office'),
    ('Extension Office'),
    ('Planning and Development Office'),
    ('Quality Assurance Office'),
    ('Public Information Office'),
    ('International Affairs Office'),
    ('Gender and Development Office'),
    ('NSTP Office'),
    ('Sports Development Office')
) AS o(name)
ON CONFLICT DO NOTHING;
