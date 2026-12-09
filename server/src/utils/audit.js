/** Writes an append-only audit record. Pass the transaction client so the log commits atomically with the action. */
export async function audit(db, req, action, entityType, entityId, details = null) {
  await db.query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [req?.user?.id ?? null, action, entityType, entityId ?? null, details ? JSON.stringify(details) : null,
      (req?.ip || '').replace('::ffff:', '').slice(0, 45) || null],
  );
}
