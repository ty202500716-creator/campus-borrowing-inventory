import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { authenticate, adminOnly, borrowerOnly, isAdmin, requireApprovedAccount } from '../middleware/auth.js';
import { groupDocumentationFiles, uploadDocumentation } from '../middleware/upload.js';
import { asyncHandler, conflict, HttpError, notFound } from '../utils/httpError.js';
import { Validator } from '../utils/validate.js';
import { Where, isoDate, likeTerm, orderBy, pageResult, parsePaging } from '../utils/query.js';
import { USER_JOINS, borrowingDisplayStatusSql, fmtDate, fullName, localDate } from '../utils/sql.js';
import { audit } from '../utils/audit.js';
import { notify, notifyAdmins } from '../utils/notify.js';
import { removeFiles, saveImage } from '../utils/images.js';
import { getBeforeReviews, getSubmissions } from '../utils/photos.js';

const router = Router();
router.use(authenticate);

const DISPLAY_STATUS_SQL = borrowingDisplayStatusSql({ decisionsAlias: null });
const OVERDUE_REMINDER_ACTION = 'transaction.overdue_reminder';

const SELECT = `
  SELECT t.transaction_id, t.transaction_code, t.request_id, r.request_code, t.release_date, t.due_date,
         t.transaction_status, t.release_remarks,
         ${DISPLAY_STATUS_SQL} AS display_status,
         s.released_qty, s.returned_qty, s.outstanding_qty, s.is_overdue, s.days_overdue,
         u.user_id AS borrower_id, ${fullName('u')} AS borrower_name, u.email AS borrower_email, u.phone_number AS borrower_phone,
         ro.role_name AS borrower_role, COALESCE(sp.student_number, tp.staff_number) AS borrower_id_number,
         col.college_name AS borrower_college, COALESCE(pr.program_name, tp.department) AS borrower_program,
         ${fullName('rb')} AS released_by_name,
         EXISTS (SELECT 1 FROM photo_submissions ps WHERE ps.transaction_id = t.transaction_id
                  AND ps.stage = 'after' AND ps.status = 'pending') AS has_pending_return_docs,
         (SELECT json_agg(x ORDER BY x.equipment_name) FROM (
             SELECT ri.request_item_id, e.equipment_id, e.equipment_name, e.equipment_code, e.image_path,
                    c.category_name,
                    COALESCE(NULLIF(btrim(ri.pickup_location), ''), NULLIF(btrim(e.pickup_location_override), ''), NULLIF(btrim(c.pickup_location), ''), 'Location to be announced, contact the admin.') AS pickup_location,
                    COALESCE(NULLIF(btrim(ri.return_location), ''), NULLIF(btrim(e.return_location_override), ''), NULLIF(btrim(c.return_location), ''), 'Location to be announced, contact the admin.') AS return_location,
                    COALESCE(NULLIF(btrim(ri.office_hours), ''), c.office_hours) AS office_hours,
                    COALESCE(NULLIF(btrim(ri.location_notes), ''), c.location_notes) AS location_notes,
                    sum(ti.quantity_released)::int AS released, sum(ti.quantity_returned)::int AS returned,
                    sum(ti.quantity_released - ti.quantity_returned)::int AS outstanding
               FROM borrowing_transaction_items ti
               JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
               JOIN equipment e ON e.equipment_id = ri.equipment_id
               JOIN equipment_categories c ON c.category_id = e.category_id
              WHERE ti.transaction_id = t.transaction_id
              GROUP BY ri.request_item_id, e.equipment_id, e.equipment_name, e.equipment_code, e.image_path,
                       c.category_name, ri.pickup_location, ri.return_location, ri.office_hours, ri.location_notes,
                       e.pickup_location_override, e.return_location_override, c.pickup_location, c.return_location,
                       c.office_hours, c.location_notes) x) AS items`;

const FROM = `
  FROM borrowing_transactions t
  JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
  JOIN borrowing_requests r ON r.request_id = t.request_id
  JOIN users u ON u.user_id = r.borrower_id ${USER_JOINS}
  JOIN users rb ON rb.user_id = t.released_by`;

const SORTS = {
  due_date: 't.due_date ASC',
  newest: 't.release_date DESC',
  oldest: 't.release_date ASC',
  most_overdue: 's.days_overdue DESC, t.due_date ASC',
  borrower: 'lower(u.last_name), lower(u.first_name)',
  outstanding: 's.outstanding_qty DESC',
};

