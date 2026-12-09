ALTER TABLE borrowing_request_items
    ADD COLUMN item_status text NOT NULL DEFAULT 'pending'
        CHECK (item_status IN ('pending', 'approved', 'rejected')),
    ADD COLUMN item_reviewed_by bigint REFERENCES users(user_id),
    ADD COLUMN item_reviewed_at timestamptz,
    ADD COLUMN item_admin_remarks varchar(1000);

-- Preserve decisions already made at request level without inventing item history.
UPDATE borrowing_request_items ri
   SET item_status = CASE WHEN r.request_status IN ('approved', 'released') THEN 'approved' ELSE 'rejected' END,
       item_reviewed_by = r.reviewed_by,
       item_reviewed_at = r.reviewed_at,
       item_admin_remarks = r.admin_remarks
  FROM borrowing_requests r
 WHERE r.request_id = ri.request_id AND r.request_status IN ('approved', 'released', 'rejected');

ALTER TABLE borrowing_request_items
    ADD CONSTRAINT chk_request_item_review_fields CHECK (
      item_status <> 'pending'
      OR (item_reviewed_by IS NULL AND item_reviewed_at IS NULL)
    );
CREATE INDEX idx_request_items_request_status ON borrowing_request_items (request_id, item_status);

ALTER TABLE borrowing_requests
    DROP CONSTRAINT IF EXISTS borrowing_requests_request_status_check,
    ADD CONSTRAINT chk_borrowing_request_status CHECK (
      request_status IN ('pending', 'partially_approved', 'partially_rejected', 'approved', 'rejected', 'cancelled', 'released')
    );
