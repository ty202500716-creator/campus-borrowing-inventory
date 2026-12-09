import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}. Copy server/.env.example to server/.env and fill it in.`);
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32 || jwtSecret.startsWith('REPLACE_WITH')) {
  throw new Error('JWT_SECRET must be a random string of at least 32 characters.');
}

const timezone = process.env.APP_TIMEZONE || 'Asia/Manila';
// The time zone is interpolated into a few SQL expressions, so it is strictly validated.
if (!/^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(timezone)) throw new Error('APP_TIMEZONE is not a valid IANA time zone name.');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 4000,
  databaseUrl: process.env.DATABASE_URL,
  pgSsl: process.env.PGSSL === 'true',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5174').split(',').map((s) => s.trim()),
  timezone,
  maxUploadBytes: (Number(process.env.MAX_UPLOAD_MB) || 5) * 1024 * 1024,
  serverRoot,
  uploadDir: path.join(serverRoot, 'uploads'),
  repoRoot: path.resolve(serverRoot, '..'),
};
