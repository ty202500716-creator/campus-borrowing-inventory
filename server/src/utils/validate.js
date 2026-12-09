import { HttpError } from './httpError.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function normalizePhilippinePhone(value) {
  const raw = value === undefined || value === null ? '' : String(value).trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('9')) return `+63${digits}`;
  if (digits.length === 11 && digits.startsWith('09')) return `+63${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('63')) return `+${digits}`;
  return null;
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CONDITIONS = ['excellent', 'good', 'fair', 'poor', 'damaged'];

export function isValidDate(value) {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Collects field errors, then assert() throws one 422 containing all of them. */
export class Validator {
  constructor() { this.errors = {}; }

  fail(field, message) { if (!this.errors[field]) this.errors[field] = message; return null; }

  string(src, field, { label = field, required = true, min = 1, max = 255, pattern, patternMessage } = {}) {
    const raw = src?.[field];
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    if (!value) { if (required) this.fail(field, `${label} is required.`); return null; }
    if (value.length < min) return this.fail(field, `${label} must be at least ${min} characters.`);
    if (value.length > max) return this.fail(field, `${label} must be at most ${max} characters.`);
    if (pattern && !pattern.test(value)) return this.fail(field, patternMessage || `${label} is not valid.`);
    return value;
  }

  email(src, field = 'email', label = 'Email address') {
    const v = this.string(src, field, { label, max: 150 });
    if (v && !EMAIL_RE.test(v)) return this.fail(field, 'Enter a valid email address.');
    return v ? v.toLowerCase() : null;
  }

  phone(src, field = 'phone_number', label = 'Contact number', required = true) {
    const raw = src?.[field];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      if (required) this.fail(field, `${label} is required.`);
      return null;
    }
    const normalized = normalizePhilippinePhone(raw);
    if (!normalized) return this.fail(field, 'Enter exactly 10 digits after +63 (for example, 9171234567).');
    return normalized;
  }

  password(src, field = 'password', label = 'Password') {
    const raw = src?.[field];
    if (!raw) return this.fail(field, `${label} is required.`);
    const v = String(raw);
    if (v.length < 8 || v.length > 72) return this.fail(field, `${label} must be 8-72 characters.`);
    if (!/[a-z]/.test(v) || !/[A-Z]/.test(v) || !/[0-9]/.test(v)) {
      return this.fail(field, `${label} must contain an uppercase letter, a lowercase letter and a number.`);
    }
    return v;
  }

  int(src, field, { label = field, min = 1, max = 1_000_000, required = true } = {}) {
    const raw = src?.[field];
    if (raw === undefined || raw === null || raw === '') { if (required) this.fail(field, `${label} is required.`); return null; }
    const n = Number(raw);
    if (!Number.isInteger(n)) return this.fail(field, `${label} must be a whole number.`);
    if (n < min || n > max) return this.fail(field, `${label} must be between ${min} and ${max}.`);
    return n;
  }

  date(src, field, { label = field, required = true } = {}) {
    const raw = src?.[field];
    if (!raw) { if (required) this.fail(field, `${label} is required.`); return null; }
    if (!isValidDate(String(raw))) return this.fail(field, `${label} must be a valid date (YYYY-MM-DD).`);
    return String(raw);
  }

  oneOf(src, field, allowed, { label = field, required = true, fallback = null } = {}) {
    const raw = src?.[field];
    if (raw === undefined || raw === null || raw === '') { if (required) this.fail(field, `${label} is required.`); return fallback; }
    if (!allowed.includes(raw)) return this.fail(field, `${label} must be one of: ${allowed.join(', ')}.`);
    return raw;
  }

  assert(message = 'Please correct the highlighted fields.') {
    if (Object.keys(this.errors).length) throw new HttpError(422, message, this.errors);
  }
}

export const toBool = (v) => v === true || v === 'true' || v === '1' || v === 1 || v === 'on';
