import multer from 'multer';
import { HttpError } from '../utils/httpError.js';
import { env } from '../config/env.js';

export const notFoundHandler = (req, _res, next) => next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));

// Friendly messages for the unique constraints users are most likely to hit.
const UNIQUE_MESSAGES = {
  uq_users_email_lower: ['email', 'This email address is already registered.'],
  student_profiles_student_number_key: ['student_number', 'This student number is already registered.'],
  staff_profiles_staff_number_key: ['staff_number', 'This staff number is already registered.'],
  equipment_equipment_code_key: ['equipment_code', 'This equipment code already exists.'],
  equipment_units_asset_tag_key: ['asset_tag', 'This asset tag already exists.'],
  equipment_units_serial_number_key: ['serial_number', 'This serial number already exists.'],
  equipment_categories_category_name_key: ['category_name', 'A category with this name already exists.'],
  borrowing_transactions_request_id_key: [null, 'This request has already been released.'],
  uq_pending_after: [null, 'Return photos are already waiting for Admin verification.'],
};

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details, code: err.code });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? `Each image must be ${Math.round(env.maxUploadBytes / 1024 / 1024)} MB or smaller.`
      : err.code === 'LIMIT_FILE_COUNT' ? 'Too many files were uploaded.' : 'Invalid file upload.';
    return res.status(422).json({ error: msg });
  }
  if (err?.code === '23505') { // unique_violation
    const [field, message] = UNIQUE_MESSAGES[err.constraint] || [null, 'That record already exists.'];
    return res.status(409).json({ error: message, details: field ? { [field]: message } : undefined });
  }
  if (err?.code === '23514') return res.status(409).json({ error: 'That change would break an inventory or data rule and was not saved.' });
  if (err?.code === '23503') return res.status(409).json({ error: 'That record is still referenced by other records.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}
