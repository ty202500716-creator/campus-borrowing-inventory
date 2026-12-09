import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './config/db.js';
import { startReminderJob } from './jobs/reminders.js';

try {
  await pool.query('SELECT 1');
} catch (err) {
  console.error('Cannot connect to PostgreSQL. Check DATABASE_URL in server/.env and run "npm run db:setup".\n', err.message);
  process.exit(1);
}

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`Campus Equipment API running on http://localhost:${env.port} (${env.nodeEnv})`);
});
const timer = startReminderJob();

async function shutdown() {
  clearInterval(timer);
  server.close(async () => { await pool.end(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
