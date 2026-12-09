// Creates the one and only Admin account from ADMIN_* values in server/.env.
// Idempotent: if an Admin already exists nothing is created or changed. The database also enforces "one Admin" with a unique index.
import bcrypt from 'bcrypt';
import { pool } from './_db.js';

const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_FIRST_NAME = 'System', ADMIN_LAST_NAME = 'Administrator' } = process.env;

function fail(msg) { throw new Error(msg); }

try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(731204, 3)');
    const existing = await client.query(`SELECT email FROM users WHERE role_id = 3`);
    if (existing.rows[0]) {
      await client.query('COMMIT');
      console.log(`An Admin account already exists (${existing.rows[0].email}). Nothing was changed.`);
    } else {
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) fail('Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env first.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ADMIN_EMAIL)) fail('ADMIN_EMAIL is not a valid email address.');
      const isDevelopmentDefault = process.env.NODE_ENV === 'development'
        && ADMIN_EMAIL.toLowerCase() === 'admin@gmail.com'
        && ADMIN_PASSWORD === 'admin12345';
      if (ADMIN_PASSWORD.startsWith('REPLACE_WITH') || ADMIN_PASSWORD.length < 8
        || ((!/[a-z]/.test(ADMIN_PASSWORD) || !/[A-Z]/.test(ADMIN_PASSWORD) || !/[0-9]/.test(ADMIN_PASSWORD)) && !isDevelopmentDefault)) {
        fail('ADMIN_PASSWORD must be at least 8 characters with upper-case, lower-case and a number. The documented development default is not allowed outside development.');
      }
      const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
      await client.query(
        `INSERT INTO users (role_id, first_name, last_name, email, password_hash, account_status, reviewed_at)
       VALUES (3, $1, $2, $3, $4, 'active', now())`, [ADMIN_FIRST_NAME, ADMIN_LAST_NAME, ADMIN_EMAIL.toLowerCase(), hash]);
      await client.query('COMMIT');
      console.log(`Admin account created for ${ADMIN_EMAIL.toLowerCase()}. Change the password after your first sign-in (Profile and Settings).`);
    }
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
    throw err;
  } finally {
    client.release();
  }
} catch (err) {
  console.error('Admin setup failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
