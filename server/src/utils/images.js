import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from './httpError.js';

/** Identifies a real JPEG/PNG/WEBP from its leading bytes; the client-supplied MIME type is not trusted. */
export function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/**
 * Validates and stores one uploaded (in-memory) file under uploads/<subdir>/ using a random name.
 * Returns the DB-ready record. The original file name is never used for the path.
 */
export async function saveImage(file, subdir) {
  const type = detectImageType(file.buffer);
  if (!type) throw new HttpError(422, `"${file.originalname}" is not a valid JPG, PNG or WEBP image.`);
  const dir = path.join(env.uploadDir, subdir);
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${type.ext}`;
  await fs.writeFile(path.join(dir, name), file.buffer, { flag: 'wx' });
  return {
    file_path: `${subdir}/${name}`,
    original_filename: String(file.originalname || '').slice(0, 255),
    mime_type: type.mime,
    file_size_bytes: file.size,
  };
}

export async function removeFiles(relativePaths = []) {
  await Promise.all(relativePaths.filter(Boolean).map((p) => {
    const abs = path.resolve(env.uploadDir, p);
    if (!abs.startsWith(path.resolve(env.uploadDir) + path.sep)) return null; // never delete outside uploads
    return fs.unlink(abs).catch(() => {});
  }));
}
