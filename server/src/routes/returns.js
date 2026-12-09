import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { adminOnly, authenticate } from '../middleware/auth.js';
import { asyncHandler, conflict, HttpError, notFound } from '../utils/httpError.js';
import { CONDITIONS, Validator } from '../utils/validate.js';
import { Where, isoDate, likeTerm, pageResult, parsePaging } from '../utils/query.js';
import { fullName, localDate, nextCode } from '../utils/sql.js';
import { audit } from '../utils/audit.js';
import { notify } from '../utils/notify.js';

const router = Router();
router.use(authenticate, adminOnly);

// Return history (one row per physical return event)
router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const paging = parsePaging(q);
  const w = new Where().add('b.is_archived = false');
  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(er.return_code ILIKE ? OR t.transaction_code ILIKE ? OR (b.first_name || ' ' || b.last_name) ILIKE ? OR (b.last_name || ' ' || b.first_name) ILIKE ?
            OR EXISTS (SELECT 1 FROM equipment_return_items rit JOIN borrowing_transaction_items ti ON ti.transaction_item_id = rit.transaction_item_id
                         JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id JOIN equipment e ON e.equipment_id = ri.equipment_id
                        WHERE rit.return_id = er.return_id AND (e.equipment_name ILIKE ? OR e.equipment_code ILIKE ?)))`, t, t, t, t, t, t);
  }
  if (isoDate(q.from)) w.add(`${localDate('er.return_date')} >= ?`, q.from);
  if (isoDate(q.to)) w.add(`${localDate('er.return_date')} <= ?`, q.to);
  const from = `FROM equipment_returns er
    JOIN borrowing_transactions t ON t.transaction_id = er.transaction_id
    JOIN borrowing_requests r ON r.request_id = t.request_id
    JOIN users b ON b.user_id = r.borrower_id
    JOIN users p ON p.user_id = er.processed_by ${w.toSql()}`;
  const count = await query(`SELECT count(*)::int AS n ${from}`, w.params);
  const { rows } = await query(
    `SELECT er.return_id, er.return_code, er.return_date, er.return_remarks, t.transaction_id, t.transaction_code,
            ${fullName('b')} AS borrower_name, ${fullName('p')} AS processed_by_name,
            (SELECT sum(quantity_returned)::int FROM equipment_return_items WHERE return_id = er.return_id) AS quantity_returned,
            (SELECT sum(quantity_unusable)::int FROM equipment_return_items WHERE return_id = er.return_id) AS quantity_unusable
       ${from} ORDER BY er.return_date DESC, er.return_id DESC LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

