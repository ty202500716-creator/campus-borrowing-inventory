import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { adminOnly, authenticate, borrowerOnly, isAdmin, requireApprovedAccount } from '../middleware/auth.js';
import { groupDocumentationFiles, uploadDocumentation } from '../middleware/upload.js';
import { asyncHandler, conflict, HttpError, notFound } from '../utils/httpError.js';
import { CONDITIONS, Validator, toBool } from '../utils/validate.js';
import { Where, isoDate, likeTerm, orderBy, pageResult, parsePaging } from '../utils/query.js';
import { USER_JOINS, TODAY_SQL, borrowingDisplayStatusSql, endOfDay, fullName, nextCode } from '../utils/sql.js';
import { audit } from '../utils/audit.js';
import { notify, notifyAdmins } from '../utils/notify.js';
import { removeFiles, saveImage } from '../utils/images.js';
import { getBeforeReviews, getSubmissions } from '../utils/photos.js';
import { buildRequestProgress } from '../utils/requestProgress.js';

const router = Router();
router.use(authenticate);

const SELECT = `
  SELECT r.request_id, r.request_code, r.purpose, r.borrower_remarks, r.requested_date, r.intended_borrow_date,
         r.requested_due_date, r.request_status, r.admin_remarks, r.reviewed_at, r.release_prepared_at, r.updated_at,
         ${borrowingDisplayStatusSql()} AS display_status,
         u.user_id AS borrower_id, ${fullName('u')} AS borrower_name, u.email AS borrower_email, u.phone_number AS borrower_phone,
         ro.role_name AS borrower_role, COALESCE(sp.student_number, tp.staff_number) AS borrower_id_number,
         col.college_id AS borrower_college_id, col.college_name AS borrower_college,
         COALESCE(pr.program_name, tp.department) AS borrower_program,
         ${fullName('rv')} AS reviewed_by_name,
         bs.submission_id AS before_submission_id, bs.status AS before_status,
         t.transaction_id, t.transaction_code,
         CASE WHEN r.request_status NOT IN ('approved', 'partially_approved')
                    OR item_decisions.pending_count > 0 OR item_decisions.approved_count = 0 THEN NULL
              ELSE 'ready_to_release' END AS release_stage,
         (SELECT json_agg(json_build_object(
                   'request_item_id', ri.request_item_id, 'equipment_id', e.equipment_id,
                   'equipment_name', e.equipment_name, 'equipment_code', e.equipment_code,
                   'brand', e.brand, 'model', e.model, 'image_path', e.image_path,
                   'tracking_method', e.tracking_method, 'quantity', ri.quantity_requested,
                   'released_quantity', COALESCE((SELECT sum(ti.quantity_released)::int
                                                    FROM borrowing_transaction_items ti
                                                   WHERE ti.transaction_id = t.transaction_id
                                                     AND ti.request_item_id = ri.request_item_id), 0),
                   'category_id', c.category_id, 'category_name', c.category_name,
                   'pickup_location', CASE WHEN r.request_status = 'released' THEN NULLIF(ri.pickup_location, '')
                                           ELSE COALESCE(NULLIF(e.pickup_location_override, ''), c.pickup_location) END,
                   'return_location', CASE WHEN r.request_status = 'released' THEN NULLIF(ri.return_location, '')
                                           ELSE COALESCE(NULLIF(e.return_location_override, ''), c.return_location) END,
                   'office_hours', CASE WHEN r.request_status = 'released' THEN COALESCE(NULLIF(ri.office_hours, ''), c.office_hours)
                                        ELSE c.office_hours END,
                   'location_notes', CASE WHEN r.request_status = 'released' THEN COALESCE(NULLIF(ri.location_notes, ''), c.location_notes)
                                          ELSE c.location_notes END,
                   'pickup_location_override', e.pickup_location_override,
                   'return_location_override', e.return_location_override,
                   'category_pickup_location', c.pickup_location, 'category_return_location', c.return_location,
                   'category_office_hours', c.office_hours, 'category_location_notes', c.location_notes,
                   'available_quantity', e.available_quantity, 'is_active', e.is_active,
                   'item_status', ri.item_status, 'item_reviewed_at', ri.item_reviewed_at,
                   'item_reviewed_by_name', ${fullName('item_reviewer')}, 'item_admin_remarks', ri.item_admin_remarks) ORDER BY ri.request_item_id)
            FROM borrowing_request_items ri
            JOIN equipment e ON e.equipment_id = ri.equipment_id
            JOIN equipment_categories c ON c.category_id = e.category_id
            LEFT JOIN users item_reviewer ON item_reviewer.user_id = ri.item_reviewed_by
           WHERE ri.request_id = r.request_id) AS items`;

const FROM = `
  FROM borrowing_requests r
  JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS}
  LEFT JOIN users rv ON rv.user_id = r.reviewed_by
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE ri.item_status = 'pending')::int AS pending_count,
           count(*) FILTER (WHERE ri.item_status = 'approved')::int AS approved_count,
           count(*) FILTER (WHERE ri.item_status = 'rejected')::int AS rejected_count
      FROM borrowing_request_items ri
     WHERE ri.request_id = r.request_id
  ) item_decisions ON true
  LEFT JOIN LATERAL (
    SELECT (SELECT s.submission_id FROM photo_submissions s
             WHERE s.request_id = r.request_id AND s.stage = 'before'
             ORDER BY s.submitted_at DESC, s.submission_id DESC LIMIT 1) AS submission_id,
           CASE WHEN bool_or(item_review.status = 'rejected') THEN 'rejected'
                WHEN bool_or(item_review.status IS NULL) THEN NULL
                WHEN bool_or(item_review.status = 'pending') THEN 'pending'
                ELSE 'verified' END AS status
      FROM borrowing_request_items ri
      LEFT JOIN LATERAL (
        SELECT br.status
          FROM before_photo_reviews br
          JOIN photo_submissions s ON s.submission_id = br.submission_id
         WHERE s.request_id = ri.request_id AND br.request_item_id = ri.request_item_id AND s.stage = 'before'
         ORDER BY s.submitted_at DESC, s.submission_id DESC
         LIMIT 1
      ) item_review ON true
     WHERE ri.request_id = r.request_id AND ri.item_status = 'approved'
  ) bs ON true
  LEFT JOIN borrowing_transactions t ON t.request_id = r.request_id
  LEFT JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id`;

