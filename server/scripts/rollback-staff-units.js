import { pool } from '../src/config/db.js';

try {
  await pool.query('DROP TABLE IF EXISTS units');
  console.log('Dropped units. The migration history entry remains, so db:migrate will not reapply it.');
} finally {
  await pool.end();
}