// ---- Step 7: Admin physically checks the equipment and OFFICIALLY confirms the return ----------------------------------------------
router.post('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  const v = new Validator();
  const transactionId = v.int(b, 'transaction_id', { label: 'Transaction' });
  const submissionId = v.int(b, 'submission_id', { label: 'Return photo submission' });
  const remarks = v.string(b, 'return_remarks', { label: 'Remarks', required: false, max: 1000 });
  let returnDate = null;
  if (b.return_date) {
    returnDate = new Date(b.return_date);
    if (Number.isNaN(returnDate.getTime())) v.fail('return_date', 'Enter a valid return date and time.');
    else if (returnDate.getTime() > Date.now() + 5 * 60 * 1000) v.fail('return_date', 'The return date cannot be in the future.');
  }
  if (!Array.isArray(b.items) || !b.items.length) v.fail('items', 'Enter the returned quantity for at least one item.');
  v.assert();

  const out = await withTransaction(async (db) => {
    // Lock the transaction first: two admins (or a double click) cannot process the same return at once.
    const t = (await db.query(
      `SELECT t.*, r.request_id, r.borrower_id, r.request_code FROM borrowing_transactions t
         JOIN borrowing_requests r ON r.request_id = t.request_id WHERE t.transaction_id = $1 FOR UPDATE OF t`, [transactionId])).rows[0];
    if (!t) throw notFound('Transaction not found.');
    if (t.transaction_status === 'returned' || t.transaction_status === 'cancelled') throw conflict('This transaction has no outstanding equipment.');

    const sub = (await db.query(
      `SELECT * FROM photo_submissions WHERE submission_id = $1 AND transaction_id = $2 AND stage = 'after' AND status = 'pending' FOR UPDATE`,
      [submissionId, transactionId])).rows[0];
    if (!sub) throw conflict('The borrower must submit after-borrowing photos before the return can be confirmed.');

    // Lock equipment rows in a fixed order, then the transaction items.
    await db.query(
      `SELECT e.equipment_id FROM equipment e WHERE e.equipment_id IN (
          SELECT ri.equipment_id FROM borrowing_transaction_items ti JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
           WHERE ti.transaction_id = $1) ORDER BY e.equipment_id FOR UPDATE`, [transactionId]);
    const tis = (await db.query(
      `SELECT ti.transaction_item_id, ti.request_item_id, ti.unit_id, ti.quantity_released, ti.quantity_returned,
              e.equipment_id, e.equipment_name, e.tracking_method, un.asset_tag
         FROM borrowing_transaction_items ti
         JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
         JOIN equipment e ON e.equipment_id = ri.equipment_id
         LEFT JOIN equipment_units un ON un.unit_id = ti.unit_id
        WHERE ti.transaction_id = $1 ORDER BY ti.transaction_item_id FOR UPDATE OF ti`, [transactionId])).rows;
    const byId = new Map(tis.map((x) => [x.transaction_item_id, x]));

    const documented = new Set((await db.query(`SELECT DISTINCT request_item_id FROM equipment_photos WHERE submission_id = $1`, [submissionId])).rows.map((r) => r.request_item_id));
    const errors = []; const lines = []; const seen = new Set();
    for (const raw of b.items) {
      const ti = byId.get(Number(raw.transaction_item_id));
      const label = ti ? `${ti.equipment_name}${ti.asset_tag ? ` (${ti.asset_tag})` : ''}` : 'Item';
      if (!ti) { errors.push('One of the items does not belong to this transaction.'); continue; }
      if (seen.has(ti.transaction_item_id)) { errors.push(`${label} appears twice.`); continue; }
      seen.add(ti.transaction_item_id);
      const qty = Number(raw.quantity_returned);
      if (!qty) continue; // nothing returned for this line in this event
      const outstanding = ti.quantity_released - ti.quantity_returned;
      if (!Number.isInteger(qty) || qty < 1) { errors.push(`${label}: enter a valid quantity.`); continue; }
      if (qty > outstanding) { errors.push(`${label}: only ${outstanding} outstanding - cannot return ${qty}.`); continue; }
      const condition = raw.condition_on_return;
      if (!CONDITIONS.includes(condition)) { errors.push(`${label}: select the verified condition.`); continue; }
      let unusable = Number(raw.quantity_unusable || 0);
      if (condition === 'damaged') unusable = qty; // damaged equipment never goes straight back to available stock
      if (!Number.isInteger(unusable) || unusable < 0 || unusable > qty) { errors.push(`${label}: unusable quantity must be between 0 and ${qty}.`); continue; }
      if (!documented.has(ti.request_item_id)) { errors.push(`${label}: the borrower submitted no after-borrowing photo for this equipment.`); continue; }
      lines.push({ ti, qty, unusable, condition, remarks: String(raw.remarks || '').slice(0, 500) || null });
    }
    if (errors.length) throw new HttpError(422, errors.join(' '), { items: errors.join(' ') });
    if (!lines.length) throw new HttpError(422, 'Enter the returned quantity for at least one item.', { items: 'Enter the returned quantity for at least one item.' });

    const code = await nextCode(db, 'RET', 'return_code_seq');
    const ret = (await db.query(
      `INSERT INTO equipment_returns (return_code, transaction_id, processed_by, return_date, return_remarks)
       VALUES ($1,$2,$3,COALESCE($4::timestamptz, now()),$5) RETURNING return_id`,
      [code, transactionId, req.user.id, returnDate ? returnDate.toISOString() : null, remarks])).rows[0];

    let totalRestocked = 0; let totalUnusable = 0;
    for (const l of lines) {
      await db.query(
        `INSERT INTO equipment_return_items (return_id, transaction_item_id, quantity_returned, quantity_unusable, condition_on_return, return_item_remarks)
         VALUES ($1,$2,$3,$4,$5,$6)`, [ret.return_id, l.ti.transaction_item_id, l.qty, l.unusable, l.condition, l.remarks]);
      await db.query(`UPDATE borrowing_transaction_items SET quantity_returned = quantity_returned + $1 WHERE transaction_item_id = $2`, [l.qty, l.ti.transaction_item_id]);
      const restock = l.qty - l.unusable;
      totalRestocked += restock; totalUnusable += l.unusable;
      if (l.ti.tracking_method === 'quantity') {
        if (restock > 0) await db.query(`UPDATE equipment SET available_quantity = available_quantity + $1 WHERE equipment_id = $2`, [restock, l.ti.equipment_id]);
      } else {
        await db.query(`UPDATE equipment_units SET unit_status = $1, unit_condition = $2 WHERE unit_id = $3`,
          [l.unusable > 0 ? 'unavailable' : 'available', l.condition, l.ti.unit_id]);
        await db.query(`SELECT sync_equipment_quantities($1)`, [l.ti.equipment_id]);
      }
    }

    const left = (await db.query(`SELECT COALESCE(sum(quantity_released - quantity_returned),0)::int AS n FROM borrowing_transaction_items WHERE transaction_id = $1`, [transactionId])).rows[0].n;
    await db.query(`UPDATE borrowing_transactions SET transaction_status = $1 WHERE transaction_id = $2`, [left === 0 ? 'returned' : 'partially_returned', transactionId]);
    await db.query(
      `UPDATE photo_submissions SET status = 'verified', verified_by = $1, verified_at = now(), return_id = $2, admin_remarks = $3 WHERE submission_id = $4`,
      [req.user.id, ret.return_id, remarks, submissionId]);

    await notify(db, { userId: t.borrower_id, type: 'return_verified', requestId: t.request_id, transactionId, title: 'Return photos verified',
      message: `${t.transaction_code}: the Admin verified your return photos.`, link: `/borrowings?tab=active&transaction=${transactionId}` });
    await notify(db, { userId: t.borrower_id, type: 'return', requestId: t.request_id, transactionId,
      title: left === 0 ? 'Return completed' : 'Partial return recorded',
      message: left === 0 ? `${t.transaction_code}: all equipment has been returned. Thank you!`
        : `${t.transaction_code}: a partial return was recorded. ${left} item(s) are still outstanding.${totalUnusable ? ` ${totalUnusable} returned item(s) were set aside as unusable.` : ''}`,
      link: `/borrowings?tab=${left === 0 ? 'history' : 'active'}&transaction=${transactionId}` });
    await audit(db, req, 'transaction.return', 'equipment_return', ret.return_id, {
      return: code, transaction: t.transaction_code, outstanding_after: left, restocked: totalRestocked, unusable: totalUnusable,
      items: lines.map((l) => ({ equipment: l.ti.equipment_name, asset_tag: l.ti.asset_tag, returned: l.qty, unusable: l.unusable, condition: l.condition })) });
    return { return_id: ret.return_id, return_code: code, outstanding: left };
  });
  res.status(201).json({ message: out.outstanding === 0 ? 'Return confirmed. The transaction is complete.' : 'Partial return confirmed.', data: out });
}));

