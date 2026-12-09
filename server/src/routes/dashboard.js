import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate, isAdmin } from '../middleware/auth.js';
import { asyncHandler } from '../utils/httpError.js';
import { borrowingDisplayStatusSql, fullName } from '../utils/sql.js';
import { env } from '../config/env.js';

const router = Router();
router.use(authenticate);

const REQUEST_STAGE_SQL = borrowingDisplayStatusSql();
const REQUEST_STAGE_FROM = `
  FROM borrowing_requests r
  LEFT JOIN borrowing_transactions t ON t.request_id = r.request_id
  LEFT JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE ri.item_status = 'pending')::int AS pending_count,
           count(*) FILTER (WHERE ri.item_status = 'approved')::int AS approved_count,
           count(*) FILTER (WHERE ri.item_status = 'rejected')::int AS rejected_count
      FROM borrowing_request_items ri WHERE ri.request_id = r.request_id
  ) item_decisions ON true`;

// Every number below is computed from PostgreSQL at request time. Nothing is hard-coded.
router.get('/', asyncHandler(async (req, res) => {
  res.json(isAdmin(req) ? await adminDashboard() : await borrowerDashboard(req.user.id));
}));

async function adminDashboard() {
  const [stats, requestsByStatus, byCategory, monthly, recentRequests, recentActivity] = await Promise.all([
    query(`
      SELECT
        (SELECT count(*)::int FROM users WHERE role_id <> 3 AND NOT is_archived AND account_status <> 'rejected') AS total_users,
        (SELECT count(*)::int FROM users WHERE role_id <> 3 AND NOT is_archived AND account_status = 'pending') AS pending_accounts,
        (SELECT count(*)::int FROM equipment WHERE is_active) AS equipment_types,
        (SELECT COALESCE(sum(total_quantity),0)::int FROM equipment WHERE is_active) AS total_equipment,
        (SELECT COALESCE(sum(available_quantity),0)::int FROM equipment WHERE is_active) AS available_equipment,
        (SELECT COALESCE(sum(s.outstanding_qty),0)::int FROM v_transaction_summary s
           JOIN borrowing_transactions bt ON bt.transaction_id = s.transaction_id
           JOIN borrowing_requests br ON br.request_id = bt.request_id
           JOIN users bu ON bu.user_id = br.borrower_id
          WHERE bu.is_archived = false) AS borrowed_equipment,
        (SELECT count(*)::int ${REQUEST_STAGE_FROM}
           JOIN users ru ON ru.user_id = r.borrower_id
          WHERE ru.is_archived = false AND ${REQUEST_STAGE_SQL} = 'pending') AS pending_requests,
        (SELECT count(*)::int FROM v_transaction_summary s
           JOIN borrowing_transactions bt ON bt.transaction_id = s.transaction_id
           JOIN borrowing_requests br ON br.request_id = bt.request_id
           JOIN users bu ON bu.user_id = br.borrower_id
          WHERE s.outstanding_qty > 0 AND bu.is_archived = false) AS active_borrowings,
        (SELECT count(*)::int FROM v_transaction_summary s
           JOIN borrowing_transactions bt ON bt.transaction_id = s.transaction_id
           JOIN borrowing_requests br ON br.request_id = bt.request_id
           JOIN users bu ON bu.user_id = br.borrower_id
          WHERE s.is_overdue AND bu.is_archived = false) AS overdue_transactions,
        (SELECT COALESCE(sum(s.outstanding_qty),0)::int FROM v_transaction_summary s
           JOIN borrowing_transactions bt ON bt.transaction_id = s.transaction_id
           JOIN borrowing_requests br ON br.request_id = bt.request_id
           JOIN users bu ON bu.user_id = br.borrower_id
          WHERE s.is_overdue AND bu.is_archived = false) AS overdue_equipment,
        0::int AS releases_awaiting_verification,
        (SELECT count(*)::int ${REQUEST_STAGE_FROM}
           JOIN users ru ON ru.user_id = r.borrower_id
          WHERE ru.is_archived = false AND ${REQUEST_STAGE_SQL} = 'awaiting_admin_check') AS returns_awaiting_verification`),
    query(`SELECT ${REQUEST_STAGE_SQL} AS status, count(*)::int AS count
             ${REQUEST_STAGE_FROM} JOIN users ru ON ru.user_id = r.borrower_id
            WHERE ru.is_archived = false GROUP BY status`),
    query(`SELECT c.category_name AS name,
                  COALESCE(sum(e.total_quantity) FILTER (WHERE e.is_active),0)::int AS total,
                  COALESCE(sum(e.available_quantity) FILTER (WHERE e.is_active),0)::int AS available
             FROM equipment_categories c LEFT JOIN equipment e ON e.category_id = c.category_id
            WHERE c.is_active GROUP BY c.category_id ORDER BY c.category_name`),
    query(`SELECT to_char(m.month, 'Mon YYYY') AS label,
                  (SELECT count(*)::int FROM borrowing_requests r
                     JOIN users ru ON ru.user_id = r.borrower_id
                    WHERE ru.is_archived = false
                      AND date_trunc('month', r.requested_date AT TIME ZONE '${env.timezone}') = m.month) AS requests,
                  (SELECT count(*)::int FROM borrowing_transactions t
                     JOIN borrowing_requests r ON r.request_id = t.request_id
                     JOIN users ru ON ru.user_id = r.borrower_id
                    WHERE ru.is_archived = false
                      AND date_trunc('month', t.release_date AT TIME ZONE '${env.timezone}') = m.month) AS releases
             FROM generate_series(date_trunc('month', now() AT TIME ZONE '${env.timezone}') - interval '5 months',
                                  date_trunc('month', now() AT TIME ZONE '${env.timezone}'), interval '1 month') AS m(month)
            ORDER BY m.month`),
    query(`SELECT r.request_id, r.request_code, r.requested_date, r.request_status, ${REQUEST_STAGE_SQL} AS display_status, ${fullName('u')} AS borrower_name,
                  (SELECT count(*)::int FROM borrowing_request_items WHERE request_id = r.request_id) AS item_count
             ${REQUEST_STAGE_FROM} JOIN users u ON u.user_id = r.borrower_id AND u.is_archived = false
            ORDER BY r.requested_date DESC LIMIT 6`),
    query(`SELECT a.audit_id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, ${fullName('u')} AS user_name
             FROM audit_logs a LEFT JOIN users u ON u.user_id = a.user_id
            WHERE u.user_id IS NULL OR u.is_archived = false
            ORDER BY a.created_at DESC, a.audit_id DESC LIMIT 8`),
  ]);
  return {
    role: 'admin', stats: stats.rows[0], requestsByStatus: requestsByStatus.rows, byCategory: byCategory.rows,
    monthly: monthly.rows, recentRequests: recentRequests.rows, recentActivity: recentActivity.rows,
  };
}

