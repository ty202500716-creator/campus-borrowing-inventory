import multer from 'multer';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Files are held in memory, verified by their real signature (see utils/images.js), then written under a random name.
const base = {
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes, files: 40, fields: 60 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.has(file.mimetype)) return cb(new HttpError(422, 'Only JPG, PNG or WEBP images are allowed.'));
    cb(null, true);
  },
};

/** One optional "image" field (equipment photo). */
export const uploadEquipmentImage = multer({ ...base, limits: { ...base.limits, files: 1 } }).single('image');

/** Documentation photos: fields named photos_<request_item_id>, up to 5 images each. */
export const uploadDocumentation = multer(base).any();

/** Groups req.files from uploadDocumentation by request_item_id. Rejects unexpected fields. */
export function groupDocumentationFiles(files = []) {
  const groups = new Map();
  for (const f of files) {
    const m = /^photos_(\d+)$/.exec(f.fieldname);
    if (!m) throw new HttpError(422, `Unexpected upload field "${f.fieldname}".`);
    const id = Number(m[1]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(f);
  }
  for (const [id, list] of groups) {
    if (list.length > 5) throw new HttpError(422, 'You can upload at most 5 photos per equipment item.');
    if (!id) groups.delete(id);
  }
  return groups;
}