const SORTS = {
  newest: 'r.requested_date DESC',
  oldest: 'r.requested_date ASC',
  borrow_date: 'r.intended_borrow_date ASC, r.requested_date DESC',
  due_date: 'r.requested_due_date ASC',
  updated: 'r.updated_at DESC',
  status: 'display_status, r.requested_date DESC',
};

/** Loads a request the caller is allowed to see (borrowers: only their own). */
async function loadRequest(db, req, id) {
  const own = isAdmin(req) ? '' : 'AND r.borrower_id = $2';
  const params = isAdmin(req) ? [id] : [id, req.user.id];
  const archivedGuard = isAdmin(req) ? 'AND u.is_archived = false' : '';
  const { rows } = await db.query(`${SELECT} ${FROM} WHERE r.request_id = $1 ${own} ${archivedGuard}`, params);
  if (!rows[0]) throw notFound('Request not found.');
  return rows[0];
}

async function getRequestItemDecisionCounts(db, requestId) {
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE item_status = 'pending')::int AS pending_count,
            count(*) FILTER (WHERE item_status = 'approved')::int AS approved_count,
            count(*) FILTER (WHERE item_status = 'rejected')::int AS rejected_count
       FROM borrowing_request_items WHERE request_id = $1`,
    [requestId],
  );
  return rows[0];
}

async function updateRequestApprovalStatus(db, requestId, adminId) {
  const counts = await getRequestItemDecisionCounts(db, requestId);
  let status;
  if (counts.pending_count) {
    status = counts.approved_count ? 'partially_approved' : counts.rejected_count ? 'partially_rejected' : 'pending';
  } else if (!counts.approved_count) status = 'rejected';
  else if (!counts.rejected_count) status = 'approved';
  else status = 'partially_approved';
  await db.query(
    `UPDATE borrowing_requests SET request_status = $1, reviewed_by = $2, reviewed_at = now() WHERE request_id = $3`,
    [status, adminId, requestId],
  );
  return status;
}

router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const paging = parsePaging(q);
  const w = new Where();
  if (!isAdmin(req)) w.add('r.borrower_id = ?', req.user.id);
  else w.add('u.is_archived = false');
  const equipmentId = Number(q.equipment_id);
  if (Number.isInteger(equipmentId) && equipmentId > 0) {
    w.add(`EXISTS (SELECT 1 FROM borrowing_request_items ri
                  WHERE ri.request_id = r.request_id AND ri.equipment_id = ?)`, equipmentId);
  }

  if (q.status === 'releaseable') {
    w.add(`r.request_status IN ('approved', 'partially_approved') AND item_decisions.pending_count = 0 AND item_decisions.approved_count > 0`);
  } else if (['cancelled', 'rejected', 'pending', 'ready_to_release', 'returned', 'awaiting_admin_check', 'partially_returned', 'overdue', 'borrowed'].includes(q.status)) {
    w.add(`${borrowingDisplayStatusSql()} = ?`, q.status);
  } else if (['partially_approved', 'partially_rejected', 'approved', 'released'].includes(q.status)) {
    w.add('r.request_status = ?', q.status);
  }
  if (q.stage === 'ready_to_release') {
    w.add(`r.request_status IN ('approved', 'partially_approved') AND item_decisions.pending_count = 0 AND item_decisions.approved_count > 0`);
  }
  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(r.request_code ILIKE ? OR t.transaction_code ILIKE ?
            OR EXISTS (SELECT 1 FROM borrowing_request_items ri JOIN equipment e ON e.equipment_id = ri.equipment_id
                        WHERE ri.request_id = r.request_id AND (e.equipment_name ILIKE ? OR e.equipment_code ILIKE ?))
            ${isAdmin(req) ? `OR (u.first_name || ' ' || u.last_name) ILIKE ? OR (u.last_name || ' ' || u.first_name) ILIKE ?
                              OR sp.student_number ILIKE ? OR tp.staff_number ILIKE ?` : ''})`,
    ...(isAdmin(req) ? [t, t, t, t, t, t, t, t] : [t, t, t, t]));
  }
  if (isoDate(q.request_from)) w.add('r.requested_date >= (?::date)::timestamp AT TIME ZONE ?', q.request_from, env.timezone);
  if (isoDate(q.request_to)) w.add(`r.requested_date < ((?::date + 1)::timestamp AT TIME ZONE ?)`, q.request_to, env.timezone);
  if (isoDate(q.borrow_from)) w.add('r.intended_borrow_date >= ?', q.borrow_from);
  if (isoDate(q.borrow_to)) w.add('r.intended_borrow_date <= ?', q.borrow_to);
  if (isoDate(q.due_from)) w.add('r.requested_due_date >= ?', q.due_from);
  if (isoDate(q.due_to)) w.add('r.requested_due_date <= ?', q.due_to);
  if (isAdmin(req)) {
    if (Number(q.college_id)) w.add('col.college_id = ?', Number(q.college_id));
    if (Number(q.program_id)) w.add('pr.program_id = ?', Number(q.program_id));
    if (q.department) w.add('tp.department = ?', String(q.department));
  }

  const count = await query(`SELECT count(*)::int AS n ${FROM} ${w.toSql()}`, w.params);
  const sort = orderBy(q.sort, SORTS, 'newest');
  const { rows } = await query(
    `${SELECT} ${FROM} ${w.toSql()} ORDER BY ${sort}, r.request_id DESC LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const request = await loadRequest({ query }, req, id);
  request.submissions = await getSubmissions({ query }, { requestId: id });
  request.before_reviews = await getBeforeReviews({ query }, id);
  if (isAdmin(req)) {
    // Admin needs the free units to choose from when releasing individually tracked equipment.
    const { rows } = await query(
      `SELECT ri.request_item_id, json_agg(json_build_object('unit_id', u.unit_id, 'asset_tag', u.asset_tag,
              'serial_number', u.serial_number, 'unit_condition', u.unit_condition) ORDER BY u.asset_tag) AS units
         FROM borrowing_request_items ri
         JOIN equipment_units u ON u.equipment_id = ri.equipment_id AND u.unit_status = 'available'
        WHERE ri.request_id = $1 GROUP BY ri.request_item_id`, [id]);
    const byItem = new Map(rows.map((r) => [r.request_item_id, r.units]));
    request.items = (request.items || []).map((it) => ({ ...it, available_units: byItem.get(it.request_item_id) || [] }));
  }
  res.json({ data: request });
}));

router.get('/:id/progress', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const request = await loadRequest({ query }, req, id);
  const progress = await buildRequestProgress({ query }, request, isAdmin(req));
  res.json({ data: progress });
}));

router.get('/:id/borrower-history', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const displayStatus = borrowingDisplayStatusSql({ decisionsAlias: null });
  const current = (await query(`SELECT u.is_archived FROM borrowing_requests r JOIN users u ON u.user_id=r.borrower_id WHERE r.request_id=$1`, [id])).rows[0];
  if (!current || current.is_archived) throw notFound('Borrower history not found.');
  const { rows } = await query(
    `WITH current_request AS (
       SELECT request_id, borrower_id FROM borrowing_requests WHERE request_id = $1
     ),
     history_transactions AS (
       SELECT r.request_id, r.request_code, t.transaction_id, t.transaction_code, t.release_date, t.due_date,
              t.transaction_status, s.released_qty, s.returned_qty, s.outstanding_qty, s.is_overdue, s.days_overdue,
              completed.latest_return_date,
              ${displayStatus} AS display_status
         FROM current_request current
         JOIN borrowing_requests r ON r.borrower_id = current.borrower_id
                                 AND r.request_id <> current.request_id
         JOIN borrowing_transactions t ON t.request_id = r.request_id AND t.transaction_status <> 'cancelled'
         JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
         LEFT JOIN LATERAL (
           SELECT max(er.return_date) AS latest_return_date
             FROM equipment_returns er WHERE er.transaction_id = t.transaction_id
         ) completed ON true
     ),
     issue_returns AS (
       SELECT count(DISTINCT er.return_id)::int AS count
         FROM history_transactions ht
         JOIN equipment_returns er ON er.transaction_id = ht.transaction_id
         JOIN equipment_return_items eri ON eri.return_id = er.return_id
        WHERE eri.condition_on_return = 'damaged' OR eri.quantity_unusable > 0
     )
     SELECT
       (SELECT borrower_id FROM current_request) AS borrower_id,
       count(*) FILTER (WHERE ht.transaction_status = 'returned' AND ht.outstanding_qty = 0)::int AS completed,
       count(*) FILTER (WHERE ht.transaction_status = 'returned' AND ht.outstanding_qty = 0
                          AND ht.latest_return_date <= ht.due_date)::int AS on_time,
       count(*) FILTER (WHERE ht.transaction_status = 'returned' AND ht.outstanding_qty = 0
                          AND ht.latest_return_date > ht.due_date)::int AS late,
       COALESCE(sum(ht.outstanding_qty), 0)::int AS borrowed_now,
       COALESCE(sum(ht.outstanding_qty) FILTER (WHERE ht.is_overdue), 0)::int AS overdue_now,
       (SELECT count FROM issue_returns) AS returns_with_issues,
       max(ht.release_date) AS last_borrowed,
       COALESCE((
         SELECT json_agg(recent ORDER BY recent.release_date DESC, recent.transaction_id DESC)
           FROM (
             SELECT ht.request_id, ht.request_code, ht.transaction_id, ht.transaction_code,
                    ht.release_date, ht.due_date, ht.latest_return_date,
                    CASE WHEN ht.display_status = 'returned' AND ht.latest_return_date > ht.due_date
                         THEN 'returned_late' ELSE ht.display_status END AS display_status,
                    (SELECT json_agg(json_build_object('equipment_name', lines.equipment_name, 'quantity', lines.quantity)
                                     ORDER BY lines.equipment_name)
                       FROM (
                         SELECT e.equipment_name, sum(ti.quantity_released)::int AS quantity
                           FROM borrowing_transaction_items ti
                           JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
                           JOIN equipment e ON e.equipment_id = ri.equipment_id
                          WHERE ti.transaction_id = ht.transaction_id
                          GROUP BY e.equipment_name
                       ) lines) AS equipment
               FROM history_transactions ht
               CROSS JOIN current_request current
              WHERE ht.request_id <> current.request_id
              ORDER BY ht.release_date DESC, ht.transaction_id DESC
              LIMIT 5
           ) recent
       ), '[]'::json) AS recent_borrowings
       FROM history_transactions ht`,
    [id],
  );
  if (!rows[0].borrower_id) throw notFound('Request not found.');

  const summary = rows[0];
  let record;
  if (summary.overdue_now > 0) {
    record = { label: 'Needs attention', tone: 'error', reason: `${summary.overdue_now} item(s) overdue now` };
  } else if (summary.returns_with_issues > 0) {
    record = { label: 'Needs attention', tone: 'error', reason: `${summary.returns_with_issues} return(s) with damaged or unusable items` };
  } else if (summary.late > 0) {
    record = { label: 'Has late returns', tone: 'warning', reason: `${summary.late} late return(s)` };
  } else if (summary.completed === 0) {
    record = { label: 'First-time borrower', tone: 'neutral', reason: 'No past borrowings yet' };
  } else {
    record = { label: 'Good record', tone: 'success', reason: 'All returns on time' };
  }
  res.json({
    data: {
      record,
      summary: {
        completed: summary.completed,
        on_time: summary.on_time,
        late: summary.late,
        borrowed_now: summary.borrowed_now,
        overdue_now: summary.overdue_now,
        last_borrowed: summary.last_borrowed,
        returns_with_issues: summary.returns_with_issues,
      },
      recent_borrowings: summary.recent_borrowings,
    },
  });
}));

// ---- Step 2: borrower submits a request (does NOT touch stock) ------------------------------------------------------
router.post('/', borrowerOnly, requireApprovedAccount, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const v = new Validator();
  const purpose = v.string(b, 'purpose', { label: 'Purpose of borrowing', min: 5, max: 500 });
  const intended = v.date(b, 'intended_borrow_date', { label: 'Intended borrowing date' });
  const due = v.date(b, 'requested_due_date', { label: 'Expected return date' });
  const remarks = v.string(b, 'borrower_remarks', { label: 'Additional remarks', required: false, max: 1000 });
  if (!Array.isArray(b.items) || b.items.length === 0) v.fail('items', 'Add at least one equipment item.');
  else if (b.items.length > 20) v.fail('items', 'A request can contain at most 20 equipment items.');
  const items = [];
  const seen = new Set();
  for (const [i, it] of (Array.isArray(b.items) ? b.items : []).entries()) {
    const equipment_id = Number(it?.equipment_id);
    const quantity = Number(it?.quantity);
    if (!Number.isInteger(equipment_id) || equipment_id < 1) { v.fail('items', `Item ${i + 1}: choose valid equipment.`); continue; }
    if (!Number.isInteger(quantity) || quantity < 1) { v.fail('items', `Item ${i + 1}: quantity must be a whole number of at least 1.`); continue; }
    if (seen.has(equipment_id)) { v.fail('items', 'The same equipment appears twice. Combine it into one line.'); continue; }
    seen.add(equipment_id);
    items.push({ equipment_id, quantity });
  }
  v.assert();

  const result = await withTransaction(async (db) => {
    const unreturned = await db.query(
      `SELECT e.equipment_name, e.equipment_code,
              sum(ti.quantity_released - ti.quantity_returned)::int AS quantity,
              t.due_date, (t.due_date < now()) AS is_overdue
         FROM borrowing_transaction_items ti
         JOIN borrowing_transactions t ON t.transaction_id = ti.transaction_id
         JOIN borrowing_requests r ON r.request_id = t.request_id
         JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
         JOIN equipment e ON e.equipment_id = ri.equipment_id
        WHERE r.borrower_id = $1 AND r.request_status <> 'cancelled'
          AND t.transaction_status <> 'cancelled'
          AND ti.quantity_released > ti.quantity_returned
        GROUP BY t.transaction_id, t.due_date, e.equipment_id, e.equipment_name, e.equipment_code
        ORDER BY t.due_date, e.equipment_name`,
      [req.user.id],
    );
    if (unreturned.rows.length) {
      throw new HttpError(400, 'You still have borrowed equipment that has not been returned. Please return all borrowed items before making a new request.',
        { unreturned_items: unreturned.rows });
    }

    const { rows: today } = await db.query(`SELECT to_char(${TODAY_SQL}, 'YYYY-MM-DD') AS today`);
    const todayStr = today[0].today;
    if (intended < todayStr) v.fail('intended_borrow_date', 'The borrowing date cannot be in the past.');
    if (due < intended) v.fail('requested_due_date', 'The return date cannot be before the borrowing date.');
    v.assert();

    const eq = await db.query(
      `SELECT e.equipment_id, e.equipment_name, e.total_quantity, e.is_active, c.is_active AS category_active
         FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id
        WHERE e.equipment_id = ANY($1::bigint[])`, [items.map((i) => i.equipment_id)]);
    const byId = new Map(eq.rows.map((r) => [r.equipment_id, r]));
    for (const it of items) {
      const e = byId.get(it.equipment_id);
      if (!e || !e.is_active || !e.category_active) v.fail('items', 'One of the selected items is no longer available for borrowing.');
      else if (it.quantity > e.total_quantity) v.fail('items', `${e.equipment_name}: only ${e.total_quantity} exist in total.`);
    }
    v.assert();

    const code = await nextCode(db, 'REQ', 'request_code_seq');
    const ins = await db.query(
      `INSERT INTO borrowing_requests (request_code, borrower_id, purpose, intended_borrow_date, requested_due_date, borrower_remarks)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING request_id`, [code, req.user.id, purpose, intended, due, remarks]);
    const requestId = ins.rows[0].request_id;
    for (const it of items) {
      await db.query(`INSERT INTO borrowing_request_items (request_id, equipment_id, quantity_requested) VALUES ($1,$2,$3)`, [requestId, it.equipment_id, it.quantity]);
    }
    const me = await db.query(`SELECT ${fullName('u')} AS name FROM users u WHERE user_id = $1`, [req.user.id]);
    await notifyAdmins(db, { type: 'request', title: 'New borrowing request', requestId,
      message: `${me.rows[0].name} submitted ${code} (${items.length} item${items.length > 1 ? 's' : ''}).`, link: `/admin/borrowing?tab=requests&request=${requestId}` });
    await notify(db, { userId: req.user.id, type: 'request', title: 'Request submitted', requestId,
      message: `Your request ${code} was submitted and is waiting for Admin review.`, link: `/borrowings?tab=requests&request=${requestId}` });
    return { request_id: requestId, request_code: code };
  });
  res.status(201).json({ message: 'Borrowing request submitted. Inventory is not reduced until the equipment is released.', data: result });
}));

// ---- Step 3: Admin review ---------------------------------------------------------------------------------------------
async function review(req, res, decision) {
  const id = Number(req.params.id) || 0;
  const body = req.body || {};
  const v = new Validator();
  const requestItemId = body.request_item_id === undefined || body.request_item_id === null || body.request_item_id === ''
    ? null : v.int(body, 'request_item_id', { label: 'Equipment item' });
  const remarks = v.string(body, 'remarks', { label: decision === 'rejected' ? 'Rejection reason' : 'Remarks', required: decision === 'rejected', max: 1000 });
  v.assert();
  const result = await withTransaction(async (db) => {
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (!['pending', 'partially_approved', 'partially_rejected'].includes(r.request_status)) {
      throw conflict(`This request is already ${r.request_status}.`);
    }

    const pendingItems = (await db.query(
      `SELECT ri.request_item_id, ri.quantity_requested, e.equipment_id, e.equipment_name, e.equipment_code
         FROM borrowing_request_items ri
         JOIN equipment e ON e.equipment_id = ri.equipment_id
        WHERE ri.request_id = $1 AND ri.item_status = 'pending'
          AND ($2::bigint IS NULL OR ri.request_item_id = $2)
        ORDER BY e.equipment_id, ri.request_item_id
        FOR UPDATE OF ri`,
      [id, requestItemId],
    )).rows;
    if (!pendingItems.length) {
      if (requestItemId) {
        const existing = (await db.query(
          `SELECT item_status FROM borrowing_request_items WHERE request_id = $1 AND request_item_id = $2`,
          [id, requestItemId],
        )).rows[0];
        if (!existing) throw notFound('Requested equipment item not found.');
        throw conflict(`This equipment item is already ${existing.item_status}.`);
      }
      throw conflict('All equipment items in this request have already been processed.');
    }

    if (decision === 'approved') {
      const equipmentRows = (await db.query(
        `SELECT e.equipment_id, e.equipment_name, e.available_quantity, e.is_active, c.is_active AS category_active
           FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id
          WHERE e.equipment_id = ANY($1::bigint[]) ORDER BY e.equipment_id FOR UPDATE OF e`,
        [pendingItems.map((item) => item.equipment_id)],
      )).rows;
      const availableById = new Map(equipmentRows.map((item) => [item.equipment_id, item]));
      const problems = pendingItems.filter((item) => {
        const stock = availableById.get(item.equipment_id);
        return !stock?.is_active || !stock.category_active || item.quantity_requested > stock.available_quantity;
      }).map((item) => {
        const stock = availableById.get(item.equipment_id);
        return `${item.equipment_name}: requested ${item.quantity_requested}, available ${stock?.is_active && stock.category_active ? stock.available_quantity : 0}`;
      });
      if (problems.length) throw conflict(`Unable to approve equipment because availability changed. ${problems.join('; ')}`);
    }

    for (const item of pendingItems) {
      const updated = await db.query(
        `UPDATE borrowing_request_items
            SET item_status = $1, item_reviewed_by = $2, item_reviewed_at = now(), item_admin_remarks = $3
          WHERE request_item_id = $4 AND item_status = 'pending'`,
        [decision, req.user.id, remarks, item.request_item_id],
      );
      if (updated.rowCount !== 1) throw conflict('This equipment item was already processed.');
    }
    const requestStatus = await updateRequestApprovalStatus(db, id, req.user.id);
    for (const item of pendingItems) {
      const actionLabel = decision === 'approved' ? 'approved' : 'rejected';
      await notify(db, { userId: r.borrower_id, type: decision === 'approved' ? 'approval' : 'rejection', requestId: id,
        title: `Equipment ${actionLabel}`, message: `${r.request_code}: ${item.equipment_name} (quantity: ${item.quantity_requested}) was ${actionLabel}.${decision === 'rejected' ? ` Reason: ${remarks}` : ''}`,
        link: `/borrowings?tab=requests&request=${id}` });
      await audit(db, req, `request_item.${decision === 'approved' ? 'approve' : 'reject'}`, 'borrowing_request_item', item.request_item_id,
        { request: r.request_code, equipment: item.equipment_name, quantity: item.quantity_requested, remarks });
    }
    return { requestStatus, itemCount: pendingItems.length };
  });
  const { requestStatus, itemCount } = result;
  res.json({ message: `${itemCount} equipment item${itemCount === 1 ? '' : 's'} ${decision}. Request status: ${requestStatus.replaceAll('_', ' ')}.`,
    data: { request_status: requestStatus, items_processed: itemCount } });
}
router.post('/:id/approve', adminOnly, asyncHandler((req, res) => review(req, res, 'approved')));
router.post('/:id/reject', adminOnly, asyncHandler((req, res) => review(req, res, 'rejected')));

router.post('/:id/cancel', borrowerOnly, requireApprovedAccount, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  await withTransaction(async (db) => {
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 AND borrower_id = $2 FOR UPDATE`, [id, req.user.id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (!['pending', 'partially_approved', 'partially_rejected', 'approved'].includes(r.request_status)) {
      throw conflict('Only requests that have not been released or fully rejected can be cancelled.');
    }
    await db.query(`UPDATE borrowing_requests SET request_status = 'cancelled' WHERE request_id = $1`, [id]);
    await notifyAdmins(db, { type: 'request', title: 'Request cancelled', requestId: id, message: `${r.request_code} was cancelled by the borrower.`, link: `/admin/borrowing?tab=requests&request=${id}` });
  });
  res.json({ message: 'Request cancelled.' });
}));

