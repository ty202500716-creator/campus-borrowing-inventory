import { query } from '../config/db.js';
import { env } from '../config/env.js';

/**
 * Creates "due soon" and "overdue" in-app notifications for borrowers.
 * Safe to run repeatedly: a unique (user_id, dedupe_key) index prevents duplicates
 * (one due reminder per transaction, one overdue reminder per transaction per day).
 */
export async function runReminders() {
  const tz = env.timezone;
  const due = await query(
    `INSERT INTO notifications (user_id, notification_type, title, message, related_request_id, related_transaction_id, link_path, dedupe_key)
     SELECT r.borrower_id, 'due_reminder', 'Equipment due soon',
            t.transaction_code || ' is due on ' || to_char(t.due_date AT TIME ZONE '${tz}', 'Mon DD, YYYY') || '. Please prepare to return the equipment.',
            r.request_id, t.transaction_id, '/borrowings?tab=active&transaction=' || t.transaction_id, 'due:' || t.transaction_id
       FROM borrowing_transactions t
       JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
       JOIN borrowing_requests r ON r.request_id = t.request_id
      WHERE s.outstanding_qty > 0 AND NOT s.is_overdue AND t.due_date <= now() + interval '24 hours'
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`);
  const overdue = await query(
    `INSERT INTO notifications (user_id, notification_type, title, message, related_request_id, related_transaction_id, link_path, dedupe_key)
     SELECT r.borrower_id, 'overdue', 'Equipment overdue',
            t.transaction_code || ' is ' || s.days_overdue || ' day(s) overdue with ' || s.outstanding_qty || ' item(s) outstanding. Please return the equipment as soon as possible.',
            r.request_id, t.transaction_id, '/borrowings?tab=active&transaction=' || t.transaction_id,
            'overdue:' || t.transaction_id || ':' || to_char(now() AT TIME ZONE '${tz}', 'YYYY-MM-DD')
       FROM borrowing_transactions t
       JOIN v_transaction_summary s ON s.transaction_id = t.transaction_id
       JOIN borrowing_requests r ON r.request_id = t.request_id
      WHERE s.is_overdue
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`);
  return { dueReminders: due.rowCount, overdueReminders: overdue.rowCount };
}

export function startReminderJob() {
  const tick = () => runReminders().catch((e) => console.error('Reminder job failed:', e.message));
  tick();
  return setInterval(tick, 30 * 60 * 1000); // every 30 minutes
}
