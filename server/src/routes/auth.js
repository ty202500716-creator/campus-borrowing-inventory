import { Router } from 'express';
import bcrypt from 'bcrypt';
import { query, withTransaction } from '../config/db.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { asyncHandler, forbidden, HttpError, unauthorized } from '../utils/httpError.js';
import { Validator } from '../utils/validate.js';
import { notifyAdmins } from '../utils/notify.js';
import { USER_COLUMNS, USER_JOINS } from '../utils/sql.js';

const router = Router();
const BCRYPT_ROUNDS = 12;
const STAFF_DESIGNATIONS = ['Instructor', 'Assistant Professor', 'Associate Professor', 'Professor', 'Dean', 'OIC-Dean', 'Associate Dean', 'Other'];
// Compared against when the e-mail is unknown so response time does not reveal which e-mails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export async function loadProfile(db, userId) {
  const { rows } = await db.query(`SELECT ${USER_COLUMNS} FROM users u ${USER_JOINS} WHERE u.user_id = $1`, [userId]);
  return rows[0] || null;
}

// --- simple in-memory login throttle: 10 failed attempts / 15 minutes per IP+e-mail ------------------------
const attempts = new Map();
function throttle(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (rec && now - rec.first > 15 * 60 * 1000) attempts.delete(key);
  return (attempts.get(key)?.count || 0) >= 10;
}
function recordFailure(key) {
  const rec = attempts.get(key) || { count: 0, first: Date.now() };
  rec.count += 1;
  attempts.set(key, rec);
}

async function validateCollegeProgram(db, v, collegeId, programId) {
  const { rows } = await db.query(
    `SELECT c.college_id, p.program_id FROM colleges c LEFT JOIN programs p
       ON p.college_id = c.college_id AND p.program_id = $2 AND p.is_active
      WHERE c.college_id = $1 AND c.is_active`, [collegeId, programId ?? null]);
  if (!rows[0]) v.fail('college_id', 'Select a valid college.');
  else if (programId !== undefined && !rows[0].program_id) v.fail('program_id', 'The selected program does not belong to the selected college.');
}

function commonFields(v, b, { allowNullCollege = false } = {}) {
  const email = v.email(b);
  if (email && !email.endsWith('@school.edu.ph')) {
    v.fail('email', 'Use your school email address ending in @school.edu.ph.');
  }
  return {
    first_name: v.string(b, 'first_name', { label: 'First name', max: 80 }),
    middle_initial: v.string(b, 'middle_initial', { label: 'Middle initial', required: false, max: 5 }),
    last_name: v.string(b, 'last_name', { label: 'Last name', max: 80 }),
    gender: v.oneOf(b, 'gender', ['Male', 'Female'], { label: 'Gender' }),
    email,
    phone_number: v.phone(b),
    college_id: allowNullCollege && b.college_id === null ? null : v.int(b, 'college_id', { label: 'College' }),
    password: v.password(b),
  };
}

function checkConfirm(v, b) {
  if (!b.confirm_password) v.fail('confirm_password', 'Please confirm your password.');
  else if (b.password !== b.confirm_password) v.fail('confirm_password', 'Passwords do not match.');
}

async function assertAvailable(db, v, table, column, value, field, label) {
  const { rows } = await db.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [value]); // table/column are constants
  if (rows[0]) v.fail(field, `This ${label} is already registered.`);
}

async function register(req, res, kind) {
  const b = req.body || {};
  const v = new Validator();
  const f = commonFields(v, b, { allowNullCollege: kind === 'staff' && b.college_id === null });
  let program_id; let year_level; let id_number; let department; let position_title = null;
  if (kind === 'student') {
    id_number = v.string(b, 'student_number', { label: 'Student number', max: 40 });
    program_id = v.int(b, 'program_id', { label: 'Program' });
    year_level = v.int(b, 'year_level', { label: 'Year level', min: 1, max: 8 });
  } else {
    id_number = v.string(b, 'staff_number', { label: 'Staff number', max: 40 });
    department = v.string(b, 'department', { label: 'Department / Office', required: false, min: 2, max: 100 }) || '';
    const designation = v.oneOf(b, 'position_designation', STAFF_DESIGNATIONS, { label: 'Position / Designation', required: false });
    if (designation === 'Other') {
      position_title = v.string(b, 'other_position_title', { label: 'Position / Designation', max: 120 });
    } else {
      position_title = designation;
    }
  }
  checkConfirm(v, b);
  v.assert();

  let userId;
  await withTransaction(async (db) => {
    if (f.college_id !== null) await validateCollegeProgram(db, v, f.college_id, kind === 'student' ? program_id : undefined);
    await assertAvailable(db, v, 'users', 'lower(email)', f.email, 'email', 'email address');
    await assertAvailable(db, v, kind === 'student' ? 'student_profiles' : 'staff_profiles',
      kind === 'student' ? 'student_number' : 'staff_number', id_number,
      kind === 'student' ? 'student_number' : 'staff_number', kind === 'student' ? 'student number' : 'staff number');
    v.assert();

    const hash = await bcrypt.hash(f.password, BCRYPT_ROUNDS);
    const { rows } = await db.query(
      `INSERT INTO users (role_id, first_name, middle_initial, last_name, gender, email, phone_number, password_hash, account_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending') RETURNING user_id`,
      [kind === 'student' ? 1 : 2, f.first_name, f.middle_initial, f.last_name, f.gender, f.email, f.phone_number, hash]);
    userId = rows[0].user_id;
    if (kind === 'student') {
      await db.query(`INSERT INTO student_profiles (user_id, student_number, college_id, program_id, year_level) VALUES ($1,$2,$3,$4,$5)`,
        [userId, id_number, f.college_id, program_id, year_level]);
    } else {
      await db.query(`INSERT INTO staff_profiles (user_id, staff_number, college_id, department, position_title) VALUES ($1,$2,$3,$4,$5)`,
        [userId, id_number, f.college_id, department, position_title]);
    }
    await notifyAdmins(db, {
      type: 'registration', title: `New ${kind} registration`,
      message: `${f.first_name} ${f.last_name} (${id_number}) is waiting for account approval.`,
      link: '/admin/accounts?tab=pending',
    });
    await db.query(`UPDATE users SET last_login_at = now() WHERE user_id = $1`, [userId]);
  });

  res.status(201).json({
    message: 'Registration submitted. Your account is awaiting Admin approval.',
    token: signToken(userId),
    user: await loadProfile({ query }, userId),
  });
}

