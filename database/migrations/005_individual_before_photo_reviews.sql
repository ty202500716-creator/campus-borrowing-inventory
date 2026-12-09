-- Preserve before-photo submissions while recording each request line's review independently.
CREATE TABLE before_photo_reviews (
    submission_id   bigint NOT NULL REFERENCES photo_submissions(submission_id) ON DELETE CASCADE,
    request_item_id bigint NOT NULL REFERENCES borrowing_request_items(request_item_id),
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
    reviewed_by     bigint REFERENCES users(user_id),
    reviewed_at     timestamptz,
    admin_remarks   varchar(1000),
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (submission_id, request_item_id),
    CONSTRAINT chk_before_photo_review_fields CHECK (
      (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
      OR (status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    )
);
CREATE INDEX idx_before_photo_reviews_item ON before_photo_reviews (request_item_id, submission_id DESC);

-- Backfill the existing batch-level decision for every equipment line with submitted photos.
INSERT INTO before_photo_reviews (submission_id, request_item_id, status, reviewed_by, reviewed_at, admin_remarks)
SELECT DISTINCT s.submission_id, p.request_item_id, s.status, s.verified_by, s.verified_at, s.admin_remarks
  FROM photo_submissions s
  JOIN equipment_photos p ON p.submission_id = s.submission_id
 WHERE s.stage = 'before'
ON CONFLICT (submission_id, request_item_id) DO NOTHING;

-- Before submissions can now contain independent revisions for different request lines.
DROP INDEX IF EXISTS uq_pending_before;
DROP INDEX IF EXISTS uq_verified_before;
