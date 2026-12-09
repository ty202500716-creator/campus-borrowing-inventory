import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { asyncHandler, forbidden, unauthorized } from '../utils/httpError.js';

export const signToken = (userId) => jwt.sign({ sub: userId }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

/**
 * Verifies the bearer token, then re-loads the user from PostgreSQL on every request, so the role and
 * account status always come from the database (a suspended user is locked out immediately).
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw unauthorized();
  let payload;
  try { payload = jwt.verify(token, env.jwtSecret); } catch { throw unauthorized('Your session has expired. Please sign in again.'); }
  const { rows } = await query(
    `SELECT u.user_id, lower(r.role_name) AS role, u.account_status
       FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = $1`, [payload.sub]);
  const u = rows[0];
  if (!u) throw unauthorized('Account not found.');
  if (u.account_status !== 'active' && !(u.account_status === 'pending' && ['student', 'staff'].includes(u.role))) {
    throw forbidden('Your account is not active.', 'ACCOUNT_INACTIVE');
  }
  req.user = { id: u.user_id, role: u.role, status: u.account_status };
  next();
});

export const requireApprovedAccount = asyncHandler(async (req, _res, next) => {
  const { rows } = await query(`SELECT account_status FROM users WHERE user_id = $1`, [req.user.id]);
  if (!rows[0]) throw unauthorized('Account not found.');
  if (rows[0].account_status !== 'active') {
    throw forbidden('Your account is waiting for approval. You can borrow equipment once an administrator approves it.', 'ACCOUNT_PENDING');
  }
  next();
});

/** Role-based access control, enforced server-side for every protected route. */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
  next();
};

export const adminOnly = requireRole('admin');
export const borrowerOnly = requireRole('student', 'staff');
export const isAdmin = (req) => req.user.role === 'admin';
