import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { adminOnly, authenticate } from '../middleware/auth.js';
import { asyncHandler, conflict, notFound } from '../utils/httpError.js';
import { Validator } from '../utils/validate.js';
import { Where, likeTerm, orderBy, pageResult, parsePaging } from '../utils/query.js';
import { TODAY_SQL, USER_COLUMNS, USER_JOINS, fullName, localDate } from '../utils/sql.js';
import { audit } from '../utils/audit.js';
import { notify } from '../utils/notify.js';

const router = Router();
router.use(authenticate, adminOnly);

const SORTS = {
  name: 'lower(u.last_name), lower(u.first_name)',
  name_desc: 'lower(u.last_name) DESC, lower(u.first_name) DESC',
  email: 'lower(u.email)',
  newest: 'u.created_at DESC',
  oldest: 'u.created_at ASC',
  status: 'u.account_status, u.created_at DESC',
};

// Tab counts shown on Account Management
router.get('/summary', asyncHandler(async (_req, res) => {
  const { rows } = await query(`
    SELECT count(*) FILTER (WHERE NOT is_archived)::int AS all,
           count(*) FILTER (WHERE role_id = 1 AND NOT is_archived)::int AS students,
           count(*) FILTER (WHERE role_id = 2 AND NOT is_archived)::int AS staff,
           count(*) FILTER (WHERE account_status = 'pending' AND NOT is_archived)::int AS pending,
           count(*) FILTER (WHERE is_archived)::int AS archived
      FROM users WHERE role_id <> 3`);
  res.json(rows[0]);
}));

