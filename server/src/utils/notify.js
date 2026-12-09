/** In-app notifications stored in PostgreSQL. (No e-mail/SMS is sent by this system.) */
export async function notify(db, { userId, type, title, message, requestId = null, transactionId = null, link = null, dedupeKey = null }) {
  await db.query(
    `INSERT INTO notifications (user_id, notification_type, title, message, related_request_id, related_transaction_id, link_path, dedupe_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [userId, type, title.slice(0, 150), message.slice(0, 1000), requestId, transactionId, link, dedupeKey],
  );
}

export async function notifyAdmins(db, payload) {
  const { rows } = await db.query(`SELECT user_id FROM users WHERE role_id = 3 AND account_status = 'active'`);
  for (const r of rows) await notify(db, { ...payload, userId: r.user_id });
}
