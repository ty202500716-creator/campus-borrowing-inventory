// End-to-end API test of the complete lifecycle (registration -> approval -> request -> photos -> release -> return -> reports).
//
//   1. Start the API:           npm run dev           (needs a database prepared with `npm run db:setup`)
//   2. In another terminal:     npm run test:e2e
//
// Uses ADMIN_EMAIL / ADMIN_PASSWORD from server/.env and API_URL (default http://localhost:4000).
// It creates its own uniquely named users and equipment, so run it against a development database, not production.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../scripts/_db.js';

const BASE = process.env.API_URL || 'http://localhost:4000';
const here = path.dirname(fileURLToPath(import.meta.url));
const PNG = fs.readFileSync(path.join(here, '../uploads/samples/SMP-CIT-KEY.png'));
const uid = Date.now().toString(36).toUpperCase();
const PW = 'TestPass123';
const failures = [];
let checks = 0;

async function call(method, url, { token, json, form, query } = {}) {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  const res = await fetch(`${BASE}${url}${qs}`, { method, headers, body });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : type.startsWith('text/') ? await res.text() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type };
}
const is = (cond, label) => { checks += 1; if (!cond) { failures.push(label); console.log(`  FAIL  ${label}`); } else console.log(`  pass  ${label}`); };
const status = (res, expected, label) => is(res.status === expected, `${label} (HTTP ${res.status}${res.status !== expected ? `, expected ${expected}: ${JSON.stringify(res.data).slice(0, 200)}` : ''})`);
const section = (t) => console.log(`\n== ${t}`);
const photo = (name = 'photo.png') => new Blob([PNG], { type: 'image/png' });
const iso = (offsetDays) => { const d = new Date(Date.now() + offsetDays * 86400000); return d.toISOString().slice(0, 10); };

try {
// ---------------------------------------------------------------------------------------------------------------
section('Reference data');
const colleges = (await call('GET', '/api/colleges')).data.data;
is(colleges.length === 6, 'six colleges are served');
const ccs = colleges.find((c) => c.college_code === 'CCS');
const ccsPrograms = (await call('GET', `/api/colleges/${ccs.college_id}/programs`)).data.data;
is(ccsPrograms.length === 4, 'College of Computing Studies has 4 programs');
is((await call('GET', '/api/programs')).data.data.length === 31, '31 programs in total');
const cla = colleges.find((c) => c.college_code === 'CLA');

section('Registration');
const studentBody = { first_name: 'Ana', middle_initial: 'B', last_name: `Tester${uid}`, student_number: `S-${uid}`, email: `ana.${uid}@test.edu`, phone_number: '09171234567',
  gender: 'Female', college_id: ccs.college_id, program_id: ccsPrograms[0].program_id, year_level: 3, password: PW, confirm_password: PW };
status(await call('POST', '/api/auth/register/student', { json: { first_name: 'x' } }), 422, 'incomplete registration is rejected');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, gender: '' } }), 422, 'gender is required for student registration');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, gender: 'Other' } }), 422, 'gender is restricted to Male or Female for student registration');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, password: 'weak', confirm_password: 'weak' } }), 422, 'weak password is rejected');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, confirm_password: 'Different123' } }), 422, 'mismatched confirmation is rejected');
const claProgram = (await call('GET', `/api/colleges/${cla.college_id}/programs`)).data.data[0];
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, program_id: claProgram.program_id } }), 422, 'program from another college is rejected');
const studentRegistration = await call('POST', '/api/auth/register/student', { json: studentBody });
status(studentRegistration, 201, 'student registers');
is(Boolean(studentRegistration.data.token) && studentRegistration.data.user.account_status === 'pending',
  'student registration returns an authenticated pending session');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, student_number: `S2-${uid}` } }), 422, 'duplicate email is rejected');
status(await call('POST', '/api/auth/register/student', { json: { ...studentBody, email: `other.${uid}@test.edu` } }), 422, 'duplicate student number is rejected');
const staffBody = { first_name: 'Ben', last_name: `Staffer${uid}`, staff_number: `T-${uid}`, email: `ben.${uid}@test.edu`, phone_number: '09181234567',
  gender: 'Male', college_id: ccs.college_id, department: 'Department of Information Technology', password: PW, confirm_password: PW };
status(await call('POST', '/api/auth/register/staff', { json: { ...staffBody, gender: '' } }), 422, 'gender is required for staff registration');
status(await call('POST', '/api/auth/register/staff', { json: { ...staffBody, gender: 'Other' } }), 422, 'gender is restricted to Male or Female for staff registration');
status(await call('POST', '/api/auth/register/staff', { json: { ...staffBody, position_designation: 'Head of Campus' } }), 422, 'unknown staff designation is rejected');
status(await call('POST', '/api/auth/register/staff', { json: { ...staffBody, position_designation: 'Other' } }), 422, 'Other designation requires a specified title');
staffBody.position_designation = 'Associate Professor';
const staffRegistration = await call('POST', '/api/auth/register/staff', { json: staffBody });
status(staffRegistration, 201, 'staff registers');
is(Boolean(staffRegistration.data.token) && staffRegistration.data.user.account_status === 'pending',
  'staff registration returns an authenticated pending session');
const officeStaffBody = { ...staffBody, staff_number: `O-${uid}`, email: `office.${uid}@test.edu`,
  college_id: null, department: undefined };
status(await call('POST', '/api/auth/register/staff', { json: officeStaffBody }), 201,
  'staff can register for a non-academic office without a Department / Office value');
const rejectedBody = { ...studentBody, student_number: `R-${uid}`, email: `rej.${uid}@test.edu` };
status(await call('POST', '/api/auth/register/student', { json: rejectedBody }), 201, 'third student registers (to be rejected)');
status(await call('POST', '/api/auth/logout', { token: studentRegistration.data.token }), 200, 'pending user signs out');
const pendingLogin = await call('POST', '/api/auth/login', { json: { email: studentBody.email, password: PW } });
status(pendingLogin, 200, 'pending account can sign in');
is(pendingLogin.data.user.account_status === 'pending' && Boolean(pendingLogin.data.token),
  'pending sign-in returns the current account status');
status(await call('POST', '/api/auth/login', { json: { email: studentBody.email, password: 'WrongPass123' } }), 401, 'wrong password is rejected');

section('Pending account access');
const P = studentRegistration.data.token;
is((await call('GET', '/api/auth/me', { token: P })).data.user.account_status === 'pending',
  'the current-user response includes pending account status');
status(await call('GET', '/api/dashboard', { token: P }), 200, 'pending borrower can view the dashboard');
status(await call('GET', '/api/equipment', { token: P }), 200, 'pending borrower can browse equipment');
status(await call('GET', '/api/categories', { token: P }), 200, 'pending borrower can browse categories');
status(await call('GET', '/api/notifications', { token: P }), 200, 'pending borrower can view notifications');
const beforePendingWrites = await pool.query(
  `SELECT (SELECT count(*)::int FROM borrowing_requests WHERE borrower_id = $1) AS requests,
          (SELECT count(*)::int FROM photo_submissions WHERE submitted_by = $1) AS submissions`,
  [studentRegistration.data.user.user_id]);
const pendingCreate = await call('POST', '/api/requests', { token: P, json: {} });
const pendingCancel = await call('POST', '/api/requests/1/cancel', { token: P, json: {} });
const pendingBeforePhotos = await call('POST', '/api/requests/1/before-photos', { token: P, form: new FormData() });
const pendingAfterPhotos = await call('POST', '/api/transactions/1/after-photos', { token: P, form: new FormData() });
const pendingReturn = await call('POST', '/api/returns', { token: P, json: {} });
for (const [result, label] of [
  [pendingCreate, 'request creation'],
  [pendingCancel, 'request cancellation'],
  [pendingBeforePhotos, 'before-borrowing photo upload'],
  [pendingAfterPhotos, 'return photo upload'],
]) {
  is(result.status === 403 && result.data.error === 'Your account is waiting for approval. You can borrow equipment once an administrator approves it.',
    `pending borrower is blocked from ${label} with the approval message`);
}
status(pendingReturn, 403, 'pending borrower cannot confirm an official return');
status(await call('GET', '/api/users', { token: P }), 403, 'pending borrower cannot access admin endpoints');
const afterPendingWrites = await pool.query(
  `SELECT (SELECT count(*)::int FROM borrowing_requests WHERE borrower_id = $1) AS requests,
          (SELECT count(*)::int FROM photo_submissions WHERE submitted_by = $1) AS submissions`,
  [studentRegistration.data.user.user_id]);
is(beforePendingWrites.rows[0].requests === afterPendingWrites.rows[0].requests
  && beforePendingWrites.rows[0].submissions === afterPendingWrites.rows[0].submissions,
  'blocked pending borrowing actions create no requests or photo submissions');