router.post('/register/student', asyncHandler((req, res) => register(req, res, 'student')));
router.post('/register/staff', asyncHandler((req, res) => register(req, res, 'staff')));

router.post('/login', asyncHandler(async (req, res) => {
  const v = new Validator();
  const email = v.email(req.body || {});
  const password = req.body?.password ? String(req.body.password) : (v.fail('password', 'Password is required.'), null);
  v.assert();

  const key = `${req.ip}|${email}`;
  if (throttle(key)) throw new HttpError(429, 'Too many failed sign-in attempts. Please wait 15 minutes and try again.');

  const { rows } = await query(`SELECT user_id, password_hash, account_status, rejection_reason FROM users WHERE lower(email) = $1`, [email]);
  const u = rows[0];
  const ok = await bcrypt.compare(password, u?.password_hash || DUMMY_HASH);
  if (!u || !ok) { recordFailure(key); throw unauthorized('Incorrect email or password.'); }

  if (u.account_status === 'rejected') throw forbidden(`Your registration was not approved.${u.rejection_reason ? ` Reason: ${u.rejection_reason}` : ''}`, 'ACCOUNT_REJECTED');
  if (u.account_status === 'suspended') throw forbidden('Your account has been suspended. Please contact the Admin.', 'ACCOUNT_SUSPENDED');

  attempts.delete(key);
  await query(`UPDATE users SET last_login_at = now() WHERE user_id = $1`, [u.user_id]);
  res.json({ token: signToken(u.user_id), user: await loadProfile({ query }, u.user_id) });
}));

router.post('/logout', authenticate, (_req, res) => res.json({ message: 'Signed out.' })); // tokens are stateless; the client discards it

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  res.json({ user: await loadProfile({ query }, req.user.id) });
}));

router.put('/me', authenticate, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const v = new Validator();
  const first_name = v.string(b, 'first_name', { label: 'First name', max: 80 });
  const middle_initial = v.string(b, 'middle_initial', { label: 'Middle initial', required: false, max: 5 });
  const last_name = v.string(b, 'last_name', { label: 'Last name', max: 80 });
  const phone_number = v.phone(b);
  const year_level = req.user.role === 'student' ? v.int(b, 'year_level', { label: 'Year level', min: 1, max: 8 }) : null;
  const department = req.user.role === 'staff' ? v.string(b, 'department', { label: 'Department', max: 120 }) : null;
  v.assert();

  await withTransaction(async (db) => {
    await db.query(`UPDATE users SET first_name=$1, middle_initial=$2, last_name=$3, phone_number=$4 WHERE user_id=$5`,
      [first_name, middle_initial, last_name, phone_number, req.user.id]);
    if (req.user.role === 'student') await db.query(`UPDATE student_profiles SET year_level=$1 WHERE user_id=$2`, [year_level, req.user.id]);
    if (req.user.role === 'staff') await db.query(`UPDATE staff_profiles SET department=$1 WHERE user_id=$2`, [department, req.user.id]);
  });
  res.json({ message: 'Profile updated.', user: await loadProfile({ query }, req.user.id) });
}));

router.put('/password', authenticate, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const v = new Validator();
  if (!b.current_password) v.fail('current_password', 'Current password is required.');
  const next = v.password(b, 'new_password', 'New password');
  if (!b.confirm_password) v.fail('confirm_password', 'Please confirm the new password.');
  else if (b.new_password !== b.confirm_password) v.fail('confirm_password', 'Passwords do not match.');
  v.assert();

  const { rows } = await query(`SELECT password_hash FROM users WHERE user_id = $1`, [req.user.id]);
  if (!(await bcrypt.compare(String(b.current_password), rows[0].password_hash))) {
    throw new HttpError(422, 'Please correct the highlighted fields.', { current_password: 'Current password is incorrect.' });
  }
  if (await bcrypt.compare(next, rows[0].password_hash)) {
    throw new HttpError(422, 'Please correct the highlighted fields.', { new_password: 'The new password must be different from the current one.' });
  }
  await query(`UPDATE users SET password_hash = $1 WHERE user_id = $2`, [await bcrypt.hash(next, BCRYPT_ROUNDS), req.user.id]);
  res.json({ message: 'Password changed successfully.' });
}));

export default router;
