-- Database rule tests. Run against a database that already has the migrations and
-- seeds applied (they roll back, nothing is left behind):
--   psql -v ON_ERROR_STOP=1 -d <db> -f database/tests/schema_rules_test.sql
BEGIN;

CREATE FUNCTION pg_temp.must_fail(label text, stmt text) RETURNS void AS $$
BEGIN
    BEGIN
        EXECUTE stmt;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'PASS  (blocked) %  -> %', label, SQLERRM;
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL  % was NOT blocked', label;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION pg_temp.must_equal(label text, actual anyelement, expected anyelement) RETURNS void AS $$
BEGIN
    IF actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'FAIL  %: expected %, got %', label, expected, actual;
    END IF;
    RAISE NOTICE 'PASS  % = %', label, actual;
END;
$$ LANGUAGE plpgsql;

-- Reference data ---------------------------------------------------------------
SELECT pg_temp.must_equal('colleges', (SELECT count(*) FROM colleges)::int, 6);
SELECT pg_temp.must_equal('programs', (SELECT count(*) FROM programs)::int, 31);
SELECT pg_temp.must_equal('categories', (SELECT count(*) FROM equipment_categories)::int, 8);
SELECT pg_temp.must_equal('roles', (SELECT count(*) FROM roles)::int, 3);
SELECT pg_temp.must_equal('staff departments', (SELECT count(*) FROM units WHERE type='department')::int, 22);
SELECT pg_temp.must_equal('non-academic offices', (SELECT count(*) FROM units WHERE type='office')::int, 33);
SELECT pg_temp.must_equal('ACT programs separate', (SELECT count(*) FROM programs WHERE program_name LIKE 'Associate in Computer Technology%')::int, 2);
SELECT pg_temp.must_equal('BSED majors separate', (SELECT count(*) FROM programs WHERE program_name LIKE 'Bachelor of Secondary Education%')::int, 6);

-- Accounts ----------------------------------------------------------------------
INSERT INTO users (role_id, first_name, last_name, email, password_hash, account_status)
VALUES (3, 'Test', 'Admin', 'admin@test.local', 'x', 'active');
SELECT pg_temp.must_fail('second Admin', $$INSERT INTO users (role_id, first_name, last_name, email, password_hash) VALUES (3,'Two','Admin','admin2@test.local','x')$$);
INSERT INTO users (role_id, first_name, last_name, email, password_hash)
VALUES (1, 'Stu', 'Dent', 'Stu@Test.Local', 'x');
SELECT pg_temp.must_fail('duplicate e-mail (case-insensitive)', $$INSERT INTO users (role_id, first_name, last_name, email, password_hash) VALUES (2,'A','B','stu@test.local','x')$$);
SELECT pg_temp.must_equal('new accounts default to pending', (SELECT account_status FROM users WHERE email='Stu@Test.Local'), 'pending');
SELECT pg_temp.must_fail('invalid status', $$UPDATE users SET account_status='hacked' WHERE email='Stu@Test.Local'$$);

INSERT INTO student_profiles (user_id, student_number, college_id, program_id, year_level)
SELECT u.user_id, '2023-0001', p.college_id, p.program_id, 3 FROM users u, programs p
 WHERE u.email='Stu@Test.Local' AND p.program_code='BSIT';
INSERT INTO users (role_id, first_name, last_name, email, password_hash)
VALUES (1, 'Stu2', 'Dent2', 'stu2@test.local', 'x');
SELECT pg_temp.must_fail('duplicate student number', $$INSERT INTO student_profiles (user_id, student_number, college_id, program_id, year_level)
  SELECT u.user_id, '2023-0001', p.college_id, p.program_id, 2 FROM users u, programs p WHERE u.email='stu2@test.local' AND p.program_code='BSIT'$$);
INSERT INTO users (role_id, first_name, last_name, email, password_hash, account_status)
VALUES (2, 'Sta', 'Ff', 'staff@test.local', 'x', 'active');
INSERT INTO staff_profiles (user_id, staff_number, college_id, department)
SELECT u.user_id, 'S-100', c.college_id, 'IT Office' FROM users u, colleges c WHERE u.email='staff@test.local' AND c.college_code='CCS';
INSERT INTO users (role_id, first_name, last_name, email, password_hash, account_status)
VALUES (2, 'Office', 'Staff', 'office-staff@test.local', 'x', 'active');
INSERT INTO staff_profiles (user_id, staff_number, college_id, department)
SELECT user_id, 'S-101', NULL, 'Office of the University Registrar'
  FROM users WHERE email='office-staff@test.local';
