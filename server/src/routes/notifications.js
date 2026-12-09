import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { asyncHandler, notFound } from '../utils/httpError.js';
import { Where, pageResult, parsePaging } from '../utils/query.js';

const router = Router();
router.use(authenticate);

// Every query is scoped to the signed-in user: nobody can read or modify another user's notifications.
router.get('/', asyncHandler(async (req, res) => {
  const paging = parsePaging(req.query, { defaultLimit: 15 });
  const w = new Where().add('user_id = ?', req.user.id);
  if (req.query.unread === '1') w.add('NOT is_read');
  if (req.query.type) w.add('notification_type = ?', String(req.query.type));
  const count = await query(`SELECT count(*)::int AS n FROM notifications ${w.toSql()}`, w.params);
  const { rows } = await query(
    `SELECT notification_id, notification_type, title, message, related_request_id, related_transaction_id,
            link_path, is_read, read_at, created_at
       FROM notifications ${w.toSql()} ORDER BY created_at DESC, notification_id DESC
      LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

router.get('/unread-count', asyncHandler(async (req, res) => {
  const { rows } = await query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND NOT is_read`, [req.user.id]);
  res.json({ count: rows[0].n });
}));

router.post('/read-all', asyncHandler(async (req, res) => {
  const { rowCount } = await query(`UPDATE notifications SET is_read = true, read_at = now() WHERE user_id = $1 AND NOT is_read`, [req.user.id]);
  res.json({ message: 'All notifications marked as read.', updated: rowCount });
}));

router.post('/:id/read', asyncHandler(async (req, res) => {
  const { rowCount } = await query(
    `UPDATE notifications SET is_read = true, read_at = COALESCE(read_at, now()) WHERE notification_id = $1 AND user_id = $2`,
    [Number(req.params.id) || 0, req.user.id]);
  if (!rowCount) throw notFound('Notification not found.');
  res.json({ message: 'Marked as read.' });
}));

export default router;
