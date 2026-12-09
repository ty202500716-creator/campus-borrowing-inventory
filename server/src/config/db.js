import pg from 'pg';
import { env } from './env.js';

// BIGINT (int8) columns are returned as numbers; every count in this system is far below 2^53.
pg.types.setTypeParser(20, (v) => Number(v));
// DATE columns (borrow/due dates) stay plain "YYYY-MM-DD" strings. By default pg converts them to a JS Date at local
// midnight, which can shift the calendar day when it is serialised to JSON in a non-UTC server time zone.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  ssl: env.pgSsl ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
});

pool.on('error', (err) => console.error('Unexpected PostgreSQL pool error:', err.message));

export const query = (text, params) => pool.query(text, params);

/** Runs fn(client) inside BEGIN/COMMIT and rolls back on any error. */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
    throw err;
  } finally {
    client.release();
  }
}