SELECT pg_temp.must_fail('duplicate office option', $$INSERT INTO units (name, type, college_id) VALUES ('Accounting Office', 'office', NULL)$$);

-- Equipment ----------------------------------------------------------------------
SELECT pg_temp.must_fail('negative stock', $$UPDATE equipment SET available_quantity = -1 WHERE equipment_code='SMP-CIT-KEY'$$);
SELECT pg_temp.must_fail('available > total', $$UPDATE equipment SET available_quantity = total_quantity + 1 WHERE equipment_code='SMP-CIT-KEY'$$);
SELECT pg_temp.must_fail('duplicate equipment code', $$INSERT INTO equipment (category_id, equipment_code, equipment_name) SELECT category_id,'SMP-CIT-KEY','Dup' FROM equipment_categories LIMIT 1$$);
SELECT pg_temp.must_fail('duplicate asset tag', $$INSERT INTO equipment_units (equipment_id, asset_tag) SELECT equipment_id,'SMP-CIT-DELL-01' FROM equipment LIMIT 1$$);

-- Request --------------------------------------------------------------------------
INSERT INTO borrowing_requests (request_code, borrower_id, purpose, intended_borrow_date, requested_due_date)
SELECT 'REQ-T-1', user_id, 'Thesis defense', current_date, current_date + 3 FROM users WHERE email='Stu@Test.Local';
SELECT pg_temp.must_fail('due date before borrow date', $$INSERT INTO borrowing_requests (request_code, borrower_id, purpose, intended_borrow_date, requested_due_date) SELECT 'REQ-T-X', user_id,'x', current_date + 5, current_date FROM users WHERE email='Stu@Test.Local'$$);
INSERT INTO borrowing_request_items (request_id, equipment_id, quantity_requested)
SELECT r.request_id, e.equipment_id, q.n FROM borrowing_requests r
  JOIN (VALUES ('SMP-CIT-KEY', 5), ('SMP-CIT-DELL', 2)) q(code, n) ON true
  JOIN equipment e ON e.equipment_code = q.code WHERE r.request_code='REQ-T-1';
SELECT pg_temp.must_fail('same equipment twice in one request', $$INSERT INTO borrowing_request_items (request_id, equipment_id, quantity_requested) SELECT r.request_id, e.equipment_id, 1 FROM borrowing_requests r, equipment e WHERE r.request_code='REQ-T-1' AND e.equipment_code='SMP-CIT-KEY'$$);
SELECT pg_temp.must_fail('zero quantity request', $$INSERT INTO borrowing_request_items (request_id, equipment_id, quantity_requested) SELECT r.request_id, e.equipment_id, 0 FROM borrowing_requests r, equipment e WHERE r.request_code='REQ-T-1' AND e.equipment_code='SMP-CIT-MOU'$$);
SELECT pg_temp.must_equal('submitting a request leaves stock untouched', (SELECT available_quantity FROM equipment WHERE equipment_code='SMP-CIT-KEY'), 20);

-- Approval + before-borrowing documentation ----------------------------------------------
UPDATE borrowing_requests SET request_status='approved', reviewed_by=(SELECT user_id FROM users WHERE email='admin@test.local'), reviewed_at=now() WHERE request_code='REQ-T-1';

SELECT pg_temp.must_fail('before photos without condition confirmation', $$INSERT INTO photo_submissions (request_id, stage, submitted_by, condition_confirmed) SELECT r.request_id,'before',r.borrower_id,false FROM borrowing_requests r WHERE request_code='REQ-T-1'$$);
INSERT INTO photo_submissions (request_id, stage, submitted_by, condition_confirmed)
SELECT request_id, 'before', borrower_id, true FROM borrowing_requests WHERE request_code='REQ-T-1';
SELECT pg_temp.must_fail('second pending before-submission', $$INSERT INTO photo_submissions (request_id, stage, submitted_by, condition_confirmed) SELECT request_id,'before',borrower_id,true FROM borrowing_requests WHERE request_code='REQ-T-1'$$);
SELECT pg_temp.must_fail('after-submission without transaction', $$INSERT INTO photo_submissions (request_id, stage, submitted_by) SELECT request_id,'after',borrower_id FROM borrowing_requests WHERE request_code='REQ-T-1'$$);
INSERT INTO equipment_photos (submission_id, request_item_id, file_path, mime_type, file_size_bytes, uploaded_by)
SELECT s.submission_id, ri.request_item_id, 'documentation/test-1.jpg', 'image/jpeg', 1000, s.submitted_by
  FROM photo_submissions s JOIN borrowing_request_items ri ON ri.request_id = s.request_id LIMIT 1;
