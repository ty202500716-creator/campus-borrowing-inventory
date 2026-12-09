/** CSV generation with spreadsheet-formula-injection protection. */
function cell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop Excel from executing user-supplied formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns, rows) {
  const header = columns.map((c) => cell(c.label)).join(',');
  const lines = rows.map((r) => columns.map((c) => cell(r[c.key])).join(','));
  return `﻿${[header, ...lines].join('\r\n')}`; // BOM so Excel opens UTF-8 correctly
}
