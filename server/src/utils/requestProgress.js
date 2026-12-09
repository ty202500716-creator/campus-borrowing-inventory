import { fullName } from './sql.js';

const latestAt = (rows, key = 'at') => rows
  .filter((row) => row[key])
  .reduce((latest, row) => !latest || new Date(row[key]) > new Date(latest) ? row[key] : latest, null);

const addActivity = (events, at, action, who) => {
  if (at) events.push({ at, action, who: who || 'Unknown user' });
};

export async function buildRequestProgress(db, request, includeActivity) {
  const { rows: transactionRows } = await db.query(
    `SELECT ${fullName('preparer')} AS release_prepared_by_name,
            t.transaction_id, t.transaction_status, t.release_date, t.due_date,
            t.released_by, ${fullName('released_by_user')} AS released_by_name,
            s.released_qty, s.returned_qty, s.outstanding_qty, s.is_overdue, s.days_overdue,
            COALESCE((
              SELECT string_agg(DISTINCT COALESCE(NULLIF(btrim(ri.pickup_location), ''), NULLIF(btrim(ec.pickup_location), '')), ', ')
              FROM borrowing_transaction_items ti
              JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id
              JOIN equipment e ON e.equipment_id = ri.equipment_id
              JOIN equipment_categories ec ON ec.category_id = e.category_id
              WHERE ti.transaction_id = t.transaction_id
            ), '') AS release_pickup_locations
       FROM borrowing_requests r
       LEFT JOIN users preparer ON preparer.user_id = r.release_prepared_by
       LEFT JOIN borrowing_transactions t ON t.request_id = r.request_id
       LEFT JOIN users released_by_user ON released_by_user.user_id = t.released_by
       LEFT JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
      WHERE r.request_id = $1`,
    [request.request_id],
  );
  const progressRecord = transactionRows[0];
  const transaction = progressRecord?.transaction_id ? progressRecord : null;

  const [{ rows: submissionRows }, { rows: beforeReviewRows }, { rows: returnRows }, { rows: reminderRows }, { rows: locationRows }] = await Promise.all([
    db.query(
      `SELECT s.submission_id, s.return_id, s.stage, s.status, s.submitted_at, s.submitted_by,
              ${fullName('submitted_by_user')} AS submitted_by_name,
              s.verified_at, s.verified_by, ${fullName('verified_by_user')} AS verified_by_name,
              s.admin_remarks
         FROM photo_submissions s
         JOIN users submitted_by_user ON submitted_by_user.user_id = s.submitted_by
         LEFT JOIN users verified_by_user ON verified_by_user.user_id = s.verified_by
        WHERE s.request_id = $1
        ORDER BY s.submitted_at DESC, s.submission_id DESC`,
      [request.request_id],
    ),
    db.query(
      `SELECT br.submission_id, br.request_item_id, br.status, br.reviewed_at, br.reviewed_by,
              ${fullName('reviewer')} AS reviewer_name, br.admin_remarks,
              s.submitted_at, e.equipment_name
         FROM before_photo_reviews br
         JOIN photo_submissions s ON s.submission_id = br.submission_id AND s.stage = 'before'
         JOIN borrowing_request_items ri ON ri.request_item_id = br.request_item_id
         JOIN equipment e ON e.equipment_id = ri.equipment_id
         LEFT JOIN users reviewer ON reviewer.user_id = br.reviewed_by
        WHERE s.request_id = $1
        ORDER BY s.submitted_at DESC, br.submission_id DESC`,
      [request.request_id],
    ),
    transaction
      ? db.query(
        `SELECT er.return_id, er.return_code, er.return_date, er.created_at, er.processed_by,
                ${fullName('processor')} AS processed_by_name,
                COALESCE(sum(ri.quantity_returned), 0)::int AS quantity_returned
           FROM equipment_returns er
           JOIN users processor ON processor.user_id = er.processed_by
           LEFT JOIN equipment_return_items ri ON ri.return_id = er.return_id
          WHERE er.transaction_id = $1
          GROUP BY er.return_id, processor.user_id
          ORDER BY er.created_at DESC, er.return_id DESC`,
        [transaction.transaction_id],
      )
      : Promise.resolve({ rows: [] }),
    includeActivity && transaction
      ? db.query(
        `SELECT a.created_at AS at, ${fullName('reminder_admin')} AS admin_name
           FROM audit_logs a
           LEFT JOIN users reminder_admin ON reminder_admin.user_id = a.user_id
          WHERE a.action = 'transaction.overdue_reminder'
            AND a.entity_type = 'borrowing_transaction' AND a.entity_id = $1
          ORDER BY a.created_at DESC, a.audit_id DESC`,
        [transaction.transaction_id],
      )
      : Promise.resolve({ rows: [] }),
    includeActivity
      ? db.query(
        `SELECT a.created_at AS at, ${fullName('location_admin')} AS admin_name,
                a.details
           FROM audit_logs a
           LEFT JOIN users location_admin ON location_admin.user_id = a.user_id
          WHERE a.action = 'request.location_update'
            AND a.entity_type = 'borrowing_request_item'
            AND a.details->>'request_id' = $1::text
          ORDER BY a.created_at DESC, a.audit_id DESC`,
        [String(request.request_id)],
      )
      : Promise.resolve({ rows: [] }),
  ]);

  const items = request.items || [];
  const totalItems = items.length;
  const pendingCount = items.filter((item) => item.item_status === 'pending').length;
  const approvedCount = items.filter((item) => item.item_status === 'approved').length;
  const rejectedItems = items.filter((item) => item.item_status === 'rejected');
  const reviewed = totalItems > 0 && pendingCount === 0;
  const reviewedAt = reviewed ? request.reviewed_at || latestAt(items, 'item_reviewed_at') : null;
  const lastReviewedItem = items
    .filter((item) => item.item_reviewed_at)
    .reduce((latest, item) => !latest || new Date(item.item_reviewed_at) > new Date(latest.item_reviewed_at) ? item : latest, null);
  const allRejected = totalItems > 0 && rejectedItems.length === totalItems;
  const cancelled = request.display_status === 'cancelled';
  const rejected = request.display_status === 'rejected' || allRejected;

  let releasedItemIds = [];
  if (transaction) {
    const releasedItems = await db.query(
      `SELECT DISTINCT request_item_id
         FROM borrowing_transaction_items
        WHERE transaction_id = $1`,
      [transaction.transaction_id],
    );
    releasedItemIds = releasedItems.rows.map((row) => String(row.request_item_id));
  }

  const latestBeforeReviews = new Map();
  for (const review of beforeReviewRows) {
    const key = String(review.request_item_id);
    if (!latestBeforeReviews.has(key)) latestBeforeReviews.set(key, review);
  }
  const beforeReviews = releasedItemIds.map((id) => latestBeforeReviews.get(id)).filter(Boolean);
  const beforeComplete = releasedItemIds.length > 0
    && beforeReviews.length === releasedItemIds.length
    && beforeReviews.every((review) => review.status !== 'rejected');
  const beforeStarted = beforeReviews.length > 0;
  const beforeRejected = beforeReviews.some((review) => review.status === 'rejected');
  const beforeSubmittedAt = beforeStarted ? latestAt(beforeReviews, 'submitted_at') : null;
  const beforeRejection = beforeReviews.find((review) => review.status === 'rejected');

  const submissions = submissionRows;
  const beforeSubmissions = submissions.filter((submission) => submission.stage === 'before');
  const afterSubmissions = submissions.filter((submission) => submission.stage === 'after');
  const pendingAfter = afterSubmissions.find((submission) => submission.status === 'pending');
  const returnDoneSubmission = afterSubmissions.find((submission) => submission.status !== 'rejected' || submission.return_id);
  const completed = request.display_status === 'returned';
  const partiallyReturned = request.display_status === 'partially_returned';
  const returnSubmitted = Boolean(pendingAfter || returnDoneSubmission || returnRows.length);
  const returnSubmittedAt = pendingAfter?.submitted_at || returnDoneSubmission?.submitted_at
    || latestAt(returnRows, 'created_at');
  const latestAfter = afterSubmissions[0] || null;
  const rejectedAfter = latestAfter?.status === 'rejected' ? latestAfter : null;
  const completedAt = completed ? latestAt(returnRows, 'created_at') : null;
  const partialReturnNote = partiallyReturned && transaction?.outstanding_qty > 0
    ? `${transaction.outstanding_qty} item(s) still outstanding`
    : null;
  const rejectedReason = rejectedItems
    .map((item) => item.item_admin_remarks && `${item.equipment_name}: ${item.item_admin_remarks}`)
    .filter(Boolean)
    .join(' ')
    || request.admin_remarks
    || '';

  const cancellationStep = cancelled
    ? (pendingCount === 0 ? 2 : 1)
    : -1;
  const currentStep = cancelled ? cancellationStep
    : rejected ? 1
      : request.display_status === 'pending' ? 1
        : request.display_status === 'ready_to_release' ? 2
          : completed ? -1
            : request.display_status === 'awaiting_admin_check' || partiallyReturned ? 5
              : transaction && !beforeComplete ? 3
                : transaction && !returnSubmitted ? 4
                  : transaction ? 5 : 1;
  const steps = [
    { key: 'submitted', label: 'Submitted', state: 'done', at: request.requested_date },
    {
      key: 'reviewed',
      label: 'Reviewed',
      state: rejected ? 'rejected' : cancelled && cancellationStep === 1 ? 'cancelled' : reviewed ? 'done' : currentStep === 1 ? 'current' : 'not_reached',
      at: cancelled && cancellationStep === 1 ? request.updated_at : reviewedAt,
      note: rejectedItems.length > 0 && approvedCount > 0
        ? `${rejectedItems.length} item${rejectedItems.length === 1 ? '' : 's'} rejected`
        : null,
    },
    {
      key: 'released',
      label: 'Released',
      state: cancelled && cancellationStep === 2 ? 'cancelled'
        : rejected || cancelled ? 'not_reached'
          : transaction ? 'done' : currentStep === 2 ? 'current' : 'not_reached',
      at: cancelled && cancellationStep === 2 ? request.updated_at : transaction?.release_date || null,
    },
    {
      key: 'before',
      label: 'Before photos',
      state: rejected || cancelled ? 'not_reached'
        : beforeRejected ? 'current'
          : beforeComplete || (beforeStarted && currentStep > 3) ? 'done'
          : request.display_status === 'overdue' && currentStep === 3 ? 'overdue'
            : currentStep === 3 ? 'current' : 'not_reached',
      at: beforeSubmittedAt,
      note: beforeRejected
        ? 'Resubmission required'
        : beforeStarted && beforeReviews.length < releasedItemIds.length
          ? `Photos uploaded for ${beforeReviews.length} of ${releasedItemIds.length} released items`
          : null,
    },
    {
      key: 'returnSubmitted',
      label: 'Return submitted',
      state: rejected || cancelled ? 'not_reached'
        : returnSubmitted ? 'done'
          : request.display_status === 'overdue' && currentStep === 4 ? 'overdue'
            : currentStep === 4 ? 'current' : 'not_reached',
      at: returnSubmittedAt,
      note: rejectedAfter ? 'Resubmission required' : null,
    },
    {
      key: 'completed',
      label: 'Completed',
      state: rejected || cancelled ? 'not_reached' : completed ? 'done' : currentStep === 5 ? 'current' : 'not_reached',
      at: completedAt,
      note: partialReturnNote,
    },
  ];

  if (cancelled) {
    steps[cancellationStep].label = 'Cancelled';
  }
  if (rejected) steps[1].label = 'Rejected';

  let borrowerMessage = '';
  let adminMessage = '';
  if (cancelled) {
    borrowerMessage = 'This request was cancelled.';
    adminMessage = 'This request was cancelled.';
  } else if (rejected) {
    borrowerMessage = `Your request was rejected.${rejectedReason ? ` Reason: ${rejectedReason}` : ''}`;
    adminMessage = 'This request was rejected.';
  } else if (request.display_status === 'pending') {
    borrowerMessage = 'Waiting for the admin to review your request.';
    adminMessage = 'Review the request: approve or reject each item.';
  } else if (request.display_status === 'ready_to_release') {
    borrowerMessage = 'Approved. Pick up the equipment from the admin.';
    adminMessage = 'Next: record the release when the borrower picks up the item.';
  } else if (request.display_status === 'overdue') {
    borrowerMessage = 'Overdue. Return the item and upload return photos now.';
    adminMessage = 'Overdue. Follow up with the borrower.';
  } else if (request.display_status === 'awaiting_admin_check') {
    borrowerMessage = 'Hand the equipment to the admin. The return is complete once they confirm it.';
    adminMessage = 'Next: check the item, compare photos, and verify the return.';
  } else if (completed) {
    borrowerMessage = 'Return complete. You can borrow again.';
    adminMessage = 'Completed. No action needed.';
  } else if (partiallyReturned) {
    borrowerMessage = 'Some items were returned. Return the remaining equipment and upload return photos.';
    adminMessage = 'Some items have been returned. Follow up on the remaining equipment.';
  } else if (transaction && !beforeComplete) {
    borrowerMessage = beforeRejected
      ? `Before photos were rejected. Resubmit photos for the affected items.${beforeRejection?.admin_remarks ? ` Admin remark: ${beforeRejection.admin_remarks}` : ''}`
      : 'Next: upload before-borrowing photos of the items you received.';
    adminMessage = beforeRejected
      ? 'Before-borrowing photos were rejected; waiting for the borrower to resubmit.'
      : 'Waiting for the borrower to upload before photos.';
  } else if (transaction) {
    borrowerMessage = rejectedAfter
      ? `Return photos were rejected. Upload new return photos.${rejectedAfter.admin_remarks ? ` Admin remark: ${rejectedAfter.admin_remarks}` : ''}`
      : 'Upload return photos when you bring the item back.';
    adminMessage = rejectedAfter
      ? 'Return photos were rejected; waiting for the borrower to resubmit.'
      : 'Waiting for the borrower to return the item.';
  }

  const progress = {
    status: request.display_status,
    dueDate: transaction?.due_date || null,
    daysOverdue: transaction?.days_overdue || 0,
    releasedQty: transaction?.released_qty || 0,
    returnedQty: transaction?.returned_qty || 0,
    outstandingQty: transaction?.outstanding_qty || 0,
    rejectedCount: rejectedItems.length,
    message: { borrower: borrowerMessage, admin: adminMessage },
    resolution: includeActivity
      ? cancelled
        ? { type: 'cancelled', at: request.updated_at, by: request.borrower_name }
        : rejected
          ? { type: 'rejected', at: reviewedAt, by: request.reviewed_by_name || lastReviewedItem?.item_reviewed_by_name || 'an admin' }
          : null
      : null,
    rejectionReason: rejectedReason,
    stages: steps,
  };

  if (includeActivity) {
    const events = [];
    addActivity(events, request.requested_date, 'Submitted the request', request.borrower_name);
    for (const item of items) {
      if (item.item_reviewed_at) {
        addActivity(events, item.item_reviewed_at,
          `${item.item_status === 'approved' ? 'Approved' : 'Rejected'} ${item.equipment_name}`,
          item.item_reviewed_by_name);
      }
    }
    addActivity(events, request.release_prepared_at, 'Marked request ready for release', progressRecord?.release_prepared_by_name);
    addActivity(events, transaction?.release_date,
      transaction?.release_pickup_locations
        ? `Recorded the release (Pickup: ${transaction.release_pickup_locations})`
        : 'Recorded the release',
      transaction?.released_by_name);
    for (const submission of beforeSubmissions) {
      addActivity(events, submission.submitted_at, 'Uploaded before-borrowing photos', submission.submitted_by_name);
    }
    for (const review of beforeReviewRows) {
      if (review.reviewed_at) {
        addActivity(events, review.reviewed_at,
          `${review.status === 'verified' ? 'Verified' : 'Rejected'} before photos for ${review.equipment_name}`,
          review.reviewer_name);
      }
    }
    for (const submission of afterSubmissions) {
      addActivity(events, submission.submitted_at, 'Uploaded return photos', submission.submitted_by_name);
      if (submission.status === 'rejected') {
        addActivity(events, submission.verified_at, 'Rejected return photos', submission.verified_by_name);
      }
    }
    for (const returned of returnRows) {
      addActivity(events, returned.created_at,
        `Verified return ${returned.return_code} (${returned.quantity_returned} item(s))`,
        returned.processed_by_name);
    }
    for (const reminder of reminderRows) {
      addActivity(events, reminder.at, 'Sent overdue reminder', reminder.admin_name);
    }
    for (const location of locationRows) {
      const before = location.details?.before?.pickup;
      const after = location.details?.after?.pickup;
      addActivity(events, location.at,
        `Updated pickup location${before || after ? ` from ${before || '—'} to ${after || '—'}` : ''}`,
        location.admin_name);
    }
    if (cancelled) addActivity(events, request.updated_at, 'Cancelled the request', request.borrower_name);
    progress.activity = events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }

  return progress;
}