// ---- Step 4a: Admin prepares equipment after every requested line is verified ------------------------------------------------------
router.put('/:id/location', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const v = new Validator();
  const requestItemId = v.int(req.body || {}, 'request_item_id', { label: 'Request item' });
  const pickupLocation = v.string(req.body || {}, 'pickup_location', { label: 'Pickup location', max: 150 });
  const returnLocation = v.string(req.body || {}, 'return_location', { label: 'Return location', max: 150 });
  const officeHours = v.string(req.body || {}, 'office_hours', { label: 'Office hours', required: false, max: 100 });
  const locationNotes = v.string(req.body || {}, 'location_notes', { label: 'Location notes', required: false, max: 4000 });
  v.assert();

  await withTransaction(async (db) => {
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id=$1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (r.request_status !== 'released') throw conflict('Pickup and return locations can only be edited after release.');
    const tx = (await db.query(`SELECT transaction_id, transaction_status FROM borrowing_transactions WHERE request_id=$1 LIMIT 1`, [id])).rows[0];
    if (!tx || tx.transaction_status === 'returned' || tx.transaction_status === 'cancelled') throw conflict('This borrowing is already completed.');

    const line = (await db.query(
      `SELECT ri.request_item_id, ri.pickup_location, ri.return_location, ri.office_hours, ri.location_notes,
              e.equipment_name, r.borrower_id
         FROM borrowing_request_items ri
         JOIN equipment e ON e.equipment_id=ri.equipment_id
         JOIN borrowing_requests r ON r.request_id=ri.request_id
        WHERE ri.request_id=$1 AND ri.request_item_id=$2 FOR UPDATE OF ri`,
      [id, requestItemId])).rows[0];
    if (!line) throw notFound('Request item not found.');

    await db.query(
      `UPDATE borrowing_request_items
          SET pickup_location=$1, return_location=$2, office_hours=$3, location_notes=$4
        WHERE request_item_id=$5`,
      [pickupLocation, returnLocation, officeHours, locationNotes, requestItemId]);

    await audit(db, req, 'request.location_update', 'borrowing_request_item', requestItemId, {
      request_id: id, equipment: line.equipment_name,
      before: { pickup: line.pickup_location, return: line.return_location, hours: line.office_hours, notes: line.location_notes },
      after: { pickup: pickupLocation, return: returnLocation, hours: officeHours, notes: locationNotes },
    });
    await notify(db, {
      userId: line.borrower_id,
      type: 'location_update',
      requestId: id,
      transactionId: tx.transaction_id,
      title: 'Pickup or return location updated',
      message: `${pickupLocation ? `Pick up ${line.equipment_name} at ${pickupLocation}.` : `Pickup location for ${line.equipment_name} is to be announced.`} Return to ${returnLocation || 'Location to be announced, contact the admin.'}${officeHours ? ` Hours: ${officeHours}.` : ''}`,
      link: `/borrowings?tab=active&transaction=${tx.transaction_id}`,
    });
  });
  res.json({ message: 'Location updated.' });
}));

