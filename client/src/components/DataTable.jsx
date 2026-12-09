import { SearchX } from 'lucide-react';
import { EmptyState, ErrorState, Loading } from './ui.jsx';

/** columns: [{ key, label, render(row), className, nowrap, hideLabel }]. Stacks into cards on phones. */
export default function DataTable({ columns, rows, loading, error, onRetry, onRowClick, rowKey, empty, filtered }) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (loading && !rows.length) return <Loading rows={5} />;
  if (!rows.length) {
    return empty || <EmptyState icon={SearchX} title={filtered ? 'No matching results' : 'Nothing to show'} message={filtered ? 'Try changing or clearing the filters.' : undefined} />;
  }
  return (
    <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
      <table className="data stack-mobile">
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.className}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className={onRowClick ? 'clickable' : ''} onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onRowClick(r);
                }
              } : undefined}
              role={onRowClick ? 'link' : undefined}
              tabIndex={onRowClick ? 0 : undefined}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.hideLabel ? undefined : c.label} className={`${c.className || ''} ${c.nowrap ? 'nowrap' : ''}`}>{c.render ? c.render(r) : r[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
