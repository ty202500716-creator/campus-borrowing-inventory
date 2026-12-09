import { Router } from 'express';
import { query } from '../config/db.js';
import { adminOnly, authenticate } from '../middleware/auth.js';
import { asyncHandler } from '../utils/httpError.js';
import { Where, isoDate, likeTerm, pageResult, parsePaging } from '../utils/query.js';
import { fullName, localDate } from '../utils/sql.js';

const router = Router();
router.use(authenticate, adminOnly);

// Read-only: there is intentionally no create/update/delete endpoint, and the table rejects UPDATE/DELETE/TRUNCATE.
router.get('/actions', asyncHandler(async (_req, res) => {
  const { rows } = await query(`SELECT DISTINCT action FROM audit_logs ORDER BY action`);
  res.json({ data: rows.map((r) => r.action) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const paging = parsePaging(q, { defaultLimit: 20 });
  const w = new Where().add('(u.user_id IS NULL OR u.is_archived = false)');
  if (q.action) w.add('a.action = ?', String(q.action));
  if (q.entity_type) w.add('a.entity_type = ?', String(q.entity_type));
  if (isoDate(q.from)) w.add(`${localDate('a.created_at')} >= ?`, q.from);
  if (isoDate(q.to)) w.add(`${localDate('a.created_at')} <= ?`, q.to);
  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(a.action ILIKE ? OR a.entity_type ILIKE ? OR a.details::text ILIKE ? OR (u.first_name || ' ' || u.last_name) ILIKE ?)`, t, t, t, t);
  }
  const from = `FROM audit_logs a LEFT JOIN users u ON u.user_id = a.user_id ${w.toSql()}`;
  const count = await query(`SELECT count(*)::int AS n ${from}`, w.params);
  const { rows } = await query(
    `SELECT a.audit_id, a.action, a.entity_type, a.entity_id, a.details, a.ip_address, a.created_at, ${fullName('u')} AS user_name
       ${from} ORDER BY a.created_at DESC, a.audit_id DESC LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

export default router;