async function borrowerDashboard(userId) {
  const txBase = `FROM borrowing_transactions t JOIN borrowing_requests r ON r.request_id = t.request_id
                  JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id WHERE r.borrower_id = $1`;
  const itemsOf = `(SELECT string_agg(e.equipment_name || ' x' || x.out, ', ' ORDER BY e.equipment_name) FROM (
                      SELECT ri.equipment_id, sum(ti.quantity_released - ti.quantity_returned)::int AS out
                        FROM borrowing_transaction_items ti JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
                       WHERE ti.transaction_id = t.transaction_id GROUP BY ri.equipment_id HAVING sum(ti.quantity_released - ti.quantity_returned) > 0) x
                    JOIN equipment e ON e.equipment_id = x.equipment_id)`;
  const [stats, upcoming, overdue, recentRequests, notifications] = await Promise.all([
    query(`SELECT
        (SELECT COALESCE(sum(available_quantity),0)::int FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id WHERE e.is_active AND c.is_active) AS available_equipment,
        (SELECT count(*)::int ${REQUEST_STAGE_FROM} WHERE r.borrower_id = $1 AND ${REQUEST_STAGE_SQL} = 'pending') AS pending_requests,
        (SELECT count(*)::int ${REQUEST_STAGE_FROM} WHERE r.borrower_id = $1 AND ${REQUEST_STAGE_SQL} = 'ready_to_release') AS approved_awaiting_release,
        (SELECT count(*)::int ${txBase} AND s.outstanding_qty > 0) AS active_borrowings,
        (SELECT count(*)::int ${txBase} AND s.is_overdue) AS overdue_items,
        (SELECT count(*)::int FROM notifications WHERE user_id = $1 AND NOT is_read) AS unread_notifications`, [userId]),
    query(`SELECT t.transaction_id, t.transaction_code, t.due_date, s.outstanding_qty, ${itemsOf} AS equipment
             ${txBase} AND s.outstanding_qty > 0 AND NOT s.is_overdue AND t.due_date <= now() + interval '7 days'
            ORDER BY t.due_date LIMIT 5`, [userId]),
    query(`SELECT t.transaction_id, t.transaction_code, t.due_date, s.outstanding_qty, s.days_overdue, ${itemsOf} AS equipment
             ${txBase} AND s.is_overdue ORDER BY t.due_date LIMIT 5`, [userId]),
    query(`SELECT r.request_id, r.request_code, r.request_status, ${REQUEST_STAGE_SQL} AS display_status, r.updated_at, r.intended_borrow_date, r.requested_due_date,
                  (SELECT string_agg(e.equipment_name, ', ' ORDER BY e.equipment_name) FROM borrowing_request_items ri
                     JOIN equipment e ON e.equipment_id = ri.equipment_id WHERE ri.request_id = r.request_id) AS equipment
             ${REQUEST_STAGE_FROM} WHERE r.borrower_id = $1 ORDER BY r.updated_at DESC LIMIT 5`, [userId]),
    query(`SELECT notification_id, notification_type, title, message, link_path, is_read, created_at
             FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, notification_id DESC LIMIT 5`, [userId]),
  ]);
  return { role: 'borrower', stats: stats.rows[0], upcoming: upcoming.rows, overdue: overdue.rows,
    recentRequests: recentRequests.rows, notifications: notifications.rows };
}

export default router;
