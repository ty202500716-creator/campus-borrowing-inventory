import { fullName } from './sql.js';

/**
 * Returns photo submissions (with their photos) for a request or transaction.
 * Photo URLs point at the authenticated /api/photos/:id endpoint - files are never served statically.
 */
export async function getSubmissions(db, { requestId, transactionId }) {
  const where = requestId ? 's.request_id = $1' : 's.transaction_id = $1';
  const { rows } = await db.query(
    `SELECT s.submission_id, s.request_id, s.transaction_id, s.return_id, s.stage, s.status,
            s.submitted_at, s.condition_confirmed, s.borrower_remarks,
            s.verified_at, s.admin_remarks,
            ${fullName('sb')} AS submitted_by_name,
            ${fullName('vb')} AS verified_by_name,
            COALESCE((
              SELECT json_agg(json_build_object(
                       'request_item_id', br.request_item_id, 'equipment_name', e.equipment_name,
                       'equipment_code', e.equipment_code, 'quantity', ri.quantity_requested,
                       'status', br.status, 'reviewed_at', br.reviewed_at,
                       'verified_by_name', ${fullName('rv')}, 'admin_remarks', br.admin_remarks)
                     ORDER BY br.request_item_id)
                FROM before_photo_reviews br
                JOIN borrowing_request_items ri ON ri.request_item_id = br.request_item_id
                JOIN equipment e ON e.equipment_id = ri.equipment_id
                LEFT JOIN users rv ON rv.user_id = br.reviewed_by
               WHERE br.submission_id = s.submission_id), '[]'::json) AS item_reviews,
            COALESCE((
              SELECT json_agg(json_build_object(
                       'photo_id', p.photo_id, 'request_item_id', p.request_item_id,
                       'equipment_name', e.equipment_name, 'equipment_code', e.equipment_code,
                       'uploaded_at', p.uploaded_at, 'url', '/api/photos/' || p.photo_id)
                     ORDER BY p.request_item_id, p.photo_id)
                FROM equipment_photos p
                JOIN borrowing_request_items ri ON ri.request_item_id = p.request_item_id
                JOIN equipment e ON e.equipment_id = ri.equipment_id
               WHERE p.submission_id = s.submission_id), '[]'::json) AS photos
       FROM photo_submissions s
       JOIN users sb ON sb.user_id = s.submitted_by
       LEFT JOIN users vb ON vb.user_id = s.verified_by
      WHERE ${where}
      ORDER BY s.submitted_at DESC, s.submission_id DESC`,
    [requestId || transactionId],
  );
  return rows;
}

/** Returns the latest before-photo review and photos for every request equipment line. */
export async function getBeforeReviews(db, requestId) {
  const { rows } = await db.query(
    `SELECT ri.request_item_id, ri.quantity_requested AS quantity,
            e.equipment_name, e.equipment_code, e.image_path, e.tracking_method,
            latest.submission_id, latest.status, latest.submitted_at, latest.submitted_by_name,
            latest.borrower_remarks, latest.reviewed_at, latest.verified_by_name, latest.admin_remarks,
            COALESCE((
              SELECT json_agg(json_build_object(
                       'photo_id', p.photo_id, 'request_item_id', p.request_item_id, 'equipment_name', e.equipment_name,
                       'uploaded_at', p.uploaded_at, 'url', '/api/photos/' || p.photo_id)
                     ORDER BY p.photo_id)
                FROM equipment_photos p
               WHERE p.submission_id = latest.submission_id AND p.request_item_id = ri.request_item_id), '[]'::json) AS photos
       FROM borrowing_request_items ri
       JOIN equipment e ON e.equipment_id = ri.equipment_id
       LEFT JOIN LATERAL (
         SELECT s.submission_id, br.status, s.submitted_at, s.borrower_remarks,
                ${fullName('sb')} AS submitted_by_name, br.reviewed_at,
                ${fullName('vb')} AS verified_by_name, br.admin_remarks
           FROM before_photo_reviews br
           JOIN photo_submissions s ON s.submission_id = br.submission_id AND s.stage = 'before'
           JOIN users sb ON sb.user_id = s.submitted_by
           LEFT JOIN users vb ON vb.user_id = br.reviewed_by
          WHERE s.request_id = ri.request_id AND br.request_item_id = ri.request_item_id
          ORDER BY s.submitted_at DESC, s.submission_id DESC
          LIMIT 1
       ) latest ON true
      WHERE ri.request_id = $1 AND ri.item_status = 'approved'
      ORDER BY ri.request_item_id`,
    [requestId],
  );
  return rows;
}