router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const paging = parsePaging(q);
  const admin = isAdmin(req);
  const w = new Where();
  if (!admin) w.add('r.borrower_id = ?', req.user.id);
  else w.add('u.is_archived = false');

  if (q.view === 'active') w.add('s.outstanding_qty > 0');
  else if (q.view === 'history') w.add('s.outstanding_qty = 0');
  if (q.overdue === '1') w.add('s.is_overdue');
  if (['cancelled', 'rejected', 'pending', 'ready_to_release', 'returned', 'awaiting_admin_check', 'partially_returned', 'overdue', 'borrowed'].includes(q.status)) {
    w.add(`${DISPLAY_STATUS_SQL} = ?`, q.status);
  }
  if (q.pending_docs === '1') w.add(`EXISTS (SELECT 1 FROM photo_submissions ps WHERE ps.transaction_id = t.transaction_id AND ps.stage = 'after' AND ps.status = 'pending')`);
  if (Number(q.equipment_id)) w.add(`EXISTS (SELECT 1 FROM v_transaction_item_details d WHERE d.transaction_id = t.transaction_id AND d.equipment_id = ?)`, Number(q.equipment_id));
  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(t.transaction_code ILIKE ? OR r.request_code ILIKE ?
            OR EXISTS (SELECT 1 FROM v_transaction_item_details d JOIN equipment e ON e.equipment_id = d.equipment_id
                        WHERE d.transaction_id = t.transaction_id AND (e.equipment_name ILIKE ? OR e.equipment_code ILIKE ?))
            ${admin ? `OR (u.first_name || ' ' || u.last_name) ILIKE ? OR (u.last_name || ' ' || u.first_name) ILIKE ?
                       OR sp.student_number ILIKE ? OR tp.staff_number ILIKE ?` : ''})`,
    ...(admin ? [t, t, t, t, t, t, t, t] : [t, t, t, t]));
  }
  if (isoDate(q.release_from)) w.add(`${localDate('t.release_date')} >= ?`, q.release_from);
  if (isoDate(q.release_to)) w.add(`${localDate('t.release_date')} <= ?`, q.release_to);
  if (isoDate(q.due_from)) w.add(`${localDate('t.due_date')} >= ?`, q.due_from);
  if (isoDate(q.due_to)) w.add(`${localDate('t.due_date')} <= ?`, q.due_to);
  if (admin) {
    if (Number(q.college_id)) w.add('col.college_id = ?', Number(q.college_id));
    if (Number(q.program_id)) w.add('pr.program_id = ?', Number(q.program_id));
    if (q.department) w.add('tp.department = ?', String(q.department));
  }

  const count = await query(`SELECT count(*)::int AS n ${FROM} ${w.toSql()}`, w.params);
  const sort = orderBy(q.sort, SORTS, q.view === 'history' ? 'newest' : 'due_date');
  const { rows } = await query(
    `${SELECT} ${FROM} ${w.toSql()} ORDER BY ${sort}, t.transaction_id DESC LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const own = isAdmin(req) ? 'AND u.is_archived = false' : 'AND r.borrower_id = $2';
  const { rows } = await query(`${SELECT} ${FROM} WHERE t.transaction_id = $1 ${own}`, isAdmin(req) ? [id] : [id, req.user.id]);
  const tx = rows[0];
  if (!tx) throw notFound('Transaction not found.');

  const reminder = await query(
    `SELECT created_at FROM audit_logs
      WHERE action = $1 AND entity_type = 'borrowing_transaction' AND entity_id = $2
      ORDER BY created_at DESC, audit_id DESC LIMIT 1`,
    [OVERDUE_REMINDER_ACTION, id],
  );
  tx.last_reminder_sent_at = reminder.rows[0]?.created_at || null;

  tx.lines = (await query(
    `SELECT ti.transaction_item_id, ti.request_item_id, e.equipment_id, e.equipment_name, e.equipment_code, e.image_path,
            e.tracking_method, un.asset_tag, un.serial_number, ti.quantity_released, ti.quantity_returned,
            ti.quantity_released - ti.quantity_returned AS quantity_outstanding, ti.condition_at_release
       FROM borrowing_transaction_items ti
       JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
       JOIN equipment e ON e.equipment_id = ri.equipment_id
       LEFT JOIN equipment_units un ON un.unit_id = ti.unit_id
      WHERE ti.transaction_id = $1 ORDER BY e.equipment_name, un.asset_tag`, [id])).rows;

  tx.returns = (await query(
    `SELECT er.return_id, er.return_code, er.return_date, er.return_remarks, ${fullName('p')} AS processed_by_name,
            (SELECT json_agg(json_build_object(
                      'equipment_name', e.equipment_name, 'asset_tag', un.asset_tag,
                      'quantity_returned', rit.quantity_returned, 'quantity_unusable', rit.quantity_unusable,
                      'condition_on_return', rit.condition_on_return, 'remarks', rit.return_item_remarks)
                    ORDER BY e.equipment_name, un.asset_tag)
               FROM equipment_return_items rit
               JOIN borrowing_transaction_items ti ON ti.transaction_item_id = rit.transaction_item_id
               JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
               JOIN equipment e ON e.equipment_id = ri.equipment_id
               LEFT JOIN equipment_units un ON un.unit_id = ti.unit_id
              WHERE rit.return_id = er.return_id) AS items
       FROM equipment_returns er JOIN users p ON p.user_id = er.processed_by
      WHERE er.transaction_id = $1 ORDER BY er.return_date DESC`, [id])).rows;

  const submissions = await getSubmissions({ query }, { requestId: tx.request_id });
  const beforeReviews = await getBeforeReviews({ query }, tx.request_id);
  const releasedItems = new Map((tx.items || []).map((item) => [item.request_item_id, item]));
  tx.before_reviews = beforeReviews.filter((item) => releasedItems.has(item.request_item_id))
    .map((item) => ({ ...item, ...releasedItems.get(item.request_item_id) }));
  const beforeWithPhotos = tx.before_reviews.filter((item) => item.photos.length > 0);
  tx.before = beforeWithPhotos.length ? {
    submitted_at: beforeWithPhotos.reduce((latest, item) => item.submitted_at > latest ? item.submitted_at : latest, beforeWithPhotos[0].submitted_at),
    photos: beforeWithPhotos.flatMap((item) => item.photos),
  } : null;
  tx.after = submissions.filter((s) => s.stage === 'after');
  res.json({ data: tx });
}));

