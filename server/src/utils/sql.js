import { env } from '../config/env.js';

/** Full display name for a users row alias. */
export const fullName = (a = 'u') =>
  `trim(${a}.first_name || ' ' || CASE WHEN COALESCE(${a}.middle_initial,'') <> '' THEN ${a}.middle_initial || '. ' ELSE '' END || ${a}.last_name)`;

/** Joins that attach role, profile, college and program data to a users row aliased "u". */
export const USER_JOINS = `
  JOIN roles ro ON ro.role_id = u.role_id
  LEFT JOIN student_profiles sp ON sp.user_id = u.user_id
  LEFT JOIN staff_profiles tp ON tp.user_id = u.user_id
  LEFT JOIN colleges col ON col.college_id = COALESCE(sp.college_id, tp.college_id)
  LEFT JOIN programs pr ON pr.program_id = sp.program_id`;

/** Columns that describe a user (alias "u") using the joins above. */
export const USER_COLUMNS = `
  u.user_id, ${fullName('u')} AS full_name, u.first_name, u.middle_initial, u.last_name,
  u.email, u.phone_number, u.gender, u.account_status, u.is_archived, u.rejection_reason, u.reviewed_at, u.created_at, u.last_login_at,
  ro.role_name, lower(ro.role_name) AS role,
  COALESCE(sp.student_number, tp.staff_number) AS id_number,
  col.college_id, col.college_name, col.college_code,
  pr.program_id, pr.program_name, tp.department, sp.year_level`;

/** SQL expression: end of the given date (a $n placeholder or column) in the app time zone. */
export const endOfDay = (dateExpr) =>
  `((${dateExpr}::date + 1)::timestamp AT TIME ZONE '${env.timezone}') - interval '1 second'`;

/** SQL expression: formats a timestamptz as local "YYYY-MM-DD HH24:MI". */
export const fmtTs = (col) => `to_char(${col} AT TIME ZONE '${env.timezone}', 'YYYY-MM-DD HH24:MI')`;
export const fmtDate = (col) => `to_char(${col} AT TIME ZONE '${env.timezone}', 'YYYY-MM-DD')`;

/** SQL expression for the current borrowing stage; this is derived and is never persisted. */
export const borrowingDisplayStatusSql = ({
  requestAlias = 'r',
  transactionAlias = 't',
  summaryAlias = 's',
  decisionsAlias = 'item_decisions',
} = {}) => {
  const pendingCount = decisionsAlias ? `COALESCE(${decisionsAlias}.pending_count, 0)` : '0';
  const approvedCount = decisionsAlias ? `COALESCE(${decisionsAlias}.approved_count, 0)` : '0';
  const rejectedCount = decisionsAlias ? `COALESCE(${decisionsAlias}.rejected_count, 0)` : '0';
  return `CASE
    WHEN ${requestAlias}.request_status = 'cancelled' OR ${transactionAlias}.transaction_status = 'cancelled' THEN 'cancelled'
    WHEN ${requestAlias}.request_status = 'rejected'
      OR (${pendingCount} = 0 AND ${approvedCount} = 0 AND ${rejectedCount} > 0) THEN 'rejected'
    WHEN ${pendingCount} > 0 THEN 'pending'
    WHEN ${transactionAlias}.transaction_id IS NULL
      AND ${requestAlias}.request_status IN ('approved', 'partially_approved') AND ${approvedCount} > 0 THEN 'ready_to_release'
    WHEN ${transactionAlias}.transaction_status = 'returned' AND COALESCE(${summaryAlias}.outstanding_qty, 0) = 0 THEN 'returned'
    WHEN COALESCE(${summaryAlias}.outstanding_qty, 0) > 0
      AND EXISTS (SELECT 1 FROM photo_submissions ps WHERE ps.transaction_id = ${transactionAlias}.transaction_id
                   AND ps.stage = 'after' AND ps.status = 'pending') THEN 'awaiting_admin_check'
    WHEN ${transactionAlias}.transaction_status = 'partially_returned'
      AND COALESCE(${summaryAlias}.outstanding_qty, 0) > 0 THEN 'partially_returned'
    WHEN COALESCE(${summaryAlias}.is_overdue, false) THEN 'overdue'
    WHEN ${transactionAlias}.transaction_status = 'borrowed'
      AND COALESCE(${summaryAlias}.outstanding_qty, 0) > 0 THEN 'borrowed'
    ELSE ${requestAlias}.request_status
  END`;
};

/** Today's date in the app time zone. */
export const TODAY_SQL = `(now() AT TIME ZONE '${env.timezone}')::date`;

export const nextCode = async (db, prefix, sequence) => {
  const { rows } = await db.query(`SELECT nextval('${sequence}') AS n`); // sequence is a code constant
  return `${prefix}-${new Date().getFullYear()}-${String(rows[0].n).padStart(5, '0')}`;
};

/** SQL expression: the local calendar date (in the app time zone) of a timestamptz column. */
export const localDate = (col) => `(${col} AT TIME ZONE '${env.timezone}')::date`;
