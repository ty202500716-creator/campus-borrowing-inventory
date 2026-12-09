-- ============================================================================
-- 002_additions_photos_views.sql
-- Additions required by the project specification that were missing from the
-- original MySQL design:
--   * equipment.brand / equipment.model
--   * "ready for release" marker on requests
--   * borrower-submitted before/after photo documentation
--   * helper function, views used by the API and reports
-- ============================================================================

-- Brand and model ------------------------------------------------------------
ALTER TABLE equipment
    ADD COLUMN brand varchar(100),
    ADD COLUMN model varchar(100);
CREATE INDEX idx_equipment_brand ON equipment (lower(brand));

-- Release preparation: Admin marks an approved request "ready for release",
-- which unlocks the borrower's before-borrowing photo submission.
ALTER TABLE borrowing_requests
    ADD COLUMN release_prepared_by bigint REFERENCES users(user_id),
    ADD COLUMN release_prepared_at timestamptz;

-- Photo documentation ---------------------------------------------------------
-- One submission = one batch of photos uploaded by a borrower, for either:
--   stage 'before' : before borrowing, linked to the request (transaction is
--                    filled in when Admin records the release), or
--   stage 'after'  : before a return is confirmed, linked to the transaction
--                    (return_id is filled in when Admin confirms the return).
CREATE TABLE photo_submissions (
    submission_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id          bigint NOT NULL REFERENCES borrowing_requests(request_id) ON DELETE CASCADE,
    transaction_id      bigint REFERENCES borrowing_transactions(transaction_id),
    return_id           bigint REFERENCES equipment_returns(return_id),
    stage               text NOT NULL CHECK (stage IN ('before','after')),
    submitted_by        bigint NOT NULL REFERENCES users(user_id),
    submitted_at        timestamptz NOT NULL DEFAULT now(),
    condition_confirmed boolean NOT NULL DEFAULT false,
    borrower_remarks    varchar(1000),
    status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
    verified_by         bigint REFERENCES users(user_id),
    verified_at         timestamptz,
    admin_remarks       varchar(1000),
    -- before-borrowing documentation requires the borrower's condition confirmation
    CONSTRAINT chk_before_confirmed CHECK (stage <> 'before' OR condition_confirmed),
    -- after-borrowing documentation always belongs to a released transaction
    CONSTRAINT chk_after_has_transaction CHECK (stage <> 'after' OR transaction_id IS NOT NULL),
    CONSTRAINT chk_verified_fields CHECK (status = 'pending' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX idx_submissions_request ON photo_submissions (request_id, stage, submitted_at DESC);
CREATE INDEX idx_submissions_transaction ON photo_submissions (transaction_id, stage);
-- Only one pending "before" submission per request, one pending "after" per transaction
CREATE UNIQUE INDEX uq_pending_before ON photo_submissions (request_id)
    WHERE stage = 'before' AND status = 'pending';
CREATE UNIQUE INDEX uq_pending_after ON photo_submissions (transaction_id)
    WHERE stage = 'after' AND status = 'pending';
-- Only one verified "before" submission per request
CREATE UNIQUE INDEX uq_verified_before ON photo_submissions (request_id)
    WHERE stage = 'before' AND status = 'verified';

CREATE TABLE equipment_photos (
    photo_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    submission_id     bigint NOT NULL REFERENCES photo_submissions(submission_id) ON DELETE CASCADE,
    request_item_id   bigint NOT NULL REFERENCES borrowing_request_items(request_item_id),
    file_path         varchar(500) NOT NULL UNIQUE,
    original_filename varchar(255),
    mime_type         varchar(50) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
    file_size_bytes   int NOT NULL CHECK (file_size_bytes > 0),
    uploaded_by       bigint NOT NULL REFERENCES users(user_id),
    uploaded_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_photos_submission ON equipment_photos (submission_id, request_item_id);

-- Keep equipment.total/available in sync for individually tracked equipment ---
CREATE FUNCTION sync_equipment_quantities(p_equipment_id bigint) RETURNS void AS $$
    UPDATE equipment e
       SET total_quantity     = c.total,
           available_quantity = c.avail
      FROM (SELECT count(*) FILTER (WHERE unit_status <> 'retired')  AS total,
                   count(*) FILTER (WHERE unit_status = 'available') AS avail
              FROM equipment_units WHERE equipment_id = p_equipment_id) c
     WHERE e.equipment_id = p_equipment_id AND e.tracking_method = 'individual';
$$ LANGUAGE sql;

-- Views -----------------------------------------------------------------------
CREATE VIEW v_transaction_item_details AS
SELECT ti.transaction_item_id, ti.transaction_id, ti.request_item_id, ri.equipment_id,
       ti.unit_id, ti.quantity_released, ti.quantity_returned,
       (ti.quantity_released - ti.quantity_returned) AS quantity_outstanding,
       ti.condition_at_release, ti.item_remarks
  FROM borrowing_transaction_items ti
  JOIN borrowing_request_items ri ON ri.request_item_id = ti.request_item_id;

-- Overdue is never stored: it is derived from the due date and what is still outstanding.
CREATE VIEW v_transaction_summary AS
SELECT t.transaction_id,
       COALESCE(SUM(ti.quantity_released), 0)::int AS released_qty,
       COALESCE(SUM(ti.quantity_returned), 0)::int AS returned_qty,
       COALESCE(SUM(ti.quantity_released - ti.quantity_returned), 0)::int AS outstanding_qty,
       (COALESCE(SUM(ti.quantity_released - ti.quantity_returned), 0) > 0
          AND t.due_date < now() AND t.transaction_status <> 'cancelled') AS is_overdue,
       CASE WHEN COALESCE(SUM(ti.quantity_released - ti.quantity_returned), 0) > 0
                 AND t.due_date < now() AND t.transaction_status <> 'cancelled'
            THEN GREATEST(1, CEIL(EXTRACT(EPOCH FROM (now() - t.due_date)) / 86400.0))::int
            ELSE 0 END AS days_overdue
  FROM borrowing_transactions t
  LEFT JOIN borrowing_transaction_items ti ON ti.transaction_id = t.transaction_id
 GROUP BY t.transaction_id, t.due_date, t.transaction_status;