section('Admin: account approval');
const adminLogin = await call('POST', '/api/auth/login', { json: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
status(adminLogin, 200, 'admin signs in');
const A = adminLogin.data.token;
const pending = (await call('GET', '/api/users', { token: A, query: { tab: 'pending', q: uid } })).data;
is(pending.total === 4, 'pending registrations include staff with and without a Department / Office value');
const idOf = async (email) => (await call('GET', '/api/users', { token: A, query: { q: email } })).data.data[0].user_id;
const [studentId, staffId, rejId] = [await idOf(studentBody.email), await idOf(staffBody.email), await idOf(rejectedBody.email)];
const officeStaffId = await idOf(officeStaffBody.email);
const detail = (await call('GET', `/api/users/${studentId}`, { token: A })).data.data;
is(detail.student_number === undefined && detail.id_number === studentBody.student_number && detail.program_name && detail.college_name
  && detail.gender === studentBody.gender, 'account details include student gender and full information');
const staffDetail = (await call('GET', `/api/users/${staffId}`, { token: A })).data.data;
is(staffDetail.position_title === 'Associate Professor' && staffDetail.department === staffBody.department && staffDetail.gender === staffBody.gender,
  'admin account details retain legacy staff department and position / designation');
const officeStaffDetail = (await call('GET', `/api/users/${officeStaffId}`, { token: A })).data.data;
is(officeStaffDetail.college_id === null && officeStaffDetail.department === '',
  'admin account details show an empty Department / Office for non-academic staff');
status(await call('POST', `/api/users/${studentId}/approve`, { token: A }), 200, 'student approved');
is((await call('GET', '/api/auth/me', { token: P })).data.user.account_status === 'active',
  'an existing session sees the current approved status from the database');
status(await call('POST', `/api/users/${studentId}/approve`, { token: A }), 409, 'approving twice is blocked');
status(await call('POST', `/api/users/${staffId}/approve`, { token: A }), 200, 'staff approved');
status(await call('POST', `/api/users/${officeStaffId}/approve`, { token: A }), 200, 'non-academic staff approved');
status(await call('POST', `/api/users/${rejId}/reject`, { token: A, json: { reason: 'Unverified student number' } }), 200, 'registration rejected with reason');
const rejLogin = await call('POST', '/api/auth/login', { json: { email: rejectedBody.email, password: PW } });
is(rejLogin.status === 403 && rejLogin.data.code === 'ACCOUNT_REJECTED' && /Unverified/.test(rejLogin.data.error), 'rejected account cannot sign in and sees the reason');
const S = (await call('POST', '/api/auth/login', { json: { email: studentBody.email, password: PW } })).data.token;
const T = (await call('POST', '/api/auth/login', { json: { email: staffBody.email, password: PW } })).data.token;
is(S && T, 'approved student and staff sign in');
is((await call('GET', '/api/auth/me', { token: S })).data.user.gender === studentBody.gender
  && (await call('GET', '/api/auth/me', { token: T })).data.user.gender === staffBody.gender,
  'student and staff gender is available through authenticated profiles');
const sNotes = (await call('GET', '/api/notifications', { token: S })).data;
is(sNotes.data.filter((n) => n.title === 'Account approved').length === 1,
  'student received exactly one "account approved" notification');

section('Permissions');
status(await call('GET', '/api/users', { token: S }), 403, 'student cannot list accounts');
status(await call('GET', '/api/reports/inventory', { token: T }), 403, 'staff cannot open reports');
status(await call('GET', '/api/audit-logs', { token: S }), 403, 'student cannot read audit logs');
status(await call('POST', '/api/equipment', { token: S, json: {} }), 403, 'student cannot create equipment');
status(await call('POST', '/api/categories', { token: S, json: { category_name: `Forbidden ${uid}` } }), 403, 'student cannot create categories');
status(await call('GET', '/api/users'), 401, 'no token is rejected');
status(await call('GET', '/api/users', { token: 'garbage' }), 401, 'invalid token is rejected');

section('Category creation');
const categoryName = `Musical Instruments ${uid}`;
const categoryCreate = await call('POST', '/api/categories', { token: A, json: { category_name: `  Musical    Instruments ${uid}  ` } });
status(categoryCreate, 201, 'admin creates a category with normalized whitespace');
const createdCategory = categoryCreate.data.data;
is(createdCategory.category_name === categoryName && createdCategory.equipment_count === 0 && createdCategory.available_quantity === 0,
  'new category response matches the category-list format');
const duplicateCategory = await call('POST', '/api/categories', { token: A, json: { category_name: `musical instruments ${uid}` } });
status(duplicateCategory, 409, 'case-insensitive duplicate category is rejected');
is(duplicateCategory.data.error === 'This category already exists.', 'duplicate category returns the required message');
const emptyCategory = await call('POST', '/api/categories', { token: A, json: { category_name: '   ' } });
const shortCategory = await call('POST', '/api/categories', { token: A, json: { category_name: 'X' } });
const longCategory = await call('POST', '/api/categories', { token: A, json: { category_name: 'X'.repeat(51) } });
is(emptyCategory.status === 400 && emptyCategory.data.error === 'Category name is required.'
  && shortCategory.status === 400 && shortCategory.data.error.includes('2 characters')
  && longCategory.status === 400 && longCategory.data.error.includes('50 characters'),
'empty, short, and overlong category names return clear HTTP 400 errors');
is((await call('GET', '/api/categories', { token: S })).data.data.some((c) => c.category_name === categoryName),
  'borrower category list includes the new category');
const categoryAudit = (await call('GET', '/api/audit-logs', { token: A, query: { q: categoryName, limit: 100 } })).data.data
  .find((entry) => entry.action === 'category.create' && entry.details?.name === categoryName);
is(categoryAudit?.user_name, 'category creation is recorded in the admin audit log');

section('Equipment management');
const category = (await call('GET', '/api/categories', { token: A })).data.data.find((c) => c.category_name === 'Computer and IT Equipment');
const mk = (extra, withImage = true) => { const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.append(k, v); if (withImage) f.append('image', photo(), 'x.png'); return f; };
const base = { category_id: category.category_id, brand: 'TestBrand', model: 'T-1', description: 'e2e item', condition_status: 'good' };
const disposableRes = await call('POST', '/api/equipment', { token: A, form: mk({ ...base, category_id: createdCategory.category_id,
  equipment_code: `E2E-DEL-${uid}`, equipment_name: `E2E Disposable ${uid}`, tracking_method: 'individual' }) });
status(disposableRes, 201, 'unused equipment for deletion test created');
const disposable = disposableRes.data.data;
is((await call('GET', '/api/categories', { token: S })).data.data.some((c) => c.category_id === createdCategory.category_id),
  'new category remains available to borrowers after equipment is assigned to it');
status(await call('POST', `/api/equipment/${disposable.equipment_id}/units`, { token: A, json: { asset_tag: `E2E-${uid}-DEL`, unit_condition: 'good' } }), 201, 'unused unit added to deletion test equipment');
status(await call('POST', `/api/equipment/${disposable.equipment_id}/deactivate`, { token: A }), 200, 'existing equipment deactivation still works');
status(await call('POST', `/api/equipment/${disposable.equipment_id}/activate`, { token: A }), 200, 'existing equipment activation still works');
status(await call('DELETE', `/api/equipment/${disposable.equipment_id}`, { token: S }), 403, 'borrower cannot delete equipment');
status(await call('DELETE', `/api/equipment/${disposable.equipment_id}`, { token: T }), 403, 'staff cannot delete equipment');
status(await call('DELETE', `/api/equipment/${disposable.equipment_id}`), 401, 'anonymous user cannot delete equipment');
const deletedEquipment = await call('DELETE', `/api/equipment/${disposable.equipment_id}`, { token: A });
status(deletedEquipment, 200, 'admin deletes equipment with no borrowing history');
is(deletedEquipment.data.message === 'Equipment deleted.' && (await call('GET', `/api/equipment/${disposable.equipment_id}`, { token: A })).status === 404,
  'deleted equipment and its unused units are removed');
status(await call('GET', `/uploads/${disposable.image_path}`), 404, 'unused equipment image is removed after deletion');
const deletionAudit = (await call('GET', '/api/audit-logs', { token: A, query: { q: disposable.equipment_code, limit: 100 } })).data.data
  .find((entry) => entry.action === 'equipment.delete' && entry.details?.code === disposable.equipment_code);
is(deletionAudit?.details?.name === disposable.equipment_name && deletionAudit.user_name, 'deletion audit records equipment identity and admin');
const keyRes = await call('POST', '/api/equipment', { token: A, form: mk({ ...base, equipment_code: `E2E-KEY-${uid}`, equipment_name: `E2E Keyboard ${uid}`, tracking_method: 'quantity', total_quantity: 10 }) });
status(keyRes, 201, 'quantity-tracked equipment created with an image');
const KEY = keyRes.data.data;
is(KEY.image_path?.startsWith('equipment/') && KEY.available_quantity === 10, 'image path saved, stock 10/10');
const lapRes = await call('POST', '/api/equipment', { token: A, form: mk({ ...base, equipment_code: `E2E-LAP-${uid}`, equipment_name: `E2E Laptop ${uid}`, tracking_method: 'individual' }, false) });
status(lapRes, 201, 'individually tracked equipment created');
const LAP = lapRes.data.data;
status(await call('POST', '/api/equipment', { token: A, form: mk({ ...base, equipment_code: `E2E-KEY-${uid}`, equipment_name: 'Dup', tracking_method: 'quantity', total_quantity: 1 }, false) }), 409, 'duplicate equipment code is rejected');
const bad = new FormData(); for (const [k, v] of Object.entries({ ...base, equipment_code: `E2E-BAD-${uid}`, equipment_name: 'Bad', tracking_method: 'quantity', total_quantity: 1 })) bad.append(k, v);
bad.append('image', new Blob(['this is not an image at all, just text'], { type: 'image/png' }), 'fake.png');
status(await call('POST', '/api/equipment', { token: A, form: bad }), 422, 'a fake image (wrong file signature) is rejected');
for (let i = 1; i <= 3; i += 1) status(await call('POST', `/api/equipment/${LAP.equipment_id}/units`, { token: A, json: { asset_tag: `E2E-${uid}-L${i}`, serial_number: `SN${uid}${i}`, unit_condition: 'good' } }), 201, `laptop unit ${i} added`);
status(await call('POST', `/api/equipment/${LAP.equipment_id}/units`, { token: A, json: { asset_tag: `E2E-${uid}-L1`, unit_condition: 'good' } }), 409, 'duplicate asset tag is rejected');
let lap = (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data;
is(lap.total_quantity === 3 && lap.available_quantity === 3 && lap.units.length === 3, 'laptop stock follows its units (3/3)');
const edit = mk({ ...base, equipment_name: `E2E Keyboard ${uid} (edited)`, brand: 'EditedBrand' });
const editRes = await call('PUT', `/api/equipment/${KEY.equipment_id}`, { token: A, form: edit });
status(editRes, 200, 'equipment edited and photo replaced');
is(editRes.data.data.brand === 'EditedBrand' && editRes.data.data.image_path !== KEY.image_path, 'new brand saved and image path changed');
status(await call('POST', `/api/equipment/${KEY.equipment_id}/adjust`, { token: A, json: { total_quantity: 5, available_quantity: 9, reason: 'test' } }), 422, 'available above total is rejected');
status(await call('POST', `/api/equipment/${KEY.equipment_id}/adjust`, { token: A, json: { total_quantity: 12, available_quantity: 12, reason: 'Added stock' } }), 200, 'quantity adjusted to 12');

section('Search, filters, sorting, pagination');
const find = async (token, query) => (await call('GET', '/api/equipment', { token, query })).data;
is((await find(S, { q: uid })).total === 2, 'borrower search by name finds both items');
is((await find(S, { q: `E2E-${uid}-L2` })).data[0]?.equipment_id === LAP.equipment_id, 'search by asset tag finds the laptop');
is((await find(S, { q: uid, category_id: category.category_id, availability: 'available', tracking: 'individual' })).total === 1, 'combined search + category + availability + tracking filters');
is((await find(S, { q: 'zzzz-no-such-item' })).total === 0, 'empty result for an unknown search');
const paged = await find(S, { limit: 1, page: 2, sort: 'name' });
is(paged.data.length === 1 && paged.page === 2 && paged.total >= 2, 'pagination works without demo inventory');
status(await call('GET', '/api/equipment', { token: S, query: { q: "'; DROP TABLE users; --" } }), 200, 'SQL-injection style search is handled safely');
is((await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: S })).data.data.units === undefined, 'borrowers never receive unit asset tags/serials');
const brands = (await call('GET', '/api/equipment/brands', { token: S })).data.data;
is(brands.includes('EditedBrand'), 'brand list is database-driven');

section('Borrowing request (does not reduce stock)');
const today = iso(0); const later = iso(3);
const reqBody = { purpose: 'Capstone thesis defense', intended_borrow_date: today, requested_due_date: later, borrower_remarks: 'Handle with care',
  items: [{ equipment_id: KEY.equipment_id, quantity: 3 }, { equipment_id: LAP.equipment_id, quantity: 2 }] };
status(await call('POST', '/api/requests', { token: S, json: { ...reqBody, items: [] } }), 422, 'request without items is rejected');
status(await call('POST', '/api/requests', { token: S, json: { ...reqBody, items: [{ equipment_id: KEY.equipment_id, quantity: 99 }] } }), 422, 'quantity above total is rejected');
status(await call('POST', '/api/requests', { token: S, json: { ...reqBody, intended_borrow_date: iso(-2) } }), 422, 'past borrowing date is rejected');
status(await call('POST', '/api/requests', { token: S, json: { ...reqBody, requested_due_date: iso(-1) } }), 422, 'return date before borrowing date is rejected');
status(await call('POST', '/api/requests', { token: A, json: reqBody }), 403, 'admin cannot submit borrowing requests');
const created = await call('POST', '/api/requests', { token: S, json: reqBody });
status(created, 201, 'multi-item request submitted');
const R = created.data.data;
const pendingHistoryDelete = await call('DELETE', `/api/equipment/${KEY.equipment_id}`, { token: A });
status(pendingHistoryDelete, 409, 'equipment referenced by a pending request cannot be deleted');
is(pendingHistoryDelete.data.error === "This equipment can't be deleted because it has borrowing history. Deactivate it instead."
  && (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: A })).status === 200,