router.get('/departments', asyncHandler(async (_req, res) => {
  const { rows } = await query(`SELECT DISTINCT department FROM staff_profiles WHERE NULLIF(btrim(department), '') IS NOT NULL ORDER BY department`);
  res.json({ data: rows.map((r) => r.department) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const paging = parsePaging(q);
  const w = new Where().add('u.role_id <> 3');
  if (q.include_archived !== 'true') w.add('u.is_archived = false');

  if (q.tab === 'students') w.add('u.role_id = 1');
  else if (q.tab === 'staff') w.add('u.role_id = 2');
  else if (q.tab === 'pending') w.add(`u.account_status = 'pending'`);
  if (q.role === 'student') w.add('u.role_id = 1'); else if (q.role === 'staff') w.add('u.role_id = 2');
  if (['pending', 'active', 'rejected', 'suspended'].includes(q.status)) w.add('u.account_status = ?', q.status);
  if (Number(q.college_id)) w.add('col.college_id = ?', Number(q.college_id));
  if (Number(q.program_id)) w.add('pr.program_id = ?', Number(q.program_id));
  if (q.department) w.add('tp.department = ?', String(q.department));
  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(u.first_name || ' ' || u.last_name ILIKE ? OR u.last_name || ' ' || u.first_name ILIKE ? OR u.email ILIKE ?
            OR sp.student_number ILIKE ? OR tp.staff_number ILIKE ?)`, t, t, t, t, t);
  }

  const from = `FROM users u ${USER_JOINS} ${w.toSql()}`;
  const count = await query(`SELECT count(*)::int AS n ${from}`, w.params);
  const sort = orderBy(q.sort, SORTS, 'newest');
  const { rows } = await query(
    `SELECT ${USER_COLUMNS}, tp.position_title ${from} ORDER BY ${sort}, u.user_id LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT ${USER_COLUMNS}, tp.position_title, ${fullName('rv')} AS reviewed_by_name,
            (SELECT count(*)::int FROM borrowing_requests r WHERE r.borrower_id = u.user_id) AS total_requests,
            (SELECT count(*)::int FROM borrowing_transactions t JOIN borrowing_requests r ON r.request_id = t.request_id
              JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
              WHERE r.borrower_id = u.user_id AND s.outstanding_qty > 0) AS active_borrowings
       FROM users u ${USER_JOINS} LEFT JOIN users rv ON rv.user_id = u.reviewed_by
      WHERE u.user_id = $1 AND u.role_id <> 3`, [Number(req.params.id) || 0]);
  if (!rows[0]) throw notFound('Account not found.');
  res.json({ data: rows[0] });
}));

async function lockUser(db, id) {
  const { rows } = await db.query(`SELECT user_id, first_name, last_name, account_status, role_id, is_archived FROM users WHERE user_id = $1 AND role_id <> 3 FOR UPDATE`, [id]);
  if (!rows[0]) throw notFound('Account not found.');
  if (rows[0].is_archived) throw conflict('Archived accounts cannot be changed.');
  return rows[0];
}

router.post('/:id/approve', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  await withTransaction(async (db) => {
    const u = await lockUser(db, id);
    if (u.account_status !== 'pending') throw conflict(`This account is already ${u.account_status}.`);
    await db.query(`UPDATE users SET account_status='active', reviewed_by=$1, reviewed_at=now(), rejection_reason=NULL WHERE user_id=$2`, [req.user.id, id]);
    const approvalNotice = await db.query(
      `SELECT 1 FROM notifications
        WHERE user_id = $1 AND notification_type = 'account' AND title = 'Account approved'
          AND ${localDate('created_at')} = ${TODAY_SQL}
        LIMIT 1`, [id]);
    if (!approvalNotice.rows[0]) {
      await notify(db, { userId: id, type: 'account', title: 'Account approved',
        message: 'Your account has been approved. You can now browse equipment and submit borrowing requests.', link: '/catalog' });
    }
    await audit(db, req, 'account.approve', 'user', id, { name: `${u.first_name} ${u.last_name}` });
  });
  res.json({ message: 'Account approved.' });
}));

router.post('/:id/reject', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const v = new Validator();
  const reason = v.string(req.body || {}, 'reason', { label: 'Reason', required: false, max: 500 });
  v.assert();
  await withTransaction(async (db) => {
    const u = await lockUser(db, id);
    if (u.account_status !== 'pending') throw conflict(`This account is already ${u.account_status}.`);
    await db.query(`UPDATE users SET account_status='rejected', reviewed_by=$1, reviewed_at=now(), rejection_reason=$2 WHERE user_id=$3`, [req.user.id, reason, id]);
    await notify(db, { userId: id, type: 'account', title: 'Registration not approved',
      message: `Your registration was not approved.${reason ? ` Reason: ${reason}` : ''}` });
    await audit(db, req, 'account.reject', 'user', id, { name: `${u.first_name} ${u.last_name}`, reason });
  });
  res.json({ message: 'Account rejected.' });
}));

// Suspend an active account or reactivate a suspended one.
router.post('/:id/status', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const v = new Validator();
  const status = v.oneOf(req.body || {}, 'status', ['active', 'suspended'], { label: 'Status' });
  const reason = v.string(req.body || {}, 'reason', { label: 'Reason', required: false, max: 500 });
  v.assert();
  await withTransaction(async (db) => {
    const u = await lockUser(db, id);
    if (u.account_status === 'pending' || u.account_status === 'rejected') throw conflict('Use Approve/Reject for accounts awaiting review.');
    if (u.account_status === status) throw conflict(`This account is already ${status}.`);
    await db.query(`UPDATE users SET account_status=$1, reviewed_by=$2, reviewed_at=now(), rejection_reason=$3 WHERE user_id=$4`,
      [status, req.user.id, status === 'suspended' ? reason : null, id]);
    await notify(db, { userId: id, type: 'account', title: status === 'suspended' ? 'Account suspended' : 'Account reactivated',
      message: status === 'suspended' ? `Your account has been suspended.${reason ? ` Reason: ${reason}` : ''}` : 'Your account has been reactivated.' });
    await audit(db, req, `account.${status === 'suspended' ? 'suspend' : 'reactivate'}`, 'user', id, { reason });
  });
  res.json({ message: status === 'suspended' ? 'Account suspended.' : 'Account reactivated.' });
}));

export default router;
