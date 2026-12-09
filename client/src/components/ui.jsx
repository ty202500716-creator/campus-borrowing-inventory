import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { STATUS_STYLES } from '../utils/constants.js';

export function StatusBadge({ status, label }) {
  const [tone, text] = STATUS_STYLES[status] || ['neutral', status || '—'];
  return <span className={`badge badge-${tone}`}>{label || text}</span>;
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row no-print">{actions}</div>}
    </div>
  );
}

export function BackButton({ onClick, className = '' }) {
  return (
    <button type="button" className={`back-arrow ${className}`} onClick={onClick} aria-label="Go back">
      <ArrowLeft size={18} aria-hidden="true" />
    </button>
  );
}

export function Spinner({ size = 16 }) { return <Loader2 size={size} className="spin" aria-hidden="true" />; }

export function Loading({ rows = 4 }) {
  return (
    <div className="loading-block" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton" style={{ height: 18, width: `${92 - i * 9}%` }} />)}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', message, action }) {
  return (
    <div className="empty">
      <div className="ico"><Icon size={26} /></div>
      <h3>{title}</h3>
      {message && <p className="small">{message}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="empty">
      <div className="ico" style={{ background: 'var(--error-bg)', color: 'var(--error)' }}><AlertCircle size={26} /></div>
      <h3>Could not load this data</h3>
      <p className="small">{message}</p>
      {onRetry && <button className="btn btn-secondary btn-sm" style={{ marginTop: 14 }} onClick={onRetry}><RefreshCw size={14} /> Try again</button>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={`tab ${value === t.value ? 'active' : ''}`} onClick={() => onChange(t.value)}>
          {t.icon && <t.icon size={16} />}{t.label}
          {t.count !== undefined && t.count !== null && <span className="pill">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function StatCard({ icon: Icon, label, value, sub, tone, to }) {
  const inner = (
    <>
      <div className={`ico ${tone || ''}`}><Icon size={21} /></div>
      <div>
        <div className="num">{value ?? '—'}</div>
        <div className="lbl">{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
    </>
  );
  return to ? <Link className="card stat" to={to}>{inner}</Link> : <div className="card stat">{inner}</div>;
}

export function Pagination({ page, totalPages, total, limit, onPage }) {
  if (!total) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  const nums = [];
  const add = (n) => { if (n >= 1 && n <= totalPages && !nums.includes(n)) nums.push(n); };
  [1, page - 1, page, page + 1, totalPages].forEach(add);
  nums.sort((a, b) => a - b);
  const out = [];
  nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) out.push(`gap${n}`); out.push(n); });
  return (
    <div className="pagination no-print">
      <span>Showing {from}–{to} of {total}</span>
      {totalPages > 1 && (
        <div className="pages">
          <button className="page-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
          {out.map((n) => (typeof n === 'string'
            ? <span key={n} className="muted">…</span>
            : <button key={n} className={`page-btn ${n === page ? 'active' : ''}`} onClick={() => onPage(n)} aria-current={n === page ? 'page' : undefined}>{n}</button>))}
          <button className="page-btn" disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
        </div>
      )}
    </div>
  );
}

/** Label + control + error wrapper. `error` is a string. */
export function Field({ label, required, error, hint, children, className = '', htmlFor }) {
  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      {label && <label htmlFor={htmlFor}>{label}{required && <span className="req"> *</span>}</label>}
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function Alert({ tone = 'info', children, icon: Icon = AlertCircle }) {
  return <div className={`alert alert-${tone}`} role={tone === 'error' ? 'alert' : undefined}><Icon size={16} /><div>{children}</div></div>;
}

export function Section({ title, children, actions }) {
  return (
    <section className="stack-sm">
      <div className="row-between"><div className="section-title" style={{ margin: 0 }}>{title}</div>{actions}</div>
      {children}
    </section>
  );
}

export function DetailList({ items }) {
  return (
    <dl className="detail-list">
      {items.filter(Boolean).map(([k, v]) => (<div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v ?? '—'}</dd></div>))}
    </dl>
  );
}