'blocked deletion preserves equipment and returns the deactivation guidance');
const pendingRequest = await call('POST', '/api/requests', { token: S, json: reqBody });
status(pendingRequest, 201, 'borrower can request while another request is pending');
status(await call('POST', `/api/requests/${pendingRequest.data.data.request_id}/cancel`, { token: S }), 200, 'borrower cancels the pending test request');
const afterCancellation = await call('POST', '/api/requests', { token: S, json: reqBody });
status(afterCancellation, 201, 'cancelled requests do not block a new request');
status(await call('POST', `/api/requests/${afterCancellation.data.data.request_id}/cancel`, { token: S }), 200, 'borrower cancels the post-cancellation test request');
const stockAfterRequest = (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: S })).data.data;
is(stockAfterRequest.available_quantity === 12, 'submitting a request left stock untouched');
is((await call('GET', '/api/requests', { token: T })).data.total === 0, 'staff cannot see the student\'s requests');
status(await call('GET', `/api/requests/${R.request_id}`, { token: T }), 404, 'staff cannot open the student\'s request');
status(await call('POST', `/api/requests/${R.request_id}/approve`, { token: S }), 403, 'student cannot approve');
status(await call('POST', `/api/requests/${R.request_id}/release`, { token: A, json: { due_date: later, items: [] } }), 422, 'release without items is rejected');
status(await call('POST', `/api/requests/${R.request_id}/release`, { token: A, json: { due_date: later, items: [{ request_item_id: 1, quantity: 1 }] } }), 409, 'cannot release a request that is not approved');
const adminReqs = (await call('GET', '/api/requests', { token: A, query: { status: 'pending', q: uid } })).data;
is(adminReqs.total >= 1 && adminReqs.data[0].borrower_name.includes('Ana') && adminReqs.data[0].display_status === 'pending',
  'admin sees pending request stage with borrower details');
let rq = (await call('GET', `/api/requests/${R.request_id}`, { token: A })).data.data;
const borrowerProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(borrowerProgress.status === 'pending'
  && borrowerProgress.stages[0].state === 'done'
  && borrowerProgress.stages[1].state === 'current'
  && !('activity' in borrowerProgress),
'borrower progress shows submitted/pending stages without admin activity');
const adminProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: A })).data.data;
is(adminProgress.activity?.[0]?.action === 'Submitted the request'
  && adminProgress.status === borrowerProgress.status,
'admin progress includes activity and uses the same display status');
status(await call('GET', `/api/requests/${R.request_id}/progress`, { token: T }), 404,
  'borrower cannot load another borrower\'s progress');
const borrowerHistory = await call('GET', `/api/requests/${R.request_id}/borrower-history`, { token: A });
status(borrowerHistory, 200, 'admin can read borrower history');
is(borrowerHistory.data.data.record.label === 'First-time borrower'
  && borrowerHistory.data.data.record.reason === 'No past borrowings yet'
  && borrowerHistory.data.data.summary.completed === 0
  && borrowerHistory.data.data.summary.on_time === 0
  && borrowerHistory.data.data.summary.late === 0
  && borrowerHistory.data.data.summary.returns_with_issues === 0
  && borrowerHistory.data.data.summary.borrowed_now === 0
  && borrowerHistory.data.data.summary.overdue_now === 0
  && borrowerHistory.data.data.summary.last_borrowed === null
  && borrowerHistory.data.data.recent_borrowings.length === 0,
'first-time borrower history uses a neutral label and empty recent list');
status(await call('GET', `/api/requests/${R.request_id}/borrower-history`, { token: S }), 403,
  'borrower cannot access admin borrower history');
const itemKey = rq.items.find((i) => i.equipment_id === KEY.equipment_id).request_item_id;
const itemLap = rq.items.find((i) => i.equipment_id === LAP.equipment_id).request_item_id;
const keyApprovals = await Promise.all([
  call('POST', `/api/requests/${R.request_id}/approve`, { token: A, json: { request_item_id: itemKey, remarks: 'Approved for the defense' } }),
  call('POST', `/api/requests/${R.request_id}/approve`, { token: A, json: { request_item_id: itemKey, remarks: 'Approved for the defense' } }),
]);
is(keyApprovals.map((result) => result.status).sort().join() === '200,409', 'concurrent approval of one item is applied only once');
rq = (await call('GET', `/api/requests/${R.request_id}`, { token: A })).data.data;
is(rq.request_status === 'partially_approved' && rq.items.find((i) => i.request_item_id === itemKey)?.item_status === 'approved'
  && rq.items.find((i) => i.request_item_id === itemLap)?.item_status === 'pending'
  && rq.display_status === 'pending'
  && rq.items.find((i) => i.request_item_id === itemKey)?.item_reviewed_by_name, 'one approved item does not overwrite the pending item and records its reviewer');
status(await call('POST', `/api/requests/${R.request_id}/approve`, { token: A, json: { request_item_id: itemLap } }), 200, 'admin approves the remaining equipment item');
status(await call('POST', `/api/requests/${R.request_id}/approve`, { token: A, json: { request_item_id: itemLap } }), 409, 'duplicate item approval is blocked');
rq = (await call('GET', `/api/requests/${R.request_id}`, { token: A })).data.data;
is(rq.request_status === 'approved' && rq.release_stage === 'ready_to_release' && rq.display_status === 'ready_to_release',
  'approved requests are ready for release without before photos');
const releaseReadyProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(releaseReadyProgress.stages[1].state === 'done'
  && releaseReadyProgress.stages[2].state === 'current'
  && releaseReadyProgress.status === rq.display_status,
'ready-to-release progress marks review complete and release in progress');
is((await call('GET', '/api/requests', { token: S, query: { status: 'ready_to_release' } })).data.data
  .some((request) => request.request_id === R.request_id),
'ready-to-release filter returns approved unreleased requests');
const stockAfterApproval = (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: S })).data.data;
is(stockAfterApproval.available_quantity === 12, 'approval did not reduce stock either');
const approvedUnreleased = await call('POST', '/api/requests', { token: S, json: { ...reqBody, items: [{ equipment_id: KEY.equipment_id, quantity: 1 }] } });
status(approvedUnreleased, 201, 'borrower can request while another request is approved but unreleased');
const approvedUnreleasedId = approvedUnreleased.data.data.request_id;
const approvedUnreleasedItem = (await call('GET', `/api/requests/${approvedUnreleasedId}`, { token: A })).data.data.items[0].request_item_id;
status(await call('POST', `/api/requests/${approvedUnreleasedId}/approve`, { token: A, json: { request_item_id: approvedUnreleasedItem } }), 200, 'admin approves the unreleased test request');
const afterUnreleasedApproval = await call('POST', '/api/requests', { token: S, json: reqBody });
status(afterUnreleasedApproval, 201, 'approved but unreleased equipment does not block a new request');
status(await call('POST', `/api/requests/${approvedUnreleasedId}/cancel`, { token: S }), 200, 'borrower cancels the approved unreleased test request');
is((await call('GET', `/api/requests/${approvedUnreleasedId}`, { token: S })).data.data.display_status === 'cancelled',
  'cancelled requests retain the cancelled display status');
const cancelledProgress = (await call('GET', `/api/requests/${approvedUnreleasedId}/progress`, { token: A })).data.data;
is(cancelledProgress.stages[2].state === 'cancelled'
  && cancelledProgress.resolution.type === 'cancelled'
  && cancelledProgress.resolution.by.includes('Ana')
  && cancelledProgress.resolution.at,
'cancellation progress records the borrower and cancellation time');
is((await call('GET', '/api/requests', { token: S, query: { status: 'cancelled' } })).data.data
  .some((request) => request.request_id === approvedUnreleasedId),
'cancelled status filter returns cancelled requests');
status(await call('POST', `/api/requests/${afterUnreleasedApproval.data.data.request_id}/cancel`, { token: S }), 200, 'borrower cancels the follow-up test request');

section('Release, then before-borrowing photos');
const beforeForm = (opts = {}) => {
  const f = new FormData();
  if (!opts.skipLap) f.append(`photos_${itemLap}`, photo(), 'lap1.png');
  if (!opts.skipKey) {
    f.append(`photos_${itemKey}`, photo(), 'key1.png'); f.append(`photos_${itemKey}`, photo(), 'key2.png');
  }
  if (opts.confirm !== false) f.append('condition_confirmed', 'true');
  return f;
};
status(await call('POST', `/api/requests/${R.request_id}/prepare-release`, { token: S }), 403, 'student cannot prepare a release');
status(await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: A, form: beforeForm() }), 403, 'admin cannot upload photos on behalf of the borrower');
status(await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: T, form: beforeForm() }), 404, 'another borrower cannot upload to this request');
const rel = (items, extra = {}) => ({ token: A, json: { due_date: later, release_remarks: 'Released at the AV office', items, ...extra } });
status(await call('POST', `/api/requests/${R.request_id}/release`, rel([{ request_item_id: itemKey, quantity: 99 }])), 422, 'releasing more than requested is rejected');
status(await call('POST', `/api/requests/${R.request_id}/release`, rel([{ request_item_id: itemKey, quantity: 3 }, { request_item_id: itemLap, quantity: 2, unit_ids: [lap.units[0].unit_id] }])), 422, 'individual items need exactly one unit per quantity');
status(await call('POST', `/api/requests/${R.request_id}/release`, rel([{ request_item_id: itemKey, quantity: 3 }], { due_date: iso(-30) })), 422, 'due date before the release date is rejected');
const beforeReleaseUpload = await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: S, form: beforeForm({ confirm: false }) });
status(beforeReleaseUpload, 400, 'before photos are blocked until the equipment is released');
is(beforeReleaseUpload.data.error === 'You can upload before-borrowing photos after the equipment is released to you.',
  'pre-release before-photo upload returns the required message');
const release = await call('POST', `/api/requests/${R.request_id}/release`, rel([
  { request_item_id: itemKey, quantity: 3, condition: 'good' },
  { request_item_id: itemLap, quantity: 2, unit_ids: [lap.units[0].unit_id, lap.units[1].unit_id], condition: 'good' }]));
status(release, 201, 'admin records the actual release');
const TX = release.data.data;
const historyAfterRelease = (await call('GET', `/api/requests/${R.request_id}/borrower-history`, { token: A })).data.data;
is(historyAfterRelease.summary.completed === 0 && historyAfterRelease.summary.borrowed_now === 0
  && historyAfterRelease.summary.overdue_now === 0 && historyAfterRelease.summary.last_borrowed === null
  && !historyAfterRelease.recent_borrowings.some((borrowing) => borrowing.request_id === R.request_id),
'borrower history summary and recent list both exclude the currently opened request');
status(await call('POST', `/api/requests/${R.request_id}/release`, rel([{ request_item_id: itemKey, quantity: 3 }])), 409, 'duplicate release is blocked');
status(await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: S, form: beforeForm({ skipLap: true }) }), 201,
  'borrower uploads before photos for a released item');
status(await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: S, form: beforeForm({ skipLap: true }) }), 409,
  'duplicate before-photo submission is blocked');
rq = (await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data;
is(rq.request_status === 'released' && rq.release_stage === null
  && rq.display_status === 'borrowed'
  && rq.before_reviews.find((item) => item.request_item_id === itemKey)?.status === 'pending'
  && rq.before_reviews.find((item) => item.request_item_id === itemLap)?.status === null,
'post-release before photos are stored without a verification stage');
is((await call('GET', '/api/requests', { token: A, query: { status: 'approved', stage: 'ready_to_release', q: uid } })).data.data
  .every((item) => item.request_id !== R.request_id), 'release-ready filter no longer includes released requests');
is((await call('GET', '/api/notifications', { token: A, query: { type: 'photos_submitted' } })).data.total >= 1, 'admin is notified when before photos are uploaded');
const beforeSub = rq.submissions.filter((s) => s.stage === 'before');
is(beforeSub[0].photos.length === 2 && beforeSub[0].submitted_by_name.includes('Ana'), 'before photos remain grouped under borrower submission history');
const photoUrl = beforeSub[0].photos[0].url;
const asAdmin = await call('GET', photoUrl, { token: A });
is(asAdmin.status === 200 && asAdmin.type.includes('image/png') && Buffer.isBuffer(asAdmin.data) && asAdmin.data.subarray(1, 4).toString() === 'PNG', 'admin can view the borrower\'s photo');
status(await call('GET', photoUrl, { token: S }), 200, 'owner can view their own photo');
status(await call('GET', photoUrl, { token: T }), 404, 'another borrower cannot view the photo');
status(await call('GET', photoUrl), 401, 'anonymous cannot view the photo');
status(await call('POST', `/api/requests/${R.request_id}/verify-before`, { token: S, json: { action: 'verify', request_item_id: itemKey } }), 403,
  'borrower cannot access the retained before-photo verification endpoint');
status(await call('POST', `/api/requests/${R.request_id}/verify-before`, { token: A, json: { action: 'verify', request_item_id: itemKey } }), 409,
  'released before photos do not enter a verification step');
const blockedAfterRelease = await call('POST', '/api/requests', { token: S, json: reqBody });
status(blockedAfterRelease, 400, 'released equipment blocks a new request');
status(await call('DELETE', `/api/equipment/${KEY.equipment_id}`, { token: A }), 409, 'currently borrowed equipment cannot be deleted');
status(await call('DELETE', `/api/equipment/${LAP.equipment_id}`, { token: A }), 409, 'individually tracked equipment with borrowing history cannot be deleted');
const releaseBlockItems = blockedAfterRelease.data.details?.unreturned_items || [];
is(blockedAfterRelease.data.error === 'You still have borrowed equipment that has not been returned. Please return all borrowed items before making a new request.'
  && releaseBlockItems.length === 2
  && releaseBlockItems.some((item) => item.equipment_code === KEY.equipment_code && item.quantity === 3)
  && releaseBlockItems.some((item) => item.equipment_code === LAP.equipment_code && item.quantity === 2),
'release block includes exact error and every outstanding item');
const keyNow = (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: A })).data.data;
lap = (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data;
is(keyNow.available_quantity === 9 && keyNow.borrowed_quantity === 3, 'keyboards: 12 -> 9 available, 3 borrowed');
is(lap.available_quantity === 1 && lap.units.filter((u) => u.unit_status === 'borrowed').length === 2, 'laptops: 2 units marked borrowed, 1 available');
is((await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data.request_status === 'released', 'request status is now "released"');
is((await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data.display_status === 'borrowed',
  'released request displays as borrowed while equipment is outstanding');
const releasedProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(releasedProgress.stages[2].state === 'done'
  && releasedProgress.stages[3].state === 'current'
  && releasedProgress.message.borrower === 'Next: upload before-borrowing photos of the items you received.',
'released request without before photos shows the upload step');

section('Active borrowing, after-borrowing photos, verified returns');
const mine = (await call('GET', '/api/transactions', { token: S, query: { view: 'active' } })).data;
is(mine.total === 1 && mine.data[0].outstanding_qty === 5 && mine.data[0].display_status === 'borrowed', 'borrower sees the active borrowing (5 outstanding)');
status(await call('GET', `/api/transactions/${TX.transaction_id}`, { token: T }), 404, 'another borrower cannot open the transaction');
const txDetail = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: S })).data.data;
is(txDetail.before?.photos.length === 2 && txDetail.lines.length === 3, 'transaction detail has uploaded before photos and per-unit lines');
const afterForm = (items) => { const f = new FormData(); for (const id of items) f.append(`photos_${id}`, photo(), 'after.png'); f.append('borrower_remarks', 'Returned in the same condition'); return f; };
status(await call('POST', `/api/returns`, { token: A, json: { transaction_id: TX.transaction_id, submission_id: 1, items: [{ transaction_item_id: txDetail.lines[0].transaction_item_id, quantity_returned: 1, condition_on_return: 'good' }] } }), 409, 'a return cannot be confirmed before the borrower submits photos');
status(await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: T, form: afterForm([itemKey]) }), 404, 'another borrower cannot upload return photos');
status(await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: S, form: new FormData() }), 422, 'return photos need at least one item');
const returnBeforeBefore = await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: S, form: afterForm([itemLap]) });
status(returnBeforeBefore, 400, 'return photos are blocked until before photos exist for that item');
is(returnBeforeBefore.data.error === 'Please upload your before-borrowing photos first.', 'return photo gate returns the required message');
status(await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: S, form: afterForm([itemKey]) }), 201, 'borrower uploads after-borrowing photos (keyboards)');
status(await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: S, form: afterForm([itemKey]) }), 409, 'second pending return submission is blocked');
const comparisonAfterKeyUpload = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: S })).data.data;
is(comparisonAfterKeyUpload.display_status === 'awaiting_admin_check'
  && (await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data.display_status === 'awaiting_admin_check',
  'request and borrowing details both display awaiting admin check after return photos are submitted');
const awaitingProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: A })).data.data;
is(awaitingProgress.status === comparisonAfterKeyUpload.display_status
  && awaitingProgress.stages[4].state === 'done'
  && awaitingProgress.stages[5].state === 'current',
'return-photo submission is complete while admin verification is in progress');
is((await call('GET', '/api/requests', { token: A, query: { status: 'awaiting_admin_check', q: uid } })).data.data
  .some((request) => request.request_id === R.request_id)
  && (await call('GET', '/api/requests', { token: S, query: { status: 'awaiting_admin_check' } })).data.data
    .some((request) => request.request_id === R.request_id),
'admin and borrower request filters find the awaiting-admin-check stage');
is((await call('GET', '/api/transactions', { token: A, query: { status: 'awaiting_admin_check', q: uid } })).data.data
  .some((transaction) => transaction.transaction_id === TX.transaction_id)
  && (await call('GET', '/api/transactions', { token: S, query: { status: 'awaiting_admin_check' } })).data.data
    .some((transaction) => transaction.transaction_id === TX.transaction_id),
'admin and borrower borrowing filters find the awaiting-admin-check stage');
const stageDashboard = (await call('GET', '/api/dashboard', { token: A })).data;
const dashboardCount = (status) => stageDashboard.requestsByStatus.find((row) => row.status === status)?.count || 0;
is(stageDashboard.stats.returns_awaiting_verification === dashboardCount('awaiting_admin_check')
  && stageDashboard.stats.pending_requests === dashboardCount('pending'),
'dashboard counts match the derived status totals');
is((await call('GET', '/api/dashboard', { token: S })).data.recentRequests
  .some((request) => request.request_id === R.request_id && request.display_status === 'awaiting_admin_check'),
'borrower dashboard uses the same derived request status');
const beforePhotoItemIds = new Set(comparisonAfterKeyUpload.before.photos.map((p) => p.request_item_id));
const afterPhotoItemIds = new Set(comparisonAfterKeyUpload.after.flatMap((submission) => submission.photos.map((p) => p.request_item_id)));
  is(beforePhotoItemIds.has(itemKey) && !beforePhotoItemIds.has(itemLap) && afterPhotoItemIds.has(itemKey) && !afterPhotoItemIds.has(itemLap),
  'before and after photo details retain the same request-item IDs per equipment line');
