// Applies every pending file in database/migrations in filename order, each inside its own transaction.
import fs from 'node:fs';
import path from 'node:path';
import { databaseDir, pool } from './_db.js';

const dir = path.join(databaseDir, 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const existingSchemaMigrations = [
  '001_initial_schema.sql',
  '002_additions_photos_views.sql',
  '003_code_sequences.sql',
];
const coreTables = [
  'roles', 'users', 'colleges', 'programs', 'student_profiles', 'staff_profiles',
  'equipment_categories', 'equipment', 'equipment_units', 'borrowing_requests',
  'borrowing_request_items', 'borrowing_transactions', 'borrowing_transaction_items',
  'equipment_returns', 'equipment_return_items', 'notifications', 'audit_logs',
];

const client = await pool.connect();
try {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map((r) => r.filename));

  if (applied.size === 0) {
    const { rows: [state] } = await client.query(`
      SELECT
        NOT EXISTS (
          SELECT 1 FROM unnest($1::text[]) AS expected(name)
          WHERE to_regclass('public.' || quote_ident(expected.name)) IS NULL
        ) AS core_tables_complete,
        to_regclass('public.uq_users_email_lower') IS NOT NULL
          AND to_regclass('public.uq_single_admin') IS NOT NULL
          AND to_regprocedure('public.set_updated_at()') IS NOT NULL AS core_markers_complete,
        to_regclass('public.photo_submissions') IS NOT NULL
          AND to_regclass('public.equipment_photos') IS NOT NULL
          AND to_regclass('public.v_transaction_item_details') IS NOT NULL
          AND to_regclass('public.v_transaction_summary') IS NOT NULL
          AND to_regprocedure('public.sync_equipment_quantities(bigint)') IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'equipment' AND column_name = 'brand'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'equipment' AND column_name = 'model'
          )
          AND EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'borrowing_requests' AND column_name = 'release_prepared_at'
          ) AS photo_migration_complete,
        to_regclass('public.request_code_seq') IS NOT NULL
          AND to_regclass('public.transaction_code_seq') IS NOT NULL
          AND to_regclass('public.return_code_seq') IS NOT NULL AS sequence_migration_complete
    `, [coreTables]);
    let rolesComplete = false;
    if (state.core_tables_complete) {
      const { rows: [roles] } = await client.query(`
        SELECT count(*) = 3
          AND count(*) FILTER (WHERE role_id = 1 AND lower(role_name) = 'student') = 1
          AND count(*) FILTER (WHERE role_id = 2 AND lower(role_name) = 'staff') = 1
          AND count(*) FILTER (WHERE role_id = 3 AND lower(role_name) = 'admin') = 1 AS complete
        FROM roles
      `);
      rolesComplete = roles.complete;
    }
    const hasExistingSchema = state.core_tables_complete || state.core_markers_complete
      || state.photo_migration_complete || state.sequence_migration_complete;
    const existingSchemaComplete = state.core_tables_complete && state.core_markers_complete
      && rolesComplete && state.photo_migration_complete && state.sequence_migration_complete;

    if (existingSchemaComplete) {
      const knownFiles = existingSchemaMigrations.filter((file) => files.includes(file));
      await client.query('BEGIN');
      try {
        for (const filename of knownFiles) {
          await client.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING', [filename]);
          applied.add(filename);
        }
        await client.query('COMMIT');
        console.log('Recognized the complete existing CES schema; recorded its migration history without reapplying schema changes.');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    } else if (hasExistingSchema) {
      throw new Error('Existing schema objects were found but the migration history is empty and the schema is incomplete. Refusing to reapply migrations; verify DATABASE_URL and restore or complete the schema manually.');
    }
  }

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    process.stdout.write(`Applying ${file} ... `);
    try {
      await client.query('BEGIN');
      await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log('done');
      count += 1;
    } catch (err) {
      await client.query('ROLLBACK');
      console.log('FAILED');
      throw err;
    }
  }
  console.log(count ? `Applied ${count} migration(s).` : 'Database is already up to date.');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
