import { Router } from 'express';
import { query } from '../config/db.js';
import { adminOnly, authenticate } from '../middleware/auth.js';
import { asyncHandler, notFound } from '../utils/httpError.js';
import { Where, isoDate, likeTerm } from '../utils/query.js';
import { USER_JOINS, fmtDate, fmtTs, fullName, localDate } from '../utils/sql.js';
import { toCsv } from '../utils/csv.js';

const router = Router();
router.use(authenticate, adminOnly);

const MAX_EXPORT_ROWS = 20000;
const col = (key, label) => ({ key, label });

const BORROWER_COLS = `${fullName('u')} AS borrower, COALESCE(sp.student_number, tp.staff_number) AS id_number,
  ro.role_name AS role, col.college_name AS college, COALESCE(pr.program_name, tp.department) AS program_department`;
const BORROWER_COLUMNS = [col('borrower', 'Borrower'), col('id_number', 'Student/Staff No.'), col('role', 'Role'), col('college', 'College'), col('program_department', 'Program / Department')];

function borrowerFilters(w, q) {
  w.add('u.is_archived = false');
  if (q.borrower && String(q.borrower).trim()) {
    const t = likeTerm(q.borrower);
    w.add(`((u.first_name || ' ' || u.last_name) ILIKE ? OR (u.last_name || ' ' || u.first_name) ILIKE ? OR u.email ILIKE ?
            OR sp.student_number ILIKE ? OR tp.staff_number ILIKE ?)`, t, t, t, t, t);
  }
  if (Number(q.college_id)) w.add('col.college_id = ?', Number(q.college_id));
  if (Number(q.program_id)) w.add('pr.program_id = ?', Number(q.program_id));
}
function dateRange(w, expr, q) {
  if (isoDate(q.date_from)) w.add(`${localDate(expr)} >= ?`, q.date_from);
  if (isoDate(q.date_to)) w.add(`${localDate(expr)} <= ?`, q.date_to);
}
const requestEquipment = (w, q) => {
  if (Number(q.equipment_id)) w.add('EXISTS (SELECT 1 FROM borrowing_request_items ri WHERE ri.request_id = r.request_id AND ri.equipment_id = ?)', Number(q.equipment_id));
  if (Number(q.category_id)) w.add(`EXISTS (SELECT 1 FROM borrowing_request_items ri JOIN equipment e ON e.equipment_id = ri.equipment_id
                                           WHERE ri.request_id = r.request_id AND e.category_id = ?)`, Number(q.category_id));
};
const txEquipment = (w, q) => {
  if (Number(q.equipment_id)) w.add('EXISTS (SELECT 1 FROM v_transaction_item_details d WHERE d.transaction_id = t.transaction_id AND d.equipment_id = ?)', Number(q.equipment_id));
  if (Number(q.category_id)) w.add(`EXISTS (SELECT 1 FROM v_transaction_item_details d JOIN equipment e ON e.equipment_id = d.equipment_id
                                           WHERE d.transaction_id = t.transaction_id AND e.category_id = ?)`, Number(q.category_id));
};

const REQUEST_ITEMS = `(SELECT string_agg(e.equipment_name || ' x' || ri.quantity_requested || ' [' || initcap(ri.item_status) || ']', '; ' ORDER BY e.equipment_name)
                          FROM borrowing_request_items ri JOIN equipment e ON e.equipment_id = ri.equipment_id WHERE ri.request_id = r.request_id)`;
const TX_ITEMS = `(SELECT string_agg(x.equipment_name || ' x' || x.out, '; ' ORDER BY x.equipment_name) FROM (
                     SELECT e.equipment_name, sum(d.quantity_released)::int AS out FROM v_transaction_item_details d
                       JOIN equipment e ON e.equipment_id = d.equipment_id WHERE d.transaction_id = t.transaction_id GROUP BY e.equipment_name) x)`;
const BORROWED = `COALESCE((SELECT sum(d.quantity_outstanding) FROM v_transaction_item_details d WHERE d.equipment_id = e.equipment_id), 0)::int`;

