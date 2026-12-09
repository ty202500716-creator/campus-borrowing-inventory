import { useEffect, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';

/**
 * Server-side filter bar: debounced search, selects/dates, sort, removable chips, "Clear all" and a result count.
 * `filters` is the object returned by useFilters().
 * fields: [{ key, label, type: 'select' | 'date', options: [{value,label}], all: 'All statuses' }]
 */
export default function FilterBar({ filters, fields = [], sorts, searchPlaceholder = 'Search…', total, loading, noSearch, children }) {
  const { values, set, clearAll, active } = filters;
  const [text, setText] = useState(values.q || '');
  const [open, setOpen] = useState(false);
  const first = useRef(true);

  // Debounce the search box so the server is not queried on every keystroke.
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const t = setTimeout(() => { if (text.trim() !== (values.q || '')) set({ q: text.trim() }); }, 400);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  // Keep the box in sync when the URL changes elsewhere (chip removed, Clear all, back button).
  useEffect(() => { if ((values.q || '') !== text.trim()) setText(values.q || ''); /* eslint-disable-next-line */ }, [values.q]);

  const labelFor = (k) => {
    if (k === 'q') return `Search: “${values.q}”`;
    const f = fields.find((x) => x.key === k);
    if (!f) return `${k}: ${values[k]}`;
    const opt = f.options?.find((o) => String(o.value) === String(values[k]));
    return `${f.label}: ${opt ? opt.label : values[k]}`;
  };

  return (
    <div className="filterbar">
      <div className={`filter-row collapsible ${open ? 'open' : ''}`}>
        {!noSearch && (
          <div className="search field">
            <div className="input-icon">
              <Search size={16} />
              <input className="input" type="search" value={text} placeholder={searchPlaceholder} aria-label="Search" onChange={(e) => setText(e.target.value)} />
              {text && <button type="button" className="btn btn-ghost btn-icon btn-sm clear" aria-label="Clear search" onClick={() => { setText(''); set({ q: '' }); }}><X size={14} /></button>}
            </div>
          </div>
        )}
        <button type="button" className="btn btn-secondary filter-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <SlidersHorizontal size={15} /> Filters{active.filter((k) => k !== 'q').length ? ` (${active.filter((k) => k !== 'q').length})` : ''}
        </button>
        {fields.map((f) => (
          <div key={f.key} className={`f field ${f.type === 'date' ? 'date' : ''}`}>
            <label htmlFor={`flt-${f.key}`}>{f.label}</label>
            {f.type === 'date' ? (
              <input id={`flt-${f.key}`} type="date" className="input" value={values[f.key] || ''} onChange={(e) => set({ [f.key]: e.target.value })} />
            ) : (
              <select id={`flt-${f.key}`} className="select" value={values[f.key] || ''} disabled={f.disabled} onChange={(e) => set({ [f.key]: e.target.value, ...(f.resets || {}) })}>
                <option value="">{f.all || 'All'}</option>
                {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
          </div>
        ))}
        {sorts && (
          <div className="f field">
            <label htmlFor="flt-sort">Sort by</label>
            <select id="flt-sort" className="select" value={values.sort || sorts[0].value} onChange={(e) => set({ sort: e.target.value })}>
              {sorts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        )}
        {children}
      </div>
      <div className="row-between">
        <div className="chips">
          {active.map((k) => (
            <span key={k} className="chip">{labelFor(k)}<button type="button" aria-label={`Remove filter ${k}`} onClick={() => set({ [k]: '' })}><X size={12} /></button></span>
          ))}
          {active.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll}>Clear all</button>}
        </div>
        <span className="result-count" aria-live="polite">{loading ? 'Loading…' : `${total ?? 0} result${total === 1 ? '' : 's'}`}</span>
      </div>
    </div>
  );
}