router.post('/:id/prepare-release', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  await withTransaction(async (db) => {
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (!['approved', 'partially_approved'].includes(r.request_status)) throw conflict('Only requests with approved equipment can be prepared for release.');
    if (r.release_prepared_at) throw conflict('This request is already marked ready for release.');
    const decisions = await getRequestItemDecisionCounts(db, id);
    if (decisions.pending_count || !decisions.approved_count) {
      throw conflict('Every requested equipment item must be approved or rejected before preparation.');
    }
    await db.query(`UPDATE borrowing_requests SET release_prepared_by = $1, release_prepared_at = now() WHERE request_id = $2`, [req.user.id, id]);
    await notify(db, { userId: r.borrower_id, type: 'ready_for_release', requestId: id, title: 'Equipment ready for release',
      message: `${r.request_code}: the approved equipment is prepared and ready for release.`,
      link: `/borrowings?tab=requests&request=${id}` });
    await audit(db, req, 'request.prepare_release', 'borrowing_request', id, { code: r.request_code });
  });
  res.json({ message: 'Approved equipment is prepared and ready for release.' });
}));

// ---- Step 4b: BORROWER uploads before-borrowing photos ----------------------------------------------------------------------------
router.post('/:id/before-photos', borrowerOnly, requireApprovedAccount, uploadDocumentation, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const groups = groupDocumentationFiles(req.files);
  const saved = [];
  try {
    await withTransaction(async (db) => {
      const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 AND borrower_id = $2 FOR UPDATE`, [id, req.user.id])).rows[0];
      if (!r) throw notFound('Request not found.');
      if (r.request_status !== 'released') {
        throw new HttpError(400, 'You can upload before-borrowing photos after the equipment is released to you.');
      }
      const transaction = (await db.query(
        `SELECT transaction_id FROM borrowing_transactions WHERE request_id = $1`, [id])).rows[0];
      if (!transaction) throw new HttpError(400, 'You can upload before-borrowing photos after the equipment is released to you.');

      const items = (await db.query(
        `SELECT ri.request_item_id, e.equipment_name, e.equipment_code, sum(ti.quantity_released)::int AS quantity,
                latest.status AS review_status
           FROM borrowing_request_items ri
           JOIN borrowing_transaction_items ti ON ti.request_item_id = ri.request_item_id AND ti.transaction_id = $2
           JOIN equipment e ON e.equipment_id = ri.equipment_id
           LEFT JOIN LATERAL (
             SELECT br.status
               FROM before_photo_reviews br
               JOIN photo_submissions s ON s.submission_id = br.submission_id AND s.stage = 'before'
              WHERE s.request_id = ri.request_id AND br.request_item_id = ri.request_item_id
              ORDER BY s.submitted_at DESC, s.submission_id DESC
              LIMIT 1
           ) latest ON true
          WHERE ri.request_id = $1 AND ri.item_status = 'approved'
          GROUP BY ri.request_item_id, e.equipment_name, e.equipment_code, latest.status
         HAVING sum(ti.quantity_released) > 0
          ORDER BY ri.request_item_id`, [id, transaction.transaction_id])).rows;
      const byId = new Map(items.map((item) => [item.request_item_id, item]));
      const v = new Validator();
      if (!toBool(req.body?.condition_confirmed)) v.fail('condition_confirmed', 'Please confirm that the photos show the actual condition of the equipment.');
      const remarks = v.string(req.body || {}, 'borrower_remarks', { label: 'Remarks', required: false, max: 1000 });
      if (!groups.size) v.fail('photos', 'Add at least one photo for an equipment item.');
      for (const gid of groups.keys()) {
        if (!byId.has(gid)) v.fail('photos', 'A photo was attached to equipment that is not part of this request.');
      }
      v.assert();
      for (const gid of groups.keys()) {
        const item = byId.get(gid);
        if (item.review_status === 'pending' || item.review_status === 'verified') {
          throw conflict(`${item.equipment_name} already has before-borrowing photos.`);
        }
      }

      const sub = await db.query(
        `INSERT INTO photo_submissions (request_id, transaction_id, stage, submitted_by, condition_confirmed, borrower_remarks)
         VALUES ($1,$2,'before',$3,true,$4) RETURNING submission_id`, [id, transaction.transaction_id, req.user.id, remarks]);
      for (const [itemId, files] of groups) {
        const item = byId.get(itemId);
        for (const f of files) {
          const img = await saveImage(f, 'documentation'); saved.push(img);
          await db.query(
            `INSERT INTO equipment_photos (submission_id, request_item_id, file_path, original_filename, mime_type, file_size_bytes, uploaded_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`, [sub.rows[0].submission_id, itemId, img.file_path, img.original_filename, img.mime_type, img.file_size_bytes, req.user.id]);
        }
        await db.query(
          `INSERT INTO before_photo_reviews (submission_id, request_item_id, status)
           VALUES ($1,$2,'pending')`, [sub.rows[0].submission_id, itemId]);
      }
      const submittedItems = Array.from(groups.keys(), (itemId) => {
        const item = byId.get(itemId);
        return `${item.equipment_name} (quantity: ${item.quantity})`;
      });
      await notifyAdmins(db, { type: 'photos_submitted', requestId: id, title: 'Before-borrowing photos submitted',
        message: `${r.request_code}: the borrower uploaded before-borrowing photos for released equipment: ${submittedItems.join(', ')}.`,
        link: `/admin/borrowing?tab=requests&request=${id}` });
    });
  } catch (err) {
    await removeFiles(saved.map((s) => s.file_path)); // a failed submission leaves no orphaned files
    throw err;
  }
  res.status(201).json({ message: 'Before-borrowing photos submitted.' });
}));

// ---- Step 4c: Admin verifies (or sends back) the before-borrowing photos ------------------------------------------------------------
router.post('/:id/verify-before', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const v = new Validator();
  const action = v.oneOf(req.body || {}, 'action', ['verify', 'reject'], { label: 'Action' });
  const requestItemId = v.int(req.body || {}, 'request_item_id', { label: 'Equipment item' });
  const remarks = v.string(req.body || {}, 'remarks', { label: 'Remarks', required: action === 'reject', max: 1000 });
  v.assert();
  await withTransaction(async (db) => {
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (!['approved', 'partially_approved'].includes(r.request_status)) {
      throw conflict('Only approved equipment items can have before-borrowing photos verified.');
    }
    const review = (await db.query(
      `SELECT br.submission_id, br.status, e.equipment_name, ri.quantity_requested AS quantity
         FROM before_photo_reviews br
         JOIN photo_submissions s ON s.submission_id = br.submission_id AND s.stage = 'before'
         JOIN borrowing_request_items ri ON ri.request_item_id = br.request_item_id
         JOIN equipment e ON e.equipment_id = ri.equipment_id
        WHERE s.request_id = $1 AND br.request_item_id = $2 AND ri.item_status = 'approved'
        ORDER BY s.submitted_at DESC, s.submission_id DESC
        LIMIT 1 FOR UPDATE OF br`, [id, requestItemId])).rows[0];
    if (!review || review.status !== 'pending') throw conflict('This equipment item has no photos waiting for verification.');
    const nextStatus = action === 'verify' ? 'verified' : 'rejected';
    await db.query(
      `UPDATE before_photo_reviews SET status = $1, reviewed_by = $2, reviewed_at = now(), admin_remarks = $3
        WHERE submission_id = $4 AND request_item_id = $5`,
      [nextStatus, req.user.id, remarks, review.submission_id, requestItemId]);

    const submissionState = (await db.query(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending_count,
              count(*) FILTER (WHERE status = 'rejected')::int AS rejected_count
         FROM before_photo_reviews WHERE submission_id = $1`, [review.submission_id])).rows[0];
    const batchStatus = submissionState.pending_count ? 'pending' : submissionState.rejected_count ? 'rejected' : 'verified';
    await db.query(
      `UPDATE photo_submissions
          SET status = $1,
              verified_by = CASE WHEN $1::text = 'pending' THEN NULL::bigint ELSE $2::bigint END,
              verified_at = CASE WHEN $1::text = 'pending' THEN NULL::timestamptz ELSE now() END,
              admin_remarks = CASE WHEN $1::text = 'pending' THEN NULL::varchar ELSE $3::varchar END
        WHERE submission_id = $4`,
      [batchStatus, req.user.id, remarks, review.submission_id]);
    const itemLabel = `${review.equipment_name} (quantity: ${review.quantity})`;
    await notify(db, { userId: r.borrower_id, type: 'photos_submitted', requestId: id,
      title: action === 'verify' ? 'Equipment photos verified' : 'Equipment photos need to be resubmitted',
      message: action === 'verify'
        ? `${r.request_code}: before-borrowing photos for ${itemLabel} were verified.`
        : `${r.request_code}: please resubmit before-borrowing photos for ${itemLabel}. Admin remarks: ${remarks}`,
      link: `/borrowings?tab=requests&request=${id}` });
    await audit(db, req, action === 'verify' ? 'photos.verify_before' : 'photos.reject_before', 'photo_submission', review.submission_id,
      { request: r.request_code, request_item_id: requestItemId, equipment: review.equipment_name, action, remarks });
  });
  res.json({ message: action === 'verify' ? 'Equipment item photos verified.' : 'Equipment item photos sent back to the borrower.' });
}));