SELECT pg_temp.must_fail('non-image file type', $$INSERT INTO equipment_photos (submission_id, request_item_id, file_path, mime_type, file_size_bytes, uploaded_by) SELECT submission_id,(SELECT min(request_item_id) FROM borrowing_request_items),'documentation/x.exe','application/x-msdownload',10,submitted_by FROM photo_submissions LIMIT 1$$);
SELECT pg_temp.must_fail('verified submission without verifier', $$UPDATE photo_submissions SET status='verified'$$);
UPDATE photo_submissions SET status='verified', verified_by=(SELECT user_id FROM users WHERE email='admin@test.local'), verified_at=now();

-- Release (mirrors the API's transaction: lock, check, decrement, mark units) ----------------
INSERT INTO borrowing_transactions (transaction_code, request_id, released_by, release_date, due_date)
SELECT 'TXN-T-1', request_id, (SELECT user_id FROM users WHERE email='admin@test.local'), now() - interval '5 days', now() - interval '1 day'
  FROM borrowing_requests WHERE request_code='REQ-T-1';
SELECT pg_temp.must_fail('duplicate release for one request', $$INSERT INTO borrowing_transactions (transaction_code, request_id, released_by, due_date) SELECT 'TXN-T-2', request_id,(SELECT user_id FROM users WHERE email='admin@test.local'), now()+interval '1 day' FROM borrowing_requests WHERE request_code='REQ-T-1'$$);
SELECT pg_temp.must_fail('due date before release date', $$INSERT INTO borrowing_transactions (transaction_code, request_id, released_by, release_date, due_date) SELECT 'TXN-T-3', request_id,(SELECT user_id FROM users WHERE email='admin@test.local'), now(), now() - interval '1 day' FROM borrowing_requests WHERE request_code='REQ-T-1'$$);

-- quantity-tracked line: 5 keyboards
INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, quantity_released)
SELECT t.transaction_id, ri.request_item_id, 5 FROM borrowing_transactions t
  JOIN borrowing_request_items ri ON ri.request_id = t.request_id JOIN equipment e ON e.equipment_id = ri.equipment_id
 WHERE t.transaction_code='TXN-T-1' AND e.equipment_code='SMP-CIT-KEY';
SELECT pg_temp.must_fail('same quantity line released twice', $$INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, quantity_released) SELECT t.transaction_id, ri.request_item_id, 1 FROM borrowing_transactions t JOIN borrowing_request_items ri ON ri.request_id=t.request_id JOIN equipment e ON e.equipment_id=ri.equipment_id WHERE t.transaction_code='TXN-T-1' AND e.equipment_code='SMP-CIT-KEY'$$);
UPDATE equipment SET available_quantity = available_quantity - 5 WHERE equipment_code='SMP-CIT-KEY';
SELECT pg_temp.must_equal('keyboards available after release', (SELECT available_quantity FROM equipment WHERE equipment_code='SMP-CIT-KEY'), 15);
SELECT pg_temp.must_fail('release more than available', $$UPDATE equipment SET available_quantity = available_quantity - 16 WHERE equipment_code='SMP-CIT-KEY'$$);

-- individually tracked: 2 laptops
INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, unit_id, quantity_released)
SELECT t.transaction_id, ri.request_item_id, u.unit_id, 1 FROM borrowing_transactions t
  JOIN borrowing_request_items ri ON ri.request_id = t.request_id JOIN equipment e ON e.equipment_id = ri.equipment_id
  JOIN equipment_units u ON u.equipment_id = e.equipment_id AND u.asset_tag IN ('SMP-CIT-DELL-01','SMP-CIT-DELL-02')
 WHERE t.transaction_code='TXN-T-1';
SELECT pg_temp.must_fail('same unit twice in a transaction', $$INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, unit_id, quantity_released) SELECT t.transaction_id, ri.request_item_id, u.unit_id, 1 FROM borrowing_transactions t JOIN borrowing_request_items ri ON ri.request_id=t.request_id JOIN equipment_units u ON u.asset_tag='SMP-CIT-DELL-01' WHERE t.transaction_code='TXN-T-1' LIMIT 1$$);
UPDATE equipment_units SET unit_status='borrowed' WHERE asset_tag IN ('SMP-CIT-DELL-01','SMP-CIT-DELL-02');
SELECT sync_equipment_quantities(equipment_id) FROM equipment WHERE equipment_code='SMP-CIT-DELL';
SELECT pg_temp.must_equal('laptops available after release', (SELECT available_quantity FROM equipment WHERE equipment_code='SMP-CIT-DELL'), 1);
SELECT pg_temp.must_equal('laptops total unchanged', (SELECT total_quantity FROM equipment WHERE equipment_code='SMP-CIT-DELL'), 3);

