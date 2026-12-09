// Runs idempotent reference-data seeds. Set SEED_SAMPLES=false to skip sample inventory.
import fs from 'node:fs';
import path from 'node:path';
import { databaseDir, pool } from './_db.js';

const dir = path.join(databaseDir, 'seeds');
const skipSamples = process.env.SEED_SAMPLES === 'false';
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().filter((f) => !(skipSamples && /sample/i.test(f)));

const client = await pool.connect();
try {
  for (const file of files) {
    process.stdout.write(`Seeding ${file} ... `);
    try {
      await client.query('BEGIN');
      await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
      await client.query('COMMIT');
      console.log('done');
    } catch (err) {
      await client.query('ROLLBACK');
      console.log('FAILED');
      throw err;
    }
  }
  const { rows } = await client.query(`SELECT (SELECT count(*) FROM colleges)::int AS colleges, (SELECT count(*) FROM programs)::int AS programs,
    (SELECT count(*) FROM equipment_categories)::int AS categories, (SELECT count(*) FROM equipment)::int AS equipment`);
  console.log('Reference data:', rows[0]);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