router.post('/:id/overdue-reminder', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  await withTransaction(async (db) => {
    const tx = (await db.query(
      `SELECT t.transaction_id, t.transaction_code, t.request_id, t.due_date,
              ${fmtDate('t.due_date')} AS due_date_label,
              r.request_code, r.borrower_id
         FROM borrowing_transactions t
         JOIN borrowing_requests r ON r.request_id = t.request_id
        WHERE t.transaction_id = $1
        FOR UPDATE OF t`,
      [id],
    )).rows[0];
    if (!tx) throw notFound('Borrowing not found.');

    const summary = (await db.query(
      `SELECT is_overdue FROM v_transaction_summary WHERE transaction_id = $1`,
      [id],
    )).rows[0];
    if (!summary?.is_overdue) throw new HttpError(400, 'This borrowing is not overdue.');

    const latest = (await db.query(
      `SELECT created_at, created_at + interval '24 hours' AS next_allowed_at,
              created_at + interval '24 hours' > now() AS cooldown_active
         FROM audit_logs
        WHERE action = $1 AND entity_type = 'borrowing_transaction' AND entity_id = $2
        ORDER BY created_at DESC, audit_id DESC LIMIT 1`,
      [OVERDUE_REMINDER_ACTION, id],
    )).rows[0];
    if (latest?.cooldown_active) {
      throw new HttpError(429, 'An overdue reminder was already sent in the last 24 hours.', {
        next_allowed_at: latest.next_allowed_at,
        last_reminder_sent_at: latest.created_at,
      });
    }

    const { rows: equipment } = await db.query(
      `SELECT e.equipment_name, sum(ti.quantity_released - ti.quantity_returned)::int AS quantity
         FROM borrowing_transaction_items ti
         JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
         JOIN equipment e ON e.equipment_id = ri.equipment_id
        WHERE ti.transaction_id = $1
        GROUP BY e.equipment_name
       HAVING sum(ti.quantity_released - ti.quantity_returned) > 0
        ORDER BY e.equipment_name`,
      [id],
    );
    const equipmentLabel = equipment.map((item) => `${item.equipment_name} ×${item.quantity}`).join(', ');
    await notify(db, {
      userId: tx.borrower_id,
      type: 'overdue',
      title: 'Overdue reminder from the admin',
      message: `Your borrowed ${equipmentLabel} was due ${tx.due_date_label}. Please return it as soon as possible.`,
      requestId: tx.request_id,
      transactionId: id,
      link: `/borrowings?tab=active&transaction=${id}`,
    });
    await audit(db, req, OVERDUE_REMINDER_ACTION, 'borrowing_transaction', id, {
      transaction: tx.transaction_code,
      request: tx.request_code,
      due: tx.due_date_label,
      equipment,
    });
  });

  const { rows } = await query(
    `SELECT created_at FROM audit_logs
      WHERE action = $1 AND entity_type = 'borrowing_transaction' AND entity_id = $2
      ORDER BY created_at DESC, audit_id DESC LIMIT 1`,
    [OVERDUE_REMINDER_ACTION, id],
  );
  res.json({ message: 'Overdue reminder sent.', data: { last_reminder_sent_at: rows[0].created_at } });
}));