const TX_FROM = `FROM borrowing_transactions t
  JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
  JOIN borrowing_requests r ON r.request_id = t.request_id
  JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS}`;
const TX_COLS = `t.transaction_code AS transaction, r.request_code AS request, ${BORROWER_COLS}, ${TX_ITEMS} AS equipment,
  s.released_qty, s.returned_qty, s.outstanding_qty, ${fmtTs('t.release_date')} AS released_on, ${fmtDate('t.due_date')} AS due_on,
  s.days_overdue, CASE WHEN s.is_overdue THEN 'Overdue' WHEN t.transaction_status = 'partially_returned' THEN 'Partially returned'
                       WHEN t.transaction_status = 'returned' THEN 'Returned' ELSE 'Borrowed' END AS status`;
const TX_COLUMNS = [col('transaction', 'Transaction'), col('request', 'Request'), ...BORROWER_COLUMNS, col('equipment', 'Equipment'),
  col('released_qty', 'Released'), col('returned_qty', 'Returned'), col('outstanding_qty', 'Outstanding'),
  col('released_on', 'Released on'), col('due_on', 'Due date'), col('days_overdue', 'Days overdue'), col('status', 'Status')];

function txStatus(w, q) {
  if (q.status === 'overdue') w.add('s.is_overdue');
  else if (['borrowed', 'partially_returned', 'returned'].includes(q.status)) { w.add('t.transaction_status = ?', q.status); w.add('NOT s.is_overdue'); }
}

