import path from 'node:path';
import { Router } from 'express';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, isAdmin } from '../middleware/auth.js';
import { asyncHandler, notFound } from '../utils/httpError.js';

const router = Router();
router.use(authenticate);

/**
 * Documentation photos are private. They are never served statically - only through this endpoint,
 * which allows the Admin and the borrower who owns the request. There is no endpoint to edit or delete a photo.
 */
router.get('/:id', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT p.file_path, p.mime_type, r.borrower_id
       FROM equipment_photos p
       JOIN photo_submissions s ON s.submission_id = p.submission_id
       JOIN borrowing_requests r ON r.request_id = s.request_id
      WHERE p.photo_id = $1`, [Number(req.params.id) || 0]);
  const photo = rows[0];
  // Same response for "missing" and "not yours" so other borrowers' photo ids cannot be probed.
  if (!photo || (!isAdmin(req) && photo.borrower_id !== req.user.id)) throw notFound('Photo not found.');

  const root = path.resolve(env.uploadDir, 'documentation');
  const abs = path.resolve(env.uploadDir, photo.file_path);
  if (!abs.startsWith(root + path.sep)) throw notFound('Photo not found.');
  res.set({ 'Content-Type': photo.mime_type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(abs, (err) => { if (err && !res.headersSent) res.status(404).json({ error: 'Photo file is missing.' }); });
}));

export default router;