// ---- Step 4d: Admin records the ACTUAL release ----------------------------------------------------------------------------------------
router.post('/:id/release', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const b = req.body || {};
  const v = new Validator();
  const dueDate = v.date(b, 'due_date', { label: 'Due date' });
  const remarks = v.string(b, 'release_remarks', { label: 'Release remarks', required: false, max: 1000 });
  let releaseAt = null;
  if (b.release_date) {
    releaseAt = new Date(b.release_date);
    if (Number.isNaN(releaseAt.getTime())) v.fail('release_date', 'Enter a valid release date and time.');
    else if (releaseAt.getTime() > Date.now() + 5 * 60 * 1000) v.fail('release_date', 'The release date cannot be in the future.');
  }
  if (!Array.isArray(b.items) || !b.items.length) v.fail('items', 'Confirm the equipment and quantities to release.');
  v.assert();

  const out = await withTransaction(async (db) => {
    // 1. Lock the request: concurrent/duplicate release attempts queue here and the loser sees status "released".
    const r = (await db.query(`SELECT * FROM borrowing_requests WHERE request_id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw notFound('Request not found.');
    if (r.request_status === 'released') throw conflict('This request has already been released.');
    const decisions = await getRequestItemDecisionCounts(db, id);
    if (decisions.rejected_count && !decisions.approved_count && !decisions.pending_count) {
      throw new HttpError(400, 'This request cannot be released because all items were rejected.');
    }
    if (!['approved', 'partially_approved'].includes(r.request_status)) throw conflict('Only requests with approved equipment can be released.');
    if (decisions.pending_count || !decisions.approved_count) {
      throw conflict('Every requested equipment item must be approved or rejected before release.');
    }

    // 2. Lock the equipment rows in a fixed order (prevents deadlocks and stock overdraw).
    const lines = (await db.query(
      `SELECT ri.request_item_id, ri.quantity_requested, e.equipment_id, e.equipment_name, e.tracking_method,
              e.available_quantity, e.is_active, e.condition_status,
              c.category_name,
              COALESCE(NULLIF(btrim(e.pickup_location_override), ''), NULLIF(btrim(c.pickup_location), ''), '') AS pickup_location,
              COALESCE(NULLIF(btrim(e.return_location_override), ''), NULLIF(btrim(c.return_location), ''), '') AS return_location,
              COALESCE(c.office_hours, '') AS office_hours, COALESCE(c.location_notes, '') AS location_notes
         FROM borrowing_request_items ri JOIN equipment e ON e.equipment_id = ri.equipment_id
         JOIN equipment_categories c ON c.category_id = e.category_id
        WHERE ri.request_id = $1 AND ri.item_status = 'approved'
        ORDER BY e.equipment_id FOR UPDATE OF e`, [id])).rows;

    const input = new Map((b.items || []).map((i) => [Number(i.request_item_id), i]));
    const approvedItemIds = new Set(lines.map((line) => line.request_item_id));
    const errors = [];
    const plan = [];
    const locationValue = (value, current, label, max) => {
      if (value === undefined) return current;
      if (typeof value !== 'string') {
        errors.push(`${label} must be text.`);
        return current;
      }
      const trimmed = value.trim();
      if (trimmed.length > max) {
        errors.push(`${label} must be at most ${max} characters.`);
        return current;
      }
      return trimmed;
    };
    if ([...input.keys()].some((requestItemId) => !approvedItemIds.has(requestItemId))) {
      throw new HttpError(422, 'Only approved equipment items can be released.', { items: 'Only approved equipment items can be released.' });
    }
    for (const line of lines) {
      const given = input.get(line.request_item_id) || {};
      const originalLocations = {
        pickup: line.pickup_location,
        return: line.return_location,
        hours: line.office_hours,
        notes: line.location_notes,
      };
      line.pickup_location = locationValue(given.pickup_location, line.pickup_location, `${line.equipment_name} pickup location`, 150);
      line.return_location = locationValue(given.return_location, line.return_location, `${line.equipment_name} return location`, 150);
      line.office_hours = locationValue(given.office_hours, line.office_hours, `${line.equipment_name} office hours`, 100);
      line.location_notes = locationValue(given.location_notes, line.location_notes, `${line.equipment_name} location notes`, 4000);
      const qty = given.quantity === undefined || given.quantity === '' ? 0 : Number(given.quantity);
      if (!Number.isInteger(qty) || qty < 0 || qty > line.quantity_requested) { errors.push(`${line.equipment_name}: quantity must be between 0 and ${line.quantity_requested}.`); continue; }
      if (qty === 0) continue;
      if (!line.is_active) { errors.push(`${line.equipment_name} has been deactivated.`); continue; }
      const explicit = CONDITIONS.includes(given.condition) ? given.condition : null; // Admin's checked condition, if entered
      if (line.tracking_method === 'quantity') {
        if (qty > line.available_quantity) { errors.push(`${line.equipment_name}: only ${line.available_quantity} available.`); continue; }
        plan.push({ line, originalLocations, qty, condition: explicit || line.condition_status, units: [] });
      } else {
        const ids = [...new Set((given.unit_ids || []).map(Number))];
        if (ids.length !== qty) { errors.push(`${line.equipment_name}: select exactly ${qty} unit(s) (asset tags).`); continue; }
        const units = (await db.query(
          `SELECT unit_id, asset_tag, unit_status, unit_condition, equipment_id FROM equipment_units
            WHERE unit_id = ANY($1::bigint[]) ORDER BY unit_id FOR UPDATE`, [ids])).rows;
        const bad = units.length !== ids.length || units.some((u) => u.equipment_id !== line.equipment_id || u.unit_status !== 'available');
        if (bad) { errors.push(`${line.equipment_name}: one or more selected units are not available.`); continue; }
        plan.push({ line, originalLocations, qty, condition: explicit, units });
      }
    }
    if (errors.length) throw new HttpError(422, errors.join(' '), { items: errors.join(' ') });
    if (!plan.length) throw new HttpError(422, 'Release at least one item.', { items: 'Release at least one item.' });

    // 3. Validate dates in SQL so the time zone logic stays in one place.
    const times = (await db.query(`SELECT COALESCE($1::timestamptz, now()) AS rel, ${endOfDay('$2')} AS due`, [releaseAt ? releaseAt.toISOString() : null, dueDate])).rows[0];
    if (times.due < times.rel) throw new HttpError(422, 'The due date cannot be before the release date.', { due_date: 'The due date cannot be before the release date.' });

    // 4. Create the transaction, its items, and update inventory.
    const code = await nextCode(db, 'TXN', 'transaction_code_seq');
    const tx = (await db.query(
      `INSERT INTO borrowing_transactions (transaction_code, request_id, released_by, release_date, due_date, release_remarks)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING transaction_id`, [code, id, req.user.id, times.rel, times.due, remarks])).rows[0];
    for (const p of plan) {
      await db.query(
        `UPDATE borrowing_request_items
            SET pickup_location=$1, return_location=$2, office_hours=$3, location_notes=$4
          WHERE request_item_id=$5`,
        [p.line.pickup_location, p.line.return_location, p.line.office_hours, p.line.location_notes, p.line.request_item_id]);
      if (p.line.tracking_method === 'quantity') {
        await db.query(`INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, quantity_released, condition_at_release) VALUES ($1,$2,$3,$4)`,
          [tx.transaction_id, p.line.request_item_id, p.qty, p.condition]);
        await db.query(`UPDATE equipment SET available_quantity = available_quantity - $1 WHERE equipment_id = $2`, [p.qty, p.line.equipment_id]);
      } else {
        for (const u of p.units) {
          await db.query(`INSERT INTO borrowing_transaction_items (transaction_id, request_item_id, unit_id, quantity_released, condition_at_release) VALUES ($1,$2,$3,1,$4)`,
            [tx.transaction_id, p.line.request_item_id, u.unit_id, p.condition || u.unit_condition]);
        }
        await db.query(`UPDATE equipment_units SET unit_status = 'borrowed' WHERE unit_id = ANY($1::bigint[])`, [p.units.map((u) => u.unit_id)]);
        await db.query(`SELECT sync_equipment_quantities($1)`, [p.line.equipment_id]);
      }
    }
    await db.query(`UPDATE borrowing_requests SET request_status = 'released' WHERE request_id = $1`, [id]);
    await db.query(`UPDATE photo_submissions SET transaction_id = $1 WHERE request_id = $2 AND stage = 'before'`, [tx.transaction_id, id]);
    const releasedItems = plan.map((p) => `${p.line.equipment_name} (${p.qty})`).join(', ');
    const locationSummary = plan.map((p) => `${p.line.equipment_name}: pick up at ${p.line.pickup_location || 'Location to be announced, contact the admin'}, return to ${p.line.return_location || 'Location to be announced, contact the admin'}${p.line.office_hours ? `, ${p.line.office_hours}` : ''}`).join('; ');
    await notify(db, { userId: r.borrower_id, type: 'release', requestId: id, transactionId: tx.transaction_id, title: 'Request released',
      message: `${r.request_code}: released ${releasedItems} (${code}). Pickup and return: ${locationSummary}. Please return the released equipment by the due date.`,
      link: `/borrowings?tab=active&transaction=${tx.transaction_id}` });
    await audit(db, req, 'transaction.release', 'borrowing_transaction', tx.transaction_id, {
      transaction: code, request: r.request_code, due: times.due,
      items: plan.map((p) => ({ equipment: p.line.equipment_name, category: p.line.category_name, quantity: p.qty,
        pickup_location: p.line.pickup_location, return_location: p.line.return_location,
        office_hours: p.line.office_hours, location_notes: p.line.location_notes,
        location_before: p.originalLocations,
        location_after: { pickup: p.line.pickup_location, return: p.line.return_location, hours: p.line.office_hours, notes: p.line.location_notes },
        units: p.units.map((u) => u.asset_tag) })) });
    return { transaction_id: tx.transaction_id, transaction_code: code };
  });
  res.status(201).json({ message: 'Equipment released and inventory updated.', data: out });
}));


export default router;
