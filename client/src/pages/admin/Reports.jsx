import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { EmptyState, ErrorState, Field, Loading, PageHeader, Pagination, Spinner } from '../../components/ui.jsx';
import { useFilters } from '../../hooks/useFilters.js';
import { useList } from '../../hooks/useList.js';
import { downloadCsv, get } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { fmtDateTime } from '../../utils/format.js';

const KEYS = ['type', 'borrower', 'college_id', 'program_id', 'category_id', 'equipment_id', 'status', 'date_from', 'date_to'];
const STATUS_BY_TYPE = {
  requests: ['pending', 'partially_approved', 'partially_rejected', 'approved', 'rejected', 'cancelled', 'released'],
  decisions: ['approved', 'partially_approved', 'partially_rejected', 'rejected'],
  accounts: ['pending', 'active', 'rejected', 'suspended'],
};
const HIDE = { inventory: ['borrower', 'college', 'program', 'dates'], availability: ['borrower', 'college', 'program', 'dates'], accounts: ['equipment', 'category'] };

export default function Reports() {
  const ui = useUi();
  const filters = useFilters(KEYS, { type: 'inventory' }, ['type']);
  const { values, page } = filters;
  const type = values.type;
  const [types, setTypes] = useState([]); const [colleges, setColleges] = useState([]); const [programs, setPrograms] = useState([]); const [categories, setCategories] = useState([]);
  const [exporting, setExporting] = useState(false); const [printRows, setPrintRows] = useState(null);
  useEffect(() => {
    get('/reports').then((r) => setTypes(r.data)).catch(() => {}); get('/colleges').then((r) => setColleges(r.data)).catch(() => {});
    get('/categories').then((r) => setCategories(r.data)).catch(() => {});
  }, []);
  useEffect(() => { if (!values.college_id) { setPrograms([]); return; } get(`/colleges/${values.college_id}/programs`).then((r) => setPrograms(r.data)).catch(() => {}); }, [values.college_id]);

  const filterParams = { borrower: values.borrower, college_id: values.college_id, program_id: values.program_id, category_id: values.category_id, status: values.status, date_from: values.date_from, date_to: values.date_to };
  const list = useList(`/reports/${type}`, { ...filterParams, page, limit: 25 });
  const hidden = HIDE[type] || [];
  const title = types.find((t) => t.id === type)?.title || 'Report';

  const exportCsv = async () => {
    setExporting(true);
    try { await downloadCsv(`/reports/${type}`, filterParams, `${type}-report-${new Date().toISOString().slice(0, 10)}.csv`); } catch (e) { ui.error(e.message); } finally { setExporting(false); }
  };
  const print = async () => {
    try { const r = await get(`/reports/${type}`, { ...filterParams, all: 1 }); setPrintRows(r); setTimeout(() => { window.print(); }, 150); } catch (e) { ui.error(e.message); }
  };
  useEffect(() => { const done = () => setPrintRows(null); window.addEventListener('afterprint', done); return () => window.removeEventListener('afterprint', done); }, []);

  const cols = list.extra?.columns || [];
  return (
    <>
      <PageHeader title="Reports" subtitle="Generate, export and print operational reports."
        actions={<><button className="btn btn-secondary" onClick={print}><Printer size={16} /> Print</button>
          <button className="btn btn-primary" onClick={exportCsv} disabled={exporting}>{exporting ? <Spinner /> : <Download size={16} />} Export CSV</button></>} />
      <div className="card no-print" style={{ marginBottom: 16 }}>
        <div className="filterbar"><div className="filter-row">
          <Field label="Report" className="f" htmlFor="rep-type"><select id="rep-type" className="select" style={{ minWidth: 230 }} value={type}
            onChange={(e) => { filters.clearAll(); filters.set({ type: e.target.value }); }}>{types.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></Field>
          {!hidden.includes('borrower') && <Field label="Borrower" className="f" htmlFor="rep-b"><input id="rep-b" className="input" placeholder="Name, email or ID" defaultValue={values.borrower} key={`b-${type}-${values.borrower}`}
            onBlur={(e) => filters.set({ borrower: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && filters.set({ borrower: e.currentTarget.value.trim() })} /></Field>}
          {!hidden.includes('college') && <Field label="College" className="f" htmlFor="rep-c"><select id="rep-c" className="select" value={values.college_id} onChange={(e) => filters.set({ college_id: e.target.value, program_id: '' })}>
            <option value="">All colleges</option>{colleges.map((c) => <option key={c.college_id} value={c.college_id}>{c.college_name}</option>)}</select></Field>}
          {!hidden.includes('program') && <Field label="Program" className="f" htmlFor="rep-p"><select id="rep-p" className="select" disabled={!values.college_id} value={values.program_id} onChange={(e) => filters.set({ program_id: e.target.value })}>
            <option value="">All programs</option>{programs.map((p) => <option key={p.program_id} value={p.program_id}>{p.program_name}</option>)}</select></Field>}
          {!hidden.includes('category') && <Field label="Category" className="f" htmlFor="rep-cat"><select id="rep-cat" className="select" value={values.category_id} onChange={(e) => filters.set({ category_id: e.target.value })}>
            <option value="">All categories</option>{categories.map((c) => <option key={c.category_id} value={c.category_id}>{c.category_name}</option>)}</select></Field>}
          {STATUS_BY_TYPE[type] && <Field label="Status" className="f" htmlFor="rep-s"><select id="rep-s" className="select" value={values.status} onChange={(e) => filters.set({ status: e.target.value })}>
            <option value="">All statuses</option>{STATUS_BY_TYPE[type].map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</option>)}</select></Field>}
          {!hidden.includes('dates') && <><Field label="From" className="f date" htmlFor="rep-df"><input id="rep-df" type="date" className="input" value={values.date_from} onChange={(e) => filters.set({ date_from: e.target.value })} /></Field>
            <Field label="To" className="f date" htmlFor="rep-dt"><input id="rep-dt" type="date" className="input" value={values.date_to} onChange={(e) => filters.set({ date_to: e.target.value })} /></Field></>}
          {filters.active.length > 0 && <button className="btn btn-ghost" onClick={filters.clearAll}>Clear all</button>}
        </div></div>
      </div>

      <div className="card no-print">
        <div className="card-head"><h2>{title}</h2><span className="result-count">{list.loading ? 'Loading…' : `${list.total} row${list.total === 1 ? '' : 's'}${list.extra?.generatedAt ? ` · generated ${fmtDateTime(list.extra.generatedAt)}` : ''}`}</span></div>
        {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.rows.length ? <Loading rows={6} />
          : !list.rows.length ? <EmptyState title="No data for this report" message="Try changing or clearing the filters." />
            : <div className="table-wrap"><table className="data"><thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
              <tbody>{list.rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key}>{r[c.key] ?? '—'}</td>)}</tr>)}</tbody></table></div>}
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={25} onPage={filters.setPage} />
      </div>

      {printRows && (
        <div className="print-area">
          <h1>{printRows.title}</h1>
          <p>Campus Equipment Borrowing and Inventory System · Generated {fmtDateTime(printRows.generatedAt)} · {printRows.total} row(s){printRows.truncated ? ' (truncated)' : ''}</p>
          <table><thead><tr>{printRows.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
            <tbody>{printRows.data.map((r, i) => <tr key={i}>{printRows.columns.map((c) => <td key={c.key}>{r[c.key] ?? ''}</td>)}</tr>)}</tbody></table>
        </div>)}
    </>
  );
}