// ---- Step 6: BORROWER uploads after-borrowing photos (does NOT complete the return) -------------------------------------------------
router.post('/:id/after-photos', borrowerOnly, requireApprovedAccount, uploadDocumentation, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const groups = groupDocumentationFiles(req.files);
  const saved = [];
  try {
    await withTransaction(async (db) => {
      const t = (await db.query(
        `SELECT t.transaction_id, t.transaction_code, r.request_id, r.borrower_id
           FROM borrowing_transactions t JOIN borrowing_requests r ON r.request_id = t.request_id
          WHERE t.transaction_id = $1 AND r.borrower_id = $2 FOR UPDATE OF t`, [id, req.user.id])).rows[0];
      if (!t) throw notFound('Transaction not found.');
      const lines = (await db.query(
        `SELECT ri.request_item_id, e.equipment_name, sum(ti.quantity_released - ti.quantity_returned)::int AS outstanding,
                EXISTS (SELECT 1 FROM equipment_photos p
                         JOIN photo_submissions ps ON ps.submission_id = p.submission_id
                        WHERE ps.request_id = $2 AND ps.stage = 'before' AND p.request_item_id = ri.request_item_id) AS has_before_photo
           FROM borrowing_transaction_items ti
           JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
           JOIN equipment e ON e.equipment_id = ri.equipment_id
          WHERE ti.transaction_id = $1 GROUP BY ri.request_item_id, e.equipment_name`, [id, t.request_id])).rows;
      const open = lines.filter((l) => l.outstanding > 0);
      if (!open.length) throw conflict('Everything in this transaction has already been returned.');
      const pending = await db.query(`SELECT 1 FROM photo_submissions WHERE transaction_id = $1 AND stage = 'after' AND status = 'pending'`, [id]);
      if (pending.rows[0]) throw conflict('Your return photos are already waiting for Admin verification.');

      const v = new Validator();
      const remarks = v.string(req.body || {}, 'borrower_remarks', { label: 'Remarks', required: false, max: 1000 });
      if (!groups.size) v.fail('photos', 'Select the equipment you are returning and add at least one photo for each.');
      for (const gid of groups.keys()) {
        const line = open.find((l) => l.request_item_id === gid);
        if (!line) v.fail('photos', 'You can only upload return photos for equipment that is still outstanding.');
        else if (!line.has_before_photo) throw new HttpError(400, 'Please upload your before-borrowing photos first.');
      }
      v.assert();

      const sub = await db.query(
        `INSERT INTO photo_submissions (request_id, transaction_id, stage, submitted_by, condition_confirmed, borrower_remarks)
         VALUES ($1,$2,'after',$3,true,$4) RETURNING submission_id`, [t.request_id, id, req.user.id, remarks]);
      for (const [itemId, files] of groups) {
        for (const f of files) {
          const img = await saveImage(f, 'documentation'); saved.push(img);
          await db.query(
            `INSERT INTO equipment_photos (submission_id, request_item_id, file_path, original_filename, mime_type, file_size_bytes, uploaded_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`, [sub.rows[0].submission_id, itemId, img.file_path, img.original_filename, img.mime_type, img.file_size_bytes, req.user.id]);
        }
      }
      await notifyAdmins(db, { type: 'return_submitted', requestId: t.request_id, transactionId: id, title: 'After-borrowing photos submitted',
        message: `${t.transaction_code}: the borrower uploaded return photos and is ready to return the equipment.`, link: `/admin/borrowing?tab=returns&transaction=${id}` });
    });
  } catch (err) {
    await removeFiles(saved.map((s) => s.file_path));
    throw err;
  }
  res.status(201).json({ message: 'Return photos submitted. The return is only complete once the Admin physically checks the equipment and confirms it.' });
}));

export default router;