-- Overdue logic -------------------------------------------------------------------------------
SELECT pg_temp.must_equal('outstanding quantity', (SELECT outstanding_qty FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), 7);
SELECT pg_temp.must_equal('overdue when past due with items outstanding', (SELECT is_overdue FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), true);
SELECT pg_temp.must_equal('days overdue', (SELECT days_overdue FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), 1);

-- Returns (partial, excess, damaged) ---------------------------------------------------------------
SELECT pg_temp.must_fail('return more than released', $$UPDATE borrowing_transaction_items SET quantity_returned = 6 WHERE quantity_released = 5$$);
INSERT INTO equipment_returns (return_code, transaction_id, processed_by)
SELECT 'RET-T-1', transaction_id, (SELECT user_id FROM users WHERE email='admin@test.local') FROM borrowing_transactions WHERE transaction_code='TXN-T-1';
SELECT pg_temp.must_fail('unusable greater than returned', $$INSERT INTO equipment_return_items (return_id, transaction_item_id, quantity_returned, quantity_unusable, condition_on_return) SELECT r.return_id, ti.transaction_item_id, 2, 3, 'damaged' FROM equipment_returns r, borrowing_transaction_items ti WHERE r.return_code='RET-T-1' AND ti.quantity_released=5$$);
-- partial return of keyboards: 4 returned, 1 of them unusable
INSERT INTO equipment_return_items (return_id, transaction_item_id, quantity_returned, quantity_unusable, condition_on_return)
SELECT r.return_id, ti.transaction_item_id, 4, 1, 'poor' FROM equipment_returns r, borrowing_transaction_items ti WHERE r.return_code='RET-T-1' AND ti.quantity_released=5;
UPDATE borrowing_transaction_items SET quantity_returned = 4 WHERE quantity_released = 5;
UPDATE equipment SET available_quantity = available_quantity + (4 - 1) WHERE equipment_code='SMP-CIT-KEY';
SELECT pg_temp.must_equal('only usable keyboards restocked (damaged stay out)', (SELECT available_quantity FROM equipment WHERE equipment_code='SMP-CIT-KEY'), 18);
SELECT pg_temp.must_equal('partial return keeps item outstanding', (SELECT outstanding_qty FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), 3);
SELECT pg_temp.must_fail('duplicate return line in one event', $$INSERT INTO equipment_return_items (return_id, transaction_item_id, quantity_returned, condition_on_return) SELECT r.return_id, ti.transaction_item_id, 1, 'good' FROM equipment_returns r, borrowing_transaction_items ti WHERE r.return_code='RET-T-1' AND ti.quantity_released=5$$);

-- Fully returned transactions are never overdue
UPDATE borrowing_transaction_items SET quantity_returned = quantity_released;
UPDATE borrowing_transactions SET transaction_status='returned';
SELECT pg_temp.must_equal('fully returned is not overdue', (SELECT is_overdue FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), false);
SELECT pg_temp.must_equal('fully returned days overdue', (SELECT days_overdue FROM v_transaction_summary s JOIN borrowing_transactions t USING (transaction_id) WHERE t.transaction_code='TXN-T-1'), 0);

-- Notifications dedupe --------------------------------------------------------------------------------
INSERT INTO notifications (user_id, notification_type, title, message, dedupe_key)
SELECT user_id, 'overdue', 'Overdue', 'x', 'overdue:1:2026-01-01' FROM users WHERE email='Stu@Test.Local';
SELECT pg_temp.must_fail('duplicate reminder', $$INSERT INTO notifications (user_id, notification_type, title, message, dedupe_key) SELECT user_id,'overdue','Overdue','x','overdue:1:2026-01-01' FROM users WHERE email='Stu@Test.Local'$$);
SELECT pg_temp.must_fail('unknown notification type', $$INSERT INTO notifications (user_id, notification_type, title, message) SELECT user_id,'spam','t','m' FROM users WHERE email='Stu@Test.Local'$$);

-- Audit log is append-only -----------------------------------------------------------------------------
INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
SELECT user_id, 'account.approve', 'user', user_id, '{"note":"test"}'::jsonb FROM users WHERE email='Stu@Test.Local';
SELECT pg_temp.must_fail('audit UPDATE', $$UPDATE audit_logs SET action='tampered'$$);
SELECT pg_temp.must_fail('audit DELETE', $$DELETE FROM audit_logs$$);
SELECT pg_temp.must_fail('audit TRUNCATE', $$TRUNCATE audit_logs$$);

ROLLBACK;
\echo ALL DATABASE RULE TESTS PASSED