is((await call('GET', '/api/notifications', { token: A, query: { type: 'return_submitted' } })).data.total >= 1, 'admin was notified about the return photos');
const pendingDocs = (await call('GET', '/api/transactions', { token: A, query: { pending_docs: '1', q: uid } })).data;
is(pendingDocs.total === 1, 'admin lists transactions with return photos waiting');
let afterSub = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: A })).data.data.after.find((s) => s.status === 'pending');
const keyLine = txDetail.lines.find((l) => l.equipment_id === KEY.equipment_id);
const lapLines = txDetail.lines.filter((l) => l.equipment_id === LAP.equipment_id);
status(await call('POST', '/api/returns', { token: S, json: {} }), 403, 'student cannot confirm returns');
status(await call('POST', '/api/returns', { token: A, json: { transaction_id: TX.transaction_id, submission_id: afterSub.submission_id, items: [{ transaction_item_id: keyLine.transaction_item_id, quantity_returned: 4, condition_on_return: 'good' }] } }), 422, 'returning more than outstanding is rejected');
status(await call('POST', '/api/returns', { token: A, json: { transaction_id: TX.transaction_id, submission_id: afterSub.submission_id, items: [{ transaction_item_id: lapLines[0].transaction_item_id, quantity_returned: 1, condition_on_return: 'good' }] } }), 422, 'cannot return equipment that has no after photo');
const ret1 = await call('POST', '/api/returns', { token: A, json: { transaction_id: TX.transaction_id, submission_id: afterSub.submission_id, return_remarks: 'One keyboard has a missing key',
  items: [{ transaction_item_id: keyLine.transaction_item_id, quantity_returned: 3, quantity_unusable: 1, condition_on_return: 'poor', remarks: 'Missing key' }] } });
status(ret1, 201, 'partial return confirmed (keyboards, 1 unusable)');
const keyAfter = (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: A })).data.data;
is(keyAfter.available_quantity === 11 && keyAfter.borrowed_quantity === 0 && keyAfter.unavailable_quantity === 1, 'only usable keyboards are restocked (11 available, 1 unavailable)');
let tx = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: A })).data.data;
is(tx.transaction_status === 'partially_returned' && tx.outstanding_qty === 2 && tx.after[0].status === 'verified' && tx.after[0].return_id === ret1.data.data.return_id, 'transaction is partially returned; photos verified and linked to the return');
const partialProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(partialProgress.stages[4].state === 'done'
  && partialProgress.stages[5].state === 'current'
  && partialProgress.stages[5].note === '2 item(s) still outstanding',
'partial return leaves completion in progress and explains remaining equipment');
is(tx.display_status === 'partially_returned'
  && (await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data.display_status === 'partially_returned',
'partially returned status is consistent between request and transaction details');
is((await call('GET', '/api/requests', { token: A, query: { status: 'partially_returned', q: uid } })).data.data
  .some((request) => request.request_id === R.request_id)
  && (await call('GET', '/api/transactions', { token: S, query: { status: 'partially_returned' } })).data.data
    .some((transaction) => transaction.transaction_id === TX.transaction_id),
'partially returned status filters find the matching request and transaction');
const blockedAfterPartialReturn = await call('POST', '/api/requests', { token: S, json: reqBody });
status(blockedAfterPartialReturn, 400, 'partial return still blocks a new request');
is(blockedAfterPartialReturn.data.details?.unreturned_items?.length === 1
  && blockedAfterPartialReturn.data.details.unreturned_items[0].equipment_code === LAP.equipment_code
  && blockedAfterPartialReturn.data.details.unreturned_items[0].quantity === 2,
'partial-return block lists only the remaining laptop quantity');
status(await call('POST', '/api/returns', { token: A, json: { transaction_id: TX.transaction_id, submission_id: afterSub.submission_id, items: [{ transaction_item_id: lapLines[0].transaction_item_id, quantity_returned: 1, condition_on_return: 'good' }] } }), 409, 'the same photo submission cannot confirm a second return');
status(await call('POST', `/api/requests/${R.request_id}/before-photos`, { token: S, form: beforeForm({ skipKey: true }) }), 201,
  'borrower uploads before photos for the remaining released item');
const beforePhotosProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(beforePhotosProgress.stages[3].state === 'done'
  && beforePhotosProgress.stages[4].state === 'current'
  && beforePhotosProgress.message.borrower === 'Upload return photos when you bring the item back.',
'uploaded before photos advance progress to return submission');
status(await call('POST', `/api/transactions/${TX.transaction_id}/after-photos`, { token: S, form: afterForm([itemLap]) }), 201, 'borrower submits laptop return photos');
const comparisonAfterLaptopUpload = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: S })).data.data;
const allAfterPhotoItemIds = new Set(comparisonAfterLaptopUpload.after.flatMap((submission) => submission.photos.map((p) => p.request_item_id)));
is(allAfterPhotoItemIds.has(itemKey) && allAfterPhotoItemIds.has(itemLap), 'separate equipment lines retain separate after-photo groups');
afterSub = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: A })).data.data.after.find((s) => s.status === 'pending');
const ret2 = await call('POST', '/api/returns', { token: A, json: { transaction_id: TX.transaction_id, submission_id: afterSub.submission_id,
  items: [{ transaction_item_id: lapLines[0].transaction_item_id, quantity_returned: 1, condition_on_return: 'good' }, { transaction_item_id: lapLines[1].transaction_item_id, quantity_returned: 1, condition_on_return: 'damaged', remarks: 'Cracked screen' }] } });
