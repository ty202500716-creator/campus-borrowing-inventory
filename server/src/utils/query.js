/** Helpers for building safe, parameterised list queries. Values NEVER get concatenated into SQL. */

export function parsePaging(q, { defaultLimit = 10, maxLimit = 100 } = {}) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(q.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

/** Escapes LIKE wildcards so user input is matched literally. */
export const likeTerm = (s) => `%${String(s).trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export class Where {
  constructor() { this.params = []; this.clauses = []; }

  /** Adds a clause. Each "?" in the SQL is replaced by the next positional parameter. */
  add(sql, ...values) {
    let i = 0;
    this.clauses.push(sql.replace(/\?/g, () => { this.params.push(values[i++]); return `$${this.params.length}`; }));
    return this;
  }

  /** Registers a value and returns its placeholder (for ORDER BY / LIMIT / OFFSET). */
  param(value) { this.params.push(value); return `$${this.params.length}`; }

  toSql() { return this.clauses.length ? `WHERE ${this.clauses.join(' AND ')}` : ''; }
}

/** Picks an ORDER BY from a whitelist so user input never reaches SQL. */
export function orderBy(key, map, fallbackKey) {
  return map[key] || map[fallbackKey];
}

export const isoDate = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null);

export function pageResult(rows, total, { page, limit }) {
  return { data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