// Admin sends the after-borrowing photos back (blurry, wrong item, ...). Nothing in the inventory changes.
router.post('/docs/:submissionId/reject', asyncHandler(async (req, res) => {
  const id = Number(req.params.submissionId) || 0;
  const v = new Validator();
  const remarks = v.string(req.body || {}, 'remarks', { label: 'Remarks', max: 1000 });
  v.assert();
  await withTransaction(async (db) => {
    const s = (await db.query(
      `SELECT s.*, t.transaction_code, r.borrower_id FROM photo_submissions s
         JOIN borrowing_transactions t ON t.transaction_id = s.transaction_id
         JOIN borrowing_requests r ON r.request_id = s.request_id
        WHERE s.submission_id = $1 AND s.stage = 'after' FOR UPDATE OF s`, [id])).rows[0];
    if (!s) throw notFound('Submission not found.');
    if (s.status !== 'pending') throw conflict(`These photos were already ${s.status}.`);
    await db.query(`UPDATE photo_submissions SET status='rejected', verified_by=$1, verified_at=now(), admin_remarks=$2 WHERE submission_id=$3`, [req.user.id, remarks, id]);
    await notify(db, { userId: s.borrower_id, type: 'return_verified', requestId: s.request_id, transactionId: s.transaction_id,
      title: 'Return photos need to be resubmitted', message: `${s.transaction_code}: please upload new photos. Admin remarks: ${remarks}`, link: `/borrowings?tab=active&transaction=${s.transaction_id}` });
    await audit(db, req, 'photos.reject_after', 'photo_submission', id, { transaction: s.transaction_code, remarks });
  });
  res.json({ message: 'Photos sent back to the borrower.' });
}));

export default router;