status(ret2, 201, 'final return confirmed (one laptop damaged)');
lap = (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data;
const damagedUnit = lap.units.find((u) => u.unit_condition === 'damaged');
is(lap.available_quantity === 2 && damagedUnit?.unit_status === 'unavailable', 'damaged laptop is NOT returned to available stock');
tx = (await call('GET', `/api/transactions/${TX.transaction_id}`, { token: A })).data.data;
is(tx.transaction_status === 'returned' && tx.display_status === 'returned' && tx.outstanding_qty === 0 && tx.is_overdue === false && tx.returns.length === 2
  && (await call('GET', `/api/requests/${R.request_id}`, { token: S })).data.data.display_status === 'returned',
'verified return is displayed as completed consistently, with two return events recorded');
const completedProgress = (await call('GET', `/api/requests/${R.request_id}/progress`, { token: S })).data.data;
is(completedProgress.stages.every((step) => step.state === 'done')
  && completedProgress.status === 'returned',
'completed progress marks all six stages done');
status(await call('POST', `/api/transactions/${TX.transaction_id}/overdue-reminder`, { token: A }), 400,
  'a returned borrowing cannot receive an overdue reminder');
is((await call('GET', '/api/requests', { token: A, query: { status: 'returned', q: uid } })).data.data
  .some((request) => request.request_id === R.request_id)
  && (await call('GET', '/api/transactions', { token: S, query: { status: 'returned' } })).data.data
    .some((transaction) => transaction.transaction_id === TX.transaction_id),
'returned status filters find completed requests and borrowings');
const history = (await call('GET', '/api/transactions', { token: S, query: { view: 'history' } })).data;
is(history.total === 1 && (await call('GET', '/api/transactions', { token: S, query: { view: 'active' } })).data.total === 0, 'borrower history shows it; active list is empty');
const afterAllReturned = await call('POST', '/api/requests', { token: S, json: reqBody });
status(afterAllReturned, 201, 'borrower can request again after every released item is returned');
const historyAfterReturns = (await call('GET', `/api/requests/${afterAllReturned.data.data.request_id}/borrower-history`, { token: A })).data.data;
is(historyAfterReturns.summary.completed === 1 && historyAfterReturns.summary.on_time === 1
  && historyAfterReturns.summary.returns_with_issues > 0
  && historyAfterReturns.record.label === 'Needs attention'
  && historyAfterReturns.recent_borrowings.some((borrowing) => borrowing.request_id === R.request_id
    && borrowing.latest_return_date),
'history counts completed returns and reports recorded damaged or unusable items');
status(await call('POST', `/api/requests/${afterAllReturned.data.data.request_id}/cancel`, { token: S }), 200, 'borrower cancels the post-return test request');
const lateRequest = (await call('POST', '/api/requests', { token: S, json: {
  purpose: 'Late return history test', intended_borrow_date: today, requested_due_date: later,
  items: [{ equipment_id: KEY.equipment_id, quantity: 1 }],
} })).data.data;
const lateRequestDetail = (await call('GET', `/api/requests/${lateRequest.request_id}`, { token: A })).data.data;
const lateRequestItem = lateRequestDetail.items[0].request_item_id;
status(await call('POST', `/api/requests/${lateRequest.request_id}/approve`, { token: A, json: { request_item_id: lateRequestItem } }), 200,
  'admin approves the late-return history test');
const lateReleaseDate = new Date(Date.now() - 6 * 86400000).toISOString();
const lateDueDate = iso(-4);
const lateRelease = await call('POST', `/api/requests/${lateRequest.request_id}/release`, { token: A, json: {
  release_date: lateReleaseDate, due_date: lateDueDate, items: [{ request_item_id: lateRequestItem, quantity: 1 }],
} });
status(lateRelease, 201, 'admin releases equipment for the late-return history test');
const lateTransactionId = lateRelease.data.data.transaction_id;
status(await call('POST', `/api/transactions/${lateTransactionId}/overdue-reminder`, { token: S }), 403,
  'borrower cannot send an overdue reminder');
const reminderResponse = await call('POST', `/api/transactions/${lateTransactionId}/overdue-reminder`, { token: A });
status(reminderResponse, 200, 'admin sends an overdue reminder');
const reminderDetail = (await call('GET', `/api/transactions/${lateTransactionId}`, { token: S })).data.data;
is(reminderDetail.last_reminder_sent_at
  && (await call('GET', '/api/notifications', { token: S, query: { type: 'overdue', limit: 100 } })).data.data
    .some((note) => note.title === 'Overdue reminder from the admin'
      && note.related_transaction_id === lateTransactionId
      && note.link_path === `/borrowings?tab=active&transaction=${lateTransactionId}`
      && note.message.includes(KEY.equipment_name) && note.message.includes('×1') && !note.is_read),
'borrower receives an unread, linked reminder with equipment and quantity');
const reminderProgress = (await call('GET', `/api/requests/${lateRequest.request_id}/progress`, { token: A })).data.data;
is(reminderProgress.activity.some((event) => event.action === 'Sent overdue reminder' && event.who),
  'admin Activity records the reminder and sender');
const duplicateReminder = await call('POST', `/api/transactions/${lateTransactionId}/overdue-reminder`, { token: A });
status(duplicateReminder, 429, 'second reminder within 24 hours is blocked');
is(duplicateReminder.data.details?.next_allowed_at
  && new Date(duplicateReminder.data.details.next_allowed_at) > new Date(),
'rate-limit response includes the next allowed time');
const lateBeforePhotos = new FormData();
lateBeforePhotos.append(`photos_${lateRequestItem}`, photo(), 'late-before.png');
lateBeforePhotos.append('condition_confirmed', 'true');
status(await call('POST', `/api/requests/${lateRequest.request_id}/before-photos`, { token: S, form: lateBeforePhotos }), 201,
  'borrower uploads before photos for the late-return history test');
status(await call('POST', `/api/transactions/${lateRelease.data.data.transaction_id}/after-photos`, { token: S, form: afterForm([lateRequestItem]) }), 201,
  'borrower submits return photos for the late-return history test');
const lateTransaction = (await call('GET', `/api/transactions/${lateRelease.data.data.transaction_id}`, { token: A })).data.data;
const lateReturn = await call('POST', '/api/returns', { token: A, json: {
  transaction_id: lateRelease.data.data.transaction_id,
  submission_id: lateTransaction.after.find((submission) => submission.status === 'pending').submission_id,
  return_date: new Date(Date.now() - 2 * 86400000).toISOString(),
  items: [{ transaction_item_id: lateTransaction.lines[0].transaction_item_id, quantity_returned: 1, condition_on_return: 'good' }],
} });
status(lateReturn, 201, 'admin confirms the late return');
const historyWithLateReturn = (await call('GET', `/api/requests/${afterAllReturned.data.data.request_id}/borrower-history`, { token: A })).data.data;
is(historyWithLateReturn.summary.late === 1 && historyWithLateReturn.record.label === 'Needs attention'
  && historyWithLateReturn.recent_borrowings.some((borrowing) => borrowing.request_id === lateRequest.request_id
    && borrowing.display_status === 'returned_late'),
'history identifies late completed returns and labels them in recent borrowings');
status(await call('PUT', `/api/equipment/units/${damagedUnit.unit_id}`, { token: A, json: { unit_condition: 'good', unit_status: 'available', serial_number: damagedUnit.serial_number } }), 200, 'admin repairs the damaged unit and makes it available again');
lap = (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data;
is(lap.available_quantity === 3, 'laptop availability is 3 again after repair');

section('Overdue monitoring');
const MOUSE = (await call('POST', '/api/equipment', { token: A, form: mk({ ...base, equipment_code: `E2E-MOU-${uid}`, equipment_name: `E2E Mouse ${uid}`, tracking_method: 'quantity', total_quantity: 5 }, false) })).data.data;
section('Independent equipment-item decisions');
const mixedReq = (await call('POST', '/api/requests', { token: S, json: {
  purpose: 'Independent item decision test', intended_borrow_date: today, requested_due_date: later,
  items: [{ equipment_id: KEY.equipment_id, quantity: 1 }, { equipment_id: LAP.equipment_id, quantity: 1 }, { equipment_id: MOUSE.equipment_id, quantity: 1 }],
} })).data.data;
let mixedDetail = (await call('GET', `/api/requests/${mixedReq.request_id}`, { token: A })).data.data;
const mixedKey = mixedDetail.items.find((item) => item.equipment_id === KEY.equipment_id).request_item_id;
const mixedLap = mixedDetail.items.find((item) => item.equipment_id === LAP.equipment_id).request_item_id;
const mixedMouse = mixedDetail.items.find((item) => item.equipment_id === MOUSE.equipment_id).request_item_id;
status(await call('POST', `/api/requests/${mixedReq.request_id}/reject`, { token: A, json: { request_item_id: mixedLap } }), 422, 'rejecting an equipment item requires a reason');
status(await call('POST', `/api/requests/${mixedReq.request_id}/reject`, { token: A, json: { request_item_id: mixedLap, remarks: 'Laptop is reserved for maintenance.' } }), 200, 'admin rejects only the laptop line');
status(await call('POST', `/api/requests/${mixedReq.request_id}/reject`, { token: A, json: { request_item_id: mixedMouse, remarks: 'Mouse stock is assigned to another event.' } }), 200, 'admin rejects a second line while another remains undecided');
mixedDetail = (await call('GET', `/api/requests/${mixedReq.request_id}`, { token: A })).data.data;
is(mixedDetail.request_status === 'partially_rejected' && mixedDetail.display_status === 'pending'
  && mixedDetail.items.find((item) => item.request_item_id === mixedKey)?.item_status === 'pending'
  && mixedDetail.items.find((item) => item.request_item_id === mixedLap)?.item_status === 'rejected'
  && mixedDetail.items.find((item) => item.request_item_id === mixedLap)?.item_admin_remarks === 'Laptop is reserved for maintenance.',
'partial rejection leaves the undecided line pending and preserves its own reason');
const mixedProgress = (await call('GET', `/api/requests/${mixedReq.request_id}/progress`, { token: A })).data.data;
is(mixedProgress.stages[1].state === 'current' && mixedProgress.stages[1].note === '2 items rejected',
'partial item rejection is noted below the in-progress review stage');
is((await call('GET', '/api/requests', { token: A, query: { status: 'partially_rejected', q: uid } })).data.data
  .some((request) => request.request_id === mixedReq.request_id), 'partially rejected requests remain filterable');
status(await call('POST', `/api/requests/${mixedReq.request_id}/approve`, { token: A, json: { request_item_id: mixedKey } }), 200, 'admin approves the remaining eligible line');
mixedDetail = (await call('GET', `/api/requests/${mixedReq.request_id}`, { token: S })).data.data;
is(mixedDetail.request_status === 'partially_approved'
  && mixedDetail.items.find((item) => item.request_item_id === mixedKey)?.item_status === 'approved'
  && mixedDetail.items.find((item) => item.request_item_id === mixedMouse)?.item_status === 'rejected',
'final mixed decision retains each equipment line status');
is((await call('GET', '/api/requests', { token: A, query: { status: 'partially_approved', q: uid } })).data.data
  .some((request) => request.request_id === mixedReq.request_id), 'partially approved requests remain filterable');
is((await call('GET', '/api/notifications', { token: S, query: { type: 'rejection', limit: 100 } })).data.data
  .some((note) => note.message.includes('Laptop is reserved for maintenance.') && note.message.includes(LAP.equipment_name)),
'rejection notification identifies the line and reason');
is(mixedDetail.release_stage === 'ready_to_release' && mixedDetail.display_status === 'ready_to_release',
  'mixed approved/rejected request is ready for release without before photos');
section('Concurrency: two releases competing for limited stock');
// MOUSE has 5 units. Two requests from the returned student each get 3 approved before either release.
async function readyToRelease(token, equipmentId, quantity) {
  const r = (await call('POST', '/api/requests', { token, json: { purpose: 'Concurrency test request', intended_borrow_date: today, requested_due_date: later, items: [{ equipment_id: equipmentId, quantity }] } })).data.data;
  await call('POST', `/api/requests/${r.request_id}/approve`, { token: A });
  const d = (await call('GET', `/api/requests/${r.request_id}`, { token: A })).data.data;
  return { id: r.request_id, item: d.items[0].request_item_id };
}
const c1 = await readyToRelease(S, MOUSE.equipment_id, 3);
const c2 = await readyToRelease(S, MOUSE.equipment_id, 3);
const attempt = (c) => call('POST', `/api/requests/${c.id}/release`, { token: A, json: { due_date: later, items: [{ request_item_id: c.item, quantity: 3 }] } });
const [x, y] = await Promise.all([attempt(c1), attempt(c2)]);
is([x.status, y.status].sort().join() === '201,422', `exactly one of two simultaneous releases succeeds (got ${x.status} and ${y.status})`);
const mouseNow = (await call('GET', `/api/equipment/${MOUSE.equipment_id}`, { token: A })).data.data;
is(mouseNow.available_quantity === 2 && mouseNow.borrowed_quantity === 3, 'one competing release leaves 2 available and 3 borrowed');
const sameTwice = await Promise.all([attempt({ id: c1.id, item: c1.item }), attempt({ id: c1.id, item: c1.item })]);
is(sameTwice.every((r) => r.status !== 201), 'a release that already happened cannot be repeated, even simultaneously');
const keyBeforeMixedRelease = (await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: A })).data.data.available_quantity;
const lapBeforeMixedRelease = (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data.available_quantity;
const mouseBeforeMixedRelease = (await call('GET', `/api/equipment/${MOUSE.equipment_id}`, { token: A })).data.data.available_quantity;
const mixedRelease = await call('POST', `/api/requests/${mixedReq.request_id}/release`, { token: A, json: {
  due_date: later, items: [{ request_item_id: mixedKey, quantity: 1 }],
} });
status(mixedRelease, 201, 'mixed request releases its approved item');
const rejectedLinePhoto = new FormData();
rejectedLinePhoto.append(`photos_${mixedLap}`, photo(), 'rejected-line.png');
rejectedLinePhoto.append('condition_confirmed', 'true');
status(await call('POST', `/api/requests/${mixedReq.request_id}/before-photos`, { token: S, form: rejectedLinePhoto }), 422,
  'borrower cannot upload before photos for a rejected, unreleased item');
const mixedBeforeForm = new FormData();
mixedBeforeForm.append(`photos_${mixedKey}`, photo(), 'approved-line.png');
mixedBeforeForm.append('condition_confirmed', 'true');
status(await call('POST', `/api/requests/${mixedReq.request_id}/before-photos`, { token: S, form: mixedBeforeForm }), 201,
  'borrower can upload before photos for the released approved line only');
const mixedTransaction = (await call('GET', `/api/transactions/${mixedRelease.data.data.transaction_id}`, { token: A })).data.data;
is(mixedTransaction.lines.length === 1 && String(mixedTransaction.lines[0].request_item_id) === String(mixedKey)
  && mixedTransaction.lines[0].quantity_released === 1,
'release record contains only the approved item and its released quantity');
is((await call('GET', `/api/equipment/${KEY.equipment_id}`, { token: A })).data.data.available_quantity === keyBeforeMixedRelease - 1
  && (await call('GET', `/api/equipment/${LAP.equipment_id}`, { token: A })).data.data.available_quantity === lapBeforeMixedRelease
  && (await call('GET', `/api/equipment/${MOUSE.equipment_id}`, { token: A })).data.data.available_quantity === mouseBeforeMixedRelease,
'release deducts only approved-item inventory');
mixedDetail = (await call('GET', `/api/requests/${mixedReq.request_id}`, { token: S })).data.data;
is(mixedDetail.items.find((item) => item.request_item_id === mixedKey)?.item_status === 'approved'
  && mixedDetail.items.find((item) => item.request_item_id === mixedKey)?.released_quantity === 1
  && mixedDetail.items.find((item) => item.request_item_id === mixedLap)?.item_status === 'rejected'
  && mixedDetail.items.find((item) => item.request_item_id === mixedLap)?.item_admin_remarks === 'Laptop is reserved for maintenance.',
'release preserves the rejected status and reason while exposing actual released quantity');
const releaseNote = (await call('GET', '/api/notifications', { token: S, query: { type: 'release', limit: 100 } })).data.data
  .find((note) => note.message.includes(mixedReq.request_code));
is(releaseNote?.message.includes(KEY.equipment_name) && !releaseNote.message.includes(LAP.equipment_name)
  && !releaseNote.message.includes(MOUSE.equipment_name),
'release notification mentions only the released item');
const mixedReleaseAudit = (await call('GET', '/api/audit-logs', { token: A, query: { q: mixedReq.request_code, limit: 100 } })).data.data
  .find((entry) => entry.action === 'transaction.release' && String(entry.entity_id) === String(mixedTransaction.transaction_id));
is(mixedReleaseAudit?.details.items.length === 1 && mixedReleaseAudit.details.items[0].equipment.startsWith(KEY.equipment_name),
'release audit entry lists only the released item');
const rejectedReq = (await call('POST', '/api/requests', { token: T, json: {
  purpose: 'Fully rejected request test', intended_borrow_date: today, requested_due_date: later,
  items: [{ equipment_id: MOUSE.equipment_id, quantity: 1 }],
} })).data.data;
const rejectedItem = (await call('GET', `/api/requests/${rejectedReq.request_id}`, { token: A })).data.data.items[0].request_item_id;
status(await call('POST', `/api/requests/${rejectedReq.request_id}/reject`, { token: A, json: { request_item_id: rejectedItem, remarks: 'Not available for this activity.' } }), 200, 'admin rejects a single-line request');
is((await call('GET', `/api/requests/${rejectedReq.request_id}`, { token: T })).data.data.request_status === 'rejected',
  'request with no approved lines becomes fully rejected');
is((await call('GET', `/api/requests/${rejectedReq.request_id}`, { token: T })).data.data.display_status === 'rejected',
  'fully rejected request displays as rejected');
const rejectedProgress = (await call('GET', `/api/requests/${rejectedReq.request_id}/progress`, { token: T })).data.data;
is(rejectedProgress.stages[1].state === 'rejected'
  && rejectedProgress.stages.slice(2).every((step) => step.state === 'not_reached')
  && rejectedProgress.message.borrower.includes('Not available for this activity.'),
'fully rejected progress stops at Reviewed and includes the reason');
is((await call('GET', '/api/requests', { token: A, query: { status: 'rejected', q: uid } })).data.data
  .some((request) => request.request_id === rejectedReq.request_id),
'rejected status filter returns fully rejected requests');
const afterRejected = await call('POST', '/api/requests', { token: T, json: reqBody });
status(afterRejected, 201, 'a rejected item that was never released does not block a new request');
status(await call('POST', `/api/requests/${afterRejected.data.data.request_id}/cancel`, { token: T }), 200, 'borrower cancels the request after the rejected-item check');
const rejectedRelease = await call('POST', `/api/requests/${rejectedReq.request_id}/release`, { token: A, json: {
  due_date: later, items: [{ request_item_id: rejectedItem, quantity: 1 }],
} });
status(rejectedRelease, 400, 'all-rejected request release is blocked with HTTP 400');
is(rejectedRelease.data.error === 'This request cannot be released because all items were rejected.',
  'all-rejected request returns the required message');
const r2 = (await call('POST', '/api/requests', { token: T, json: { purpose: 'Seminar for staff', intended_borrow_date: today, requested_due_date: later, items: [{ equipment_id: MOUSE.equipment_id, quantity: 2 }] } })).data.data;
await call('POST', `/api/requests/${r2.request_id}/approve`, { token: A });
const r2d = (await call('GET', `/api/requests/${r2.request_id}`, { token: A })).data.data;
const odRel = await call('POST', `/api/requests/${r2.request_id}/release`, { token: A, json: { release_date: new Date(Date.now() - 4 * 86400000).toISOString(), due_date: iso(-2), items: [{ request_item_id: r2d.items[0].request_item_id, quantity: 2 }] } });
status(odRel, 201, 'release recorded with a past due date');
const staffBeforePhotos = new FormData(); staffBeforePhotos.append(`photos_${r2d.items[0].request_item_id}`, photo(), 'staff-before.png'); staffBeforePhotos.append('condition_confirmed', 'true');
status(await call('POST', `/api/requests/${r2.request_id}/before-photos`, { token: T, form: staffBeforePhotos }), 201,
  'staff can upload before photos after release');
const overdue = (await call('GET', '/api/transactions', { token: A, query: { overdue: '1', q: uid } })).data;
is(overdue.total === 1 && overdue.data[0].days_overdue >= 2 && overdue.data[0].outstanding_qty === 2 && overdue.data[0].borrower_phone, 'overdue list shows days overdue, outstanding quantity and contact info');
is((await call('GET', '/api/transactions', { token: A, query: { overdue: '1', due_from: iso(10) } })).data.total === 0, 'overdue date-range filter excludes it');
is((await call('GET', '/api/transactions', { token: T })).data.data[0].display_status === 'overdue'
  && (await call('GET', `/api/requests/${r2.request_id}`, { token: T })).data.data.display_status === 'overdue'
  && (await call('GET', '/api/requests', { token: T, query: { status: 'overdue' } })).data.data.some((request) => request.request_id === r2.request_id),
'borrower request and borrowing views and status filter show overdue');
const overdueBorrowAttempt = await call('POST', '/api/requests', { token: T, json: { purpose: 'Overdue borrow attempt', intended_borrow_date: today, requested_due_date: later, items: [{ equipment_id: MOUSE.equipment_id, quantity: 1 }] } });
status(overdueBorrowAttempt, 400, 'overdue equipment blocks a new request');
is(overdueBorrowAttempt.data.details?.unreturned_items?.some((item) => item.equipment_code === MOUSE.equipment_code
  && item.quantity === 2 && item.is_overdue), 'overdue block marks the outstanding item as overdue');
is(!(await call('GET', '/api/transactions', { token: A, query: { overdue: '1' } })).data.data.some((t) => t.transaction_id === TX.transaction_id), 'the fully returned transaction is not listed as overdue');

section('Notifications');
const unread = (await call('GET', '/api/notifications/unread-count', { token: S })).data.count;
is(unread > 3, `student has unread notifications (${unread})`);
const firstNote = (await call('GET', '/api/notifications', { token: S })).data.data[0];
status(await call('POST', `/api/notifications/${firstNote.notification_id}/read`, { token: T }), 404, 'another user cannot mark it read');
status(await call('POST', `/api/notifications/${firstNote.notification_id}/read`, { token: S }), 200, 'owner marks it read');
is((await call('GET', '/api/notifications/unread-count', { token: S })).data.count === unread - 1, 'unread count decreased by one');
status(await call('POST', '/api/notifications/read-all', { token: S }), 200, 'mark all as read');
is((await call('GET', '/api/notifications/unread-count', { token: S })).data.count === 0, 'unread count is zero');
const types = new Set((await call('GET', '/api/notifications', { token: S, query: { limit: 100 } })).data.data.map((n) => n.notification_type));
for (const t of ['account', 'request', 'approval', 'release', 'return', 'return_verified']) is(types.has(t), `student received a "${t}" notification`);

section('Dashboards');
const dash = (await call('GET', '/api/dashboard', { token: A })).data;
const activeCategoryCount = (await call('GET', '/api/categories', { token: A })).data.data.length;
is(dash.stats.overdue_transactions >= 1 && dash.stats.total_users >= 2 && dash.monthly.length === 6 && dash.byCategory.length === activeCategoryCount,
  'admin dashboard statistics include all active database categories');
const sd = (await call('GET', '/api/dashboard', { token: S })).data;
is(sd.role === 'borrower' && typeof sd.stats.active_borrowings === 'number' && sd.recentRequests.length >= 1 && sd.recentRequests.every((r) => r.request_code), 'student dashboard shows personal records only (no admin statistics)');
is(sd.stats.total_users === undefined && sd.recentActivity === undefined, 'student dashboard exposes no admin data');
const td = (await call('GET', '/api/dashboard', { token: T })).data;
is(td.stats.overdue_items === 1 && td.overdue.length === 1, 'staff dashboard shows the overdue item');

section('Reports and CSV export');
const list = (await call('GET', '/api/reports', { token: A })).data.data;
is(list.length === 10, 'ten report types are available');
for (const r of list) {
  const res = await call('GET', `/api/reports/${r.id}`, { token: A, query: { limit: 5 } });
  is(res.status === 200 && Array.isArray(res.data.columns) && Array.isArray(res.data.data), `report "${r.id}" runs (${res.data.total} rows)`);
}
const filtered = (await call('GET', '/api/reports/requests', { token: A, query: { status: 'released', borrower: `Tester${uid}` } })).data;
is(filtered.total >= 1 && filtered.data.every((r) => r.status === 'released' && r.borrower.includes(`Tester${uid}`)), 'report filters (status + borrower) narrow the results');
const csv = await call('GET', '/api/reports/inventory', { token: A, query: { format: 'csv', category_id: category.category_id } });
is(csv.status === 200 && csv.type.includes('text/csv') && csv.data.includes('Equipment') && csv.data.includes(`E2E Mouse ${uid}`), 'CSV export contains the live records');
is((await call('GET', '/api/reports/overdue', { token: A })).data.total >= 1, 'overdue report lists the overdue transaction');

section('Audit logs');
const audit = (await call('GET', '/api/audit-logs', { token: A, query: { limit: 100 } })).data;
const actions = new Set(audit.data.map((a) => a.action));
for (const a of ['account.approve', 'account.reject', 'equipment.create', 'equipment.update_with_image', 'inventory.adjust', 'request_item.approve', 'request_item.reject', 'transaction.release', 'transaction.return']) is(actions.has(a), `audit log has "${a}"`);
is(audit.data.every((a) => a.user_name), 'every audit entry records the responsible admin');

section('Account management and profile');
is((await call('GET', '/api/users', { token: A, query: { tab: 'students', q: studentBody.student_number } })).data.total === 1, 'search by student number');
is((await call('GET', '/api/users', { token: A, query: { tab: 'staff', department: 'Department of Information Technology', q: uid } })).data.total === 1, 'staff tab + department filter');
const sum = (await call('GET', '/api/users/summary', { token: A })).data;
is(sum.all >= 3 && sum.students >= 2 && sum.staff >= 1, 'tab counts come from the database');
is((await call('GET', '/api/users', { token: A, query: { limit: 1, page: 2, sort: 'name' } })).data.totalPages >= 2, 'account pagination');
status(await call('PUT', '/api/auth/me', { token: S, json: { first_name: 'Ana', last_name: `Tester${uid}`, phone_number: '09999999999', year_level: 4 } }), 200, 'student updates profile');
status(await call('PUT', '/api/auth/password', { token: S, json: { current_password: 'wrong', new_password: 'NewPass123', confirm_password: 'NewPass123' } }), 422, 'wrong current password is rejected');
status(await call('PUT', '/api/auth/password', { token: S, json: { current_password: PW, new_password: 'NewPass123', confirm_password: 'NewPass123' } }), 200, 'password changed');
status(await call('POST', '/api/auth/login', { json: { email: studentBody.email, password: 'NewPass123' } }), 200, 'sign in with the new password');
status(await call('POST', `/api/users/${studentId}/status`, { token: A, json: { status: 'suspended', reason: 'test' } }), 200, 'admin suspends the account');
status(await call('GET', '/api/dashboard', { token: S }), 403, 'a suspended user\'s existing token stops working immediately');
const suspendedLogin = await call('POST', '/api/auth/login', { json: { email: studentBody.email, password: 'NewPass123' } });
is(suspendedLogin.status === 403 && suspendedLogin.data.code === 'ACCOUNT_SUSPENDED'
  && suspendedLogin.data.error === 'Your account has been suspended. Please contact the Admin.',
  'suspended accounts remain blocked at login with the existing message');
status(await call('POST', `/api/users/${studentId}/status`, { token: A, json: { status: 'active' } }), 200, 'admin reactivates the account');

console.log(`\n${checks - failures.length}/${checks} checks passed.`);
if (failures.length) { console.log('\nFailures:'); failures.forEach((f) => console.log(`  - ${f}`)); process.exitCode = 1; }
} finally {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE users SET is_archived = true, account_status = 'suspended'
        WHERE role_id <> 3 AND lower(email) LIKE $1`,
      [`%${uid.toLowerCase()}@test.edu`],
    );
    await client.query(
      `UPDATE equipment SET is_archived = true, is_active = false, updated_at = now()
        WHERE equipment_code LIKE $1`,
      [`E2E-%-${uid}`],
    );
    await client.query(
      `UPDATE equipment_categories SET is_active = false
        WHERE category_name = $1`,
      [`Musical Instruments ${uid}`],
    );
    await client.query('COMMIT');
    console.log('Archived this E2E run’s test accounts, equipment, and category; history is retained.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}
