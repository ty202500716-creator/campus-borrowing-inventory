-- ============================================================================
-- 001_initial_schema.sql
-- Campus Equipment Borrowing and Inventory System  |  PostgreSQL 14+
--
-- Converted from the supplied MySQL 8 design (campus_equipment_system.sql).
-- MySQL -> PostgreSQL conversion summary:
--   AUTO_INCREMENT              -> GENERATED ALWAYS AS IDENTITY
--   UNSIGNED integers           -> signed integers + CHECK (>= 0) where relevant
--   ENUM(...)                   -> text + CHECK constraint (easy to migrate later)
--   TIMESTAMP / DATETIME        -> timestamptz (timezone-safe)
--   ON UPDATE CURRENT_TIMESTAMP -> set_updated_at() trigger
--   JSON                        -> jsonb
--   ENGINE=InnoDB / utf8mb4     -> not applicable
--   UNIQUE on email             -> UNIQUE on lower(email) (case-insensitive)
--   inline INDEX                -> CREATE INDEX statements
-- Changes made while reviewing the design are marked "IMPROVEMENT".
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    filename    text PRIMARY KEY,
    applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. ROLES (fixed ids: the application relies on them) -----------------------
CREATE TABLE roles (
    role_id     smallint PRIMARY KEY,
    role_name   varchar(30) NOT NULL UNIQUE,
    description varchar(255),
    created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO roles (role_id, role_name, description) VALUES
    (1, 'Student', 'Can browse equipment, submit borrowing requests and upload before/after photos.'),
    (2, 'Staff',   'Can browse equipment, submit borrowing requests and upload before/after photos.'),
    (3, 'Admin',   'Manages accounts, equipment, approvals, releases, returns and verification.');

-- 2. USERS -------------------------------------------------------------------
-- IMPROVEMENT: email_verified_at removed (no e-mail flow exists);
--              approved_by/approved_at renamed reviewed_by/reviewed_at because
--              they are also filled when an account is rejected.
CREATE TABLE users (
    user_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    role_id          smallint NOT NULL REFERENCES roles(role_id),
    first_name       varchar(80)  NOT NULL,
    middle_initial   varchar(5),
    last_name        varchar(80)  NOT NULL,
    email            varchar(150) NOT NULL,
    phone_number     varchar(20),
    password_hash    varchar(255) NOT NULL,
    account_status   text NOT NULL DEFAULT 'pending'
                     CHECK (account_status IN ('pending','active','rejected','suspended')),
    reviewed_by      bigint REFERENCES users(user_id),
    reviewed_at      timestamptz,
    rejection_reason varchar(500),
    last_login_at    timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_users_email_lower ON users (lower(email));
CREATE INDEX idx_users_role_status ON users (role_id, account_status);
CREATE INDEX idx_users_name ON users (last_name, first_name);
-- Exactly one Admin can exist, enforced by the database itself.
CREATE UNIQUE INDEX uq_single_admin ON users ((1)) WHERE role_id = 3;
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. COLLEGES ----------------------------------------------------------------
CREATE TABLE colleges (
    college_id   int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    college_code varchar(30)  NOT NULL UNIQUE,
    college_name varchar(150) NOT NULL UNIQUE,
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- 4. PROGRAMS ----------------------------------------------------------------
CREATE TABLE programs (
    program_id   int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    college_id   int NOT NULL REFERENCES colleges(college_id),
    program_code varchar(30)  NOT NULL UNIQUE,
    program_name varchar(150) NOT NULL,
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_program_college_name UNIQUE (college_id, program_name)
);
CREATE INDEX idx_programs_college ON programs (college_id, is_active);

-- 5. STUDENT PROFILES --------------------------------------------------------
CREATE TABLE student_profiles (
    student_profile_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id        bigint NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    student_number varchar(40) NOT NULL UNIQUE,
    college_id     int NOT NULL REFERENCES colleges(college_id),
    program_id     int NOT NULL REFERENCES programs(program_id),
    year_level     smallint NOT NULL CHECK (year_level BETWEEN 1 AND 8),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_student_college_program ON student_profiles (college_id, program_id);
CREATE TRIGGER trg_student_updated BEFORE UPDATE ON student_profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. STAFF PROFILES ----------------------------------------------------------
-- IMPROVEMENT: department is NOT NULL (it is a required registration field).
CREATE TABLE staff_profiles (
    staff_profile_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      bigint NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    staff_number varchar(40) NOT NULL UNIQUE,
    college_id   int NOT NULL REFERENCES colleges(college_id),
    department   varchar(120) NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_staff_college ON staff_profiles (college_id);
CREATE TRIGGER trg_staff_updated BEFORE UPDATE ON staff_profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. EQUIPMENT CATEGORIES ----------------------------------------------------
CREATE TABLE equipment_categories (
    category_id   int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_name varchar(100) NOT NULL UNIQUE,
    description   varchar(500),
    is_active     boolean NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- 8. EQUIPMENT ---------------------------------------------------------------
-- tracking_method: 'quantity'   = stock managed as numbers
--                  'individual' = every physical item is a row in equipment_units
-- brand / model are added in migration 002.
CREATE TABLE equipment (
    equipment_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id        int NOT NULL REFERENCES equipment_categories(category_id),
    equipment_code     varchar(50)  NOT NULL UNIQUE,
    equipment_name     varchar(150) NOT NULL,
    description        text,
    tracking_method    text NOT NULL DEFAULT 'quantity' CHECK (tracking_method IN ('quantity','individual')),
    condition_status   text NOT NULL DEFAULT 'good'
                       CHECK (condition_status IN ('excellent','good','fair','poor','damaged')),
    total_quantity     int NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
    available_quantity int NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
    image_path         varchar(500),
    is_active          boolean NOT NULL DEFAULT true,
    created_by         bigint REFERENCES users(user_id),
    updated_by         bigint REFERENCES users(user_id),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    -- IMPROVEMENT: stock can never be negative or exceed the total
    CONSTRAINT chk_equipment_quantities CHECK (available_quantity <= total_quantity)
);
CREATE INDEX idx_equipment_category_active ON equipment (category_id, is_active);
CREATE INDEX idx_equipment_name ON equipment (lower(equipment_name));
CREATE TRIGGER trg_equipment_updated BEFORE UPDATE ON equipment
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 9. EQUIPMENT UNITS (individually tracked physical items) -------------------
CREATE TABLE equipment_units (
    unit_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    equipment_id   bigint NOT NULL REFERENCES equipment(equipment_id),
    asset_tag      varchar(80) NOT NULL UNIQUE,
    serial_number  varchar(120) UNIQUE,
    unit_condition text NOT NULL DEFAULT 'good'
                   CHECK (unit_condition IN ('excellent','good','fair','poor','damaged')),
    unit_status    text NOT NULL DEFAULT 'available'
                   CHECK (unit_status IN ('available','borrowed','unavailable','retired')),
    notes          varchar(500),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_units_equipment_status ON equipment_units (equipment_id, unit_status);
CREATE TRIGGER trg_units_updated BEFORE UPDATE ON equipment_units
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 10. BORROWING REQUESTS -----------------------------------------------------
-- IMPROVEMENT: request_status gains 'released' (set when Admin records the release).
CREATE TABLE borrowing_requests (
    request_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_code         varchar(40) NOT NULL UNIQUE,
    borrower_id          bigint NOT NULL REFERENCES users(user_id),
    purpose              varchar(500) NOT NULL,
    requested_date       timestamptz NOT NULL DEFAULT now(),
    intended_borrow_date date NOT NULL,
    requested_due_date   date NOT NULL,
    borrower_remarks     varchar(1000),
    request_status       text NOT NULL DEFAULT 'pending'
                         CHECK (request_status IN ('pending','approved','rejected','cancelled','released')),
    reviewed_by          bigint REFERENCES users(user_id),
    reviewed_at          timestamptz,
    admin_remarks        varchar(1000),
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_request_dates CHECK (requested_due_date >= intended_borrow_date)
);
CREATE INDEX idx_requests_borrower_status ON borrowing_requests (borrower_id, request_status);
CREATE INDEX idx_requests_status_date ON borrowing_requests (request_status, requested_date);
CREATE TRIGGER trg_requests_updated BEFORE UPDATE ON borrowing_requests
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 11. BORROWING REQUEST ITEMS ------------------------------------------------
CREATE TABLE borrowing_request_items (
    request_item_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id         bigint NOT NULL REFERENCES borrowing_requests(request_id) ON DELETE CASCADE,
    equipment_id       bigint NOT NULL REFERENCES equipment(equipment_id),
    quantity_requested int NOT NULL CHECK (quantity_requested > 0),
    item_notes         varchar(500),
    CONSTRAINT uq_request_equipment UNIQUE (request_id, equipment_id)
);
CREATE INDEX idx_request_items_equipment ON borrowing_request_items (equipment_id);

-- 12. BORROWING TRANSACTIONS (created only when Admin actually releases) -----
CREATE TABLE borrowing_transactions (
    transaction_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_code   varchar(40) NOT NULL UNIQUE,
    request_id         bigint NOT NULL UNIQUE REFERENCES borrowing_requests(request_id), -- one release per request
    released_by        bigint NOT NULL REFERENCES users(user_id),
    release_date       timestamptz NOT NULL DEFAULT now(),
    due_date           timestamptz NOT NULL,
    transaction_status text NOT NULL DEFAULT 'borrowed'
                       CHECK (transaction_status IN ('borrowed','partially_returned','returned','cancelled')),
    release_remarks    varchar(1000),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_due_after_release CHECK (due_date >= release_date)
);
CREATE INDEX idx_transactions_due_status ON borrowing_transactions (due_date, transaction_status);
CREATE TRIGGER trg_transactions_updated BEFORE UPDATE ON borrowing_transactions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 13. BORROWING TRANSACTION ITEMS --------------------------------------------
-- IMPROVEMENT (3NF): equipment_id is removed because it is determined by
-- request_item_id; it is exposed through the v_transaction_item_details view.
-- Quantity tracking : one row per equipment line, unit_id NULL, quantity_released >= 1.
-- Individual tracking: one row per physical unit, quantity_released = 1.
CREATE TABLE borrowing_transaction_items (
    transaction_item_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_id      bigint NOT NULL REFERENCES borrowing_transactions(transaction_id) ON DELETE CASCADE,
    request_item_id     bigint NOT NULL REFERENCES borrowing_request_items(request_item_id),
    unit_id             bigint REFERENCES equipment_units(unit_id),
    quantity_released   int NOT NULL CHECK (quantity_released > 0),
    quantity_returned   int NOT NULL DEFAULT 0 CHECK (quantity_returned >= 0),
    condition_at_release text NOT NULL DEFAULT 'good'
                        CHECK (condition_at_release IN ('excellent','good','fair','poor','damaged')),
    item_remarks        varchar(500),
    -- excessive returns are impossible at database level
    CONSTRAINT chk_returned_quantity CHECK (quantity_returned <= quantity_released),
    CONSTRAINT uq_transaction_unit UNIQUE (transaction_id, unit_id)
);
CREATE UNIQUE INDEX uq_transaction_line_no_unit
    ON borrowing_transaction_items (transaction_id, request_item_id) WHERE unit_id IS NULL;
CREATE INDEX idx_transaction_items_request_item ON borrowing_transaction_items (request_item_id);
CREATE INDEX idx_transaction_items_unit ON borrowing_transaction_items (unit_id);

-- 14. EQUIPMENT RETURNS (one row per physical return event) ------------------
CREATE TABLE equipment_returns (
    return_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    return_code    varchar(40) NOT NULL UNIQUE,
    transaction_id bigint NOT NULL REFERENCES borrowing_transactions(transaction_id),
    processed_by   bigint NOT NULL REFERENCES users(user_id),
    return_date    timestamptz NOT NULL DEFAULT now(),
    return_remarks varchar(1000),
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_returns_transaction_date ON equipment_returns (transaction_id, return_date);

-- 15. EQUIPMENT RETURN ITEMS -------------------------------------------------
-- IMPROVEMENT: quantity_unusable lets Admin return part of a line as damaged;
-- only (quantity_returned - quantity_unusable) goes back into available stock.
CREATE TABLE equipment_return_items (
    return_item_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    return_id           bigint NOT NULL REFERENCES equipment_returns(return_id) ON DELETE CASCADE,
    transaction_item_id bigint NOT NULL REFERENCES borrowing_transaction_items(transaction_item_id),
    quantity_returned   int NOT NULL CHECK (quantity_returned > 0),
    quantity_unusable   int NOT NULL DEFAULT 0 CHECK (quantity_unusable >= 0),
    condition_on_return text NOT NULL
                        CHECK (condition_on_return IN ('excellent','good','fair','poor','damaged')),
    return_item_remarks varchar(500),
    CONSTRAINT chk_unusable_le_returned CHECK (quantity_unusable <= quantity_returned),
    CONSTRAINT uq_return_item UNIQUE (return_id, transaction_item_id)
);
CREATE INDEX idx_return_items_transaction_item ON equipment_return_items (transaction_item_id);

-- 16. NOTIFICATIONS ----------------------------------------------------------
CREATE TABLE notifications (
    notification_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id                bigint NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    notification_type      text NOT NULL CHECK (notification_type IN (
        'registration','account','request','approval','rejection','ready_for_release',
        'photos_submitted','release','due_reminder','overdue','return_submitted',
        'return_verified','return','system')),
    title                  varchar(150)  NOT NULL,
    message                varchar(1000) NOT NULL,
    related_request_id     bigint REFERENCES borrowing_requests(request_id) ON DELETE SET NULL,
    related_transaction_id bigint REFERENCES borrowing_transactions(transaction_id) ON DELETE SET NULL,
    link_path              varchar(200),
    dedupe_key             varchar(120),
    is_read                boolean NOT NULL DEFAULT false,
    read_at                timestamptz,
    created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user_read_date ON notifications (user_id, is_read, created_at DESC);
-- reminder jobs can run repeatedly without creating duplicates
CREATE UNIQUE INDEX uq_notifications_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- 17. AUDIT LOGS -------------------------------------------------------------
CREATE TABLE audit_logs (
    audit_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint REFERENCES users(user_id),
    action      varchar(100) NOT NULL,
    entity_type varchar(80)  NOT NULL,
    entity_id   bigint,
    details     jsonb,
    ip_address  varchar(45),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_user_date ON audit_logs (user_id, created_at DESC);
CREATE INDEX idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_created ON audit_logs (created_at DESC);

-- Audit records are append-only: no UPDATE, DELETE or TRUNCATE is permitted.
CREATE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_audit_no_update_delete BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER trg_audit_no_truncate BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();