// Each report returns { columns, sql, params } where sql has no LIMIT.
const REPORTS = {
  inventory: {
    title: 'Equipment Inventory',
    build(q) {
      const w = new Where();
      if (Number(q.category_id)) w.add('e.category_id = ?', Number(q.category_id));
      if (Number(q.equipment_id)) w.add('e.equipment_id = ?', Number(q.equipment_id));
      if (q.status === 'active') w.add('e.is_active'); else if (q.status === 'inactive') w.add('NOT e.is_active');
      dateRange(w, 'e.created_at', q);
      return { columns: [col('code', 'Code'), col('name', 'Equipment'), col('category', 'Category'), col('brand', 'Brand'), col('model', 'Model'),
        col('tracking', 'Tracking'), col('condition', 'Condition'), col('total', 'Total'), col('available', 'Available'), col('borrowed', 'Borrowed'),
        col('unavailable', 'Unavailable'), col('status', 'Status'), col('added', 'Date added')],
      sql: `SELECT e.equipment_code AS code, e.equipment_name AS name, c.category_name AS category, e.brand, e.model, e.tracking_method AS tracking,
                   e.condition_status AS condition, e.total_quantity AS total, e.available_quantity AS available, ${BORROWED} AS borrowed,
                   GREATEST(e.total_quantity - e.available_quantity - ${BORROWED}, 0) AS unavailable,
                   CASE WHEN e.is_active THEN 'Active' ELSE 'Inactive' END AS status, ${fmtDate('e.created_at')} AS added
              FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id ${w.toSql()} ORDER BY c.category_name, e.equipment_name`,
      params: w.params };
    },
  },
  availability: {
    title: 'Equipment Availability',
    build(q) {
      const w = new Where().add('e.is_active');
      if (Number(q.category_id)) w.add('e.category_id = ?', Number(q.category_id));
      if (Number(q.equipment_id)) w.add('e.equipment_id = ?', Number(q.equipment_id));
      if (q.status === 'available') w.add('e.available_quantity * 4 > e.total_quantity');
      else if (q.status === 'limited') w.add('e.available_quantity > 0 AND e.available_quantity * 4 <= e.total_quantity');
      else if (q.status === 'unavailable') w.add('e.available_quantity = 0');
      return { columns: [col('code', 'Code'), col('name', 'Equipment'), col('category', 'Category'), col('total', 'Total'), col('available', 'Available'),
        col('borrowed', 'Currently borrowed'), col('unavailable', 'Unavailable / damaged'), col('availability', 'Availability')],
      sql: `SELECT e.equipment_code AS code, e.equipment_name AS name, c.category_name AS category, e.total_quantity AS total,
                   e.available_quantity AS available, ${BORROWED} AS borrowed,
                   GREATEST(e.total_quantity - e.available_quantity - ${BORROWED}, 0) AS unavailable,
                   CASE WHEN e.available_quantity = 0 THEN 'Unavailable' WHEN e.available_quantity * 4 <= e.total_quantity THEN 'Limited' ELSE 'Available' END AS availability
              FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id ${w.toSql()} ORDER BY c.category_name, e.equipment_name`,
      params: w.params };
    },
  },
  requests: {
    title: 'Borrowing Requests',
    build(q) {
      const w = new Where();
      if (['pending', 'partially_approved', 'partially_rejected', 'approved', 'rejected', 'cancelled', 'released'].includes(q.status)) w.add('r.request_status = ?', q.status);
      dateRange(w, 'r.requested_date', q); borrowerFilters(w, q); requestEquipment(w, q);
      return { columns: [col('request', 'Request'), ...BORROWER_COLUMNS, col('equipment', 'Equipment'), col('purpose', 'Purpose'), col('submitted', 'Submitted'),
        col('borrow_date', 'Borrow date'), col('return_date', 'Expected return'), col('status', 'Status')],
      sql: `SELECT r.request_code AS request, ${BORROWER_COLS}, ${REQUEST_ITEMS} AS equipment, r.purpose, ${fmtTs('r.requested_date')} AS submitted,
                   to_char(r.intended_borrow_date,'YYYY-MM-DD') AS borrow_date, to_char(r.requested_due_date,'YYYY-MM-DD') AS return_date, r.request_status AS status
              FROM borrowing_requests r JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS} ${w.toSql()} ORDER BY r.requested_date DESC`,
      params: w.params };
    },
  },
  decisions: {
    title: 'Approved and Rejected Requests',
    build(q) {
      const w = new Where();
      if (q.status === 'rejected') w.add(`r.request_status = 'rejected'`);
      else if (q.status === 'approved') w.add(`r.request_status IN ('approved','released')`);
      else if (['partially_approved', 'partially_rejected'].includes(q.status)) w.add('r.request_status = ?', q.status);
      else w.add(`r.request_status IN ('approved','released','rejected','partially_approved','partially_rejected')`);
      dateRange(w, 'r.reviewed_at', q); borrowerFilters(w, q); requestEquipment(w, q);
      return { columns: [col('request', 'Request'), ...BORROWER_COLUMNS, col('equipment', 'Equipment'), col('decision', 'Decision'), col('decided_on', 'Decided on'),
        col('decided_by', 'Decided by'), col('remarks', 'Admin remarks')],
      sql: `SELECT r.request_code AS request, ${BORROWER_COLS}, ${REQUEST_ITEMS} AS equipment,
                   CASE WHEN r.request_status = 'rejected' THEN 'Rejected'
                        WHEN r.request_status = 'partially_approved' THEN 'Partially approved'
                        WHEN r.request_status = 'partially_rejected' THEN 'Partially rejected'
                        ELSE 'Approved' END AS decision,
                   ${fmtTs('r.reviewed_at')} AS decided_on, ${fullName('rv')} AS decided_by, r.admin_remarks AS remarks
              FROM borrowing_requests r JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS} LEFT JOIN users rv ON rv.user_id = r.reviewed_by
              ${w.toSql()} ORDER BY r.reviewed_at DESC`, params: w.params };
    },
  },
  active: {
    title: 'Active Borrowings',
    build(q) {
      const w = new Where().add('s.outstanding_qty > 0');
      txStatus(w, q); dateRange(w, 't.release_date', q); borrowerFilters(w, q); txEquipment(w, q);
      return { columns: TX_COLUMNS, sql: `SELECT ${TX_COLS} ${TX_FROM} ${w.toSql()} ORDER BY t.due_date`, params: w.params };
    },
  },
  returns: {
    title: 'Completed Returns',
    build(q) {
      const w = new Where();
      dateRange(w, 'er.return_date', q); borrowerFilters(w, q);
      if (Number(q.equipment_id)) w.add(`EXISTS (SELECT 1 FROM equipment_return_items rit JOIN v_transaction_item_details d ON d.transaction_item_id = rit.transaction_item_id
                                                  WHERE rit.return_id = er.return_id AND d.equipment_id = ?)`, Number(q.equipment_id));
      if (Number(q.category_id)) w.add(`EXISTS (SELECT 1 FROM equipment_return_items rit JOIN v_transaction_item_details d ON d.transaction_item_id = rit.transaction_item_id
                                                  JOIN equipment e ON e.equipment_id = d.equipment_id WHERE rit.return_id = er.return_id AND e.category_id = ?)`, Number(q.category_id));
      return { columns: [col('return_code', 'Return'), col('transaction', 'Transaction'), ...BORROWER_COLUMNS, col('equipment', 'Equipment returned'),
        col('returned', 'Quantity'), col('unusable', 'Unusable'), col('returned_on', 'Returned on'), col('processed_by', 'Verified by'), col('remarks', 'Remarks')],
      sql: `SELECT er.return_code, t.transaction_code AS transaction, ${BORROWER_COLS},
                   (SELECT string_agg(e.equipment_name || COALESCE(' [' || un.asset_tag || ']', '') || ' x' || rit.quantity_returned || ' (' || rit.condition_on_return || ')', '; ' ORDER BY e.equipment_name)
                      FROM equipment_return_items rit JOIN borrowing_transaction_items ti ON ti.transaction_item_id = rit.transaction_item_id
                      JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id JOIN equipment e ON e.equipment_id = ri.equipment_id
                      LEFT JOIN equipment_units un ON un.unit_id = ti.unit_id WHERE rit.return_id = er.return_id) AS equipment,
                   (SELECT sum(quantity_returned)::int FROM equipment_return_items WHERE return_id = er.return_id) AS returned,
                   (SELECT sum(quantity_unusable)::int FROM equipment_return_items WHERE return_id = er.return_id) AS unusable,
                   ${fmtTs('er.return_date')} AS returned_on, ${fullName('p')} AS processed_by, er.return_remarks AS remarks
              FROM equipment_returns er JOIN borrowing_transactions t ON t.transaction_id = er.transaction_id
              JOIN borrowing_requests r ON r.request_id = t.request_id JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS}
              JOIN users p ON p.user_id = er.processed_by ${w.toSql()} ORDER BY er.return_date DESC`, params: w.params };
    },
  },
  overdue: {
    title: 'Overdue Equipment',
    build(q) {
      const w = new Where().add('s.is_overdue');
      dateRange(w, 't.due_date', q); borrowerFilters(w, q); txEquipment(w, q);
      return { columns: [...TX_COLUMNS.slice(0, 8), col('borrower_email', 'Email'), col('borrower_phone', 'Contact'), ...TX_COLUMNS.slice(8)],
        sql: `SELECT ${TX_COLS}, u.email AS borrower_email, u.phone_number AS borrower_phone ${TX_FROM} ${w.toSql()} ORDER BY s.days_overdue DESC`, params: w.params };
    },
  },
  history: {
    title: 'Borrowing History',
    build(q) {
      const w = new Where();
      txStatus(w, q); dateRange(w, 't.release_date', q); borrowerFilters(w, q); txEquipment(w, q);
      return { columns: TX_COLUMNS, sql: `SELECT ${TX_COLS} ${TX_FROM} ${w.toSql()} ORDER BY t.release_date DESC`, params: w.params };
    },
  },
  usage: {
    title: 'Equipment Usage',
    build(q) {
      const w = new Where();
      if (Number(q.equipment_id)) w.add('e.equipment_id = ?', Number(q.equipment_id));
      if (Number(q.category_id)) w.add('e.category_id = ?', Number(q.category_id));
      dateRange(w, 't.release_date', q); borrowerFilters(w, q); txStatus(w, q);
      return { columns: [col('code', 'Code'), col('name', 'Equipment'), col('category', 'Category'), col('times_borrowed', 'Times borrowed'), col('borrowers', 'Different borrowers'),
        col('released', 'Quantity released'), col('returned', 'Quantity returned'), col('outstanding', 'Currently out'), col('last_borrowed', 'Last borrowed')],
      sql: `SELECT e.equipment_code AS code, e.equipment_name AS name, c.category_name AS category,
                   count(DISTINCT t.transaction_id)::int AS times_borrowed, count(DISTINCT r.borrower_id)::int AS borrowers,
                   sum(d.quantity_released)::int AS released, sum(d.quantity_returned)::int AS returned, sum(d.quantity_outstanding)::int AS outstanding,
                   ${fmtDate('max(t.release_date)')} AS last_borrowed
              FROM v_transaction_item_details d
              JOIN equipment e ON e.equipment_id = d.equipment_id JOIN equipment_categories c ON c.category_id = e.category_id
              JOIN borrowing_transactions t ON t.transaction_id = d.transaction_id JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
              JOIN borrowing_requests r ON r.request_id = t.request_id JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS}
              ${w.toSql()} GROUP BY e.equipment_id, e.equipment_code, e.equipment_name, c.category_name ORDER BY times_borrowed DESC, e.equipment_name`, params: w.params };
    },
  },
  accounts: {
    title: 'Account Statistics',
    build(q) {
      const w = new Where().add('u.role_id <> 3').add('u.is_archived = false');
      if (['pending', 'active', 'rejected', 'suspended'].includes(q.status)) w.add('u.account_status = ?', q.status);
      dateRange(w, 'u.created_at', q); borrowerFilters(w, q);
      return { columns: [col('college', 'College'), col('program_department', 'Program / Department'), col('role', 'Role'), col('total', 'Total'),
        col('active', 'Active'), col('pending', 'Pending'), col('rejected', 'Rejected'), col('suspended', 'Suspended')],
      sql: `SELECT col.college_name AS college, COALESCE(pr.program_name, tp.department) AS program_department, ro.role_name AS role,
                   count(*)::int AS total, count(*) FILTER (WHERE u.account_status = 'active')::int AS active,
                   count(*) FILTER (WHERE u.account_status = 'pending')::int AS pending, count(*) FILTER (WHERE u.account_status = 'rejected')::int AS rejected,
                   count(*) FILTER (WHERE u.account_status = 'suspended')::int AS suspended
              FROM users u ${USER_JOINS} ${w.toSql()} GROUP BY col.college_name, COALESCE(pr.program_name, tp.department), ro.role_name
             ORDER BY col.college_name, 2, ro.role_name`, params: w.params };
    },
  },
};

router.get('/', (_req, res) => res.json({ data: Object.entries(REPORTS).map(([id, r]) => ({ id, title: r.title })) }));

router.get('/:type', asyncHandler(async (req, res) => {
  const def = REPORTS[req.params.type];
  if (!def) throw notFound('Unknown report.');
  const q = req.query;
  const built = def.build(q);
  const wantsCsv = q.format === 'csv';
  const wantsAll = wantsCsv || q.all === '1';

  const total = (await query(`SELECT count(*)::int AS n FROM (${built.sql}) x`, built.params)).rows[0].n;
  const limit = wantsAll ? MAX_EXPORT_ROWS : Math.min(200, Math.max(1, parseInt(q.limit, 10) || 25));
  const page = wantsAll ? 1 : Math.max(1, parseInt(q.page, 10) || 1);
  const { rows } = await query(`${built.sql} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, built.params);

  if (wantsCsv) {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${req.params.type}-report-${new Date().toISOString().slice(0, 10)}.csv"` });
    return res.send(toCsv(built.columns, rows));
  }
  res.json({ title: def.title, columns: built.columns, data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)),
    truncated: wantsAll && total > MAX_EXPORT_ROWS, generatedAt: new Date().toISOString() });
}));

export default router;
