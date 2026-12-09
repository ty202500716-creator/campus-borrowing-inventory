import { AlertTriangle } from 'lucide-react';
import { EmptyState, PageHeader, Pagination, StatCard } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import TransactionDrawer from './TransactionDrawer.jsx';
import { useBorrowerFilters } from './BorrowingManagement.jsx';
import { useDetailNavigation, useFilters } from '../../hooks/useFilters.js';
import { useList } from '../../hooks/useList.js';
import { fmtDate } from '../../utils/format.js';
import { StatusBadge } from '../../components/ui.jsx';
import { BORROWING_STATUS_LABELS } from '../../utils/constants.js';

const KEYS = ['q', 'college_id', 'program_id', 'department', 'due_from', 'due_to', 'sort', 'transaction'];
const SORTS = [{ value: 'most_overdue', label: 'Most overdue' }, { value: 'due_date', label: 'Oldest due date' }, { value: 'borrower', label: 'Borrower name' }, { value: 'outstanding', label: 'Most outstanding' }];

export default function Overdue() {
  const filters = useFilters(KEYS, { sort: 'most_overdue' }, ['transaction']);
  const detailNavigation = useDetailNavigation(filters);
  const { values, page } = filters;
  const bf = useBorrowerFilters(values);
  const list = useList('/transactions', { overdue: 1, q: values.q, college_id: values.college_id, program_id: values.program_id, department: values.department,
    due_from: values.due_from, due_to: values.due_to, sort: values.sort || 'most_overdue', page, limit: 10 });
  const worst = list.rows[0]?.days_overdue;
  const cols = [
    { key: 'c', label: 'Borrowing', render: (t) => <div><div className="cell-main">{t.transaction_code}</div><div className="cell-sub">{t.request_code}</div></div> },
    { key: 'b', label: 'Borrower', render: (t) => <div><div className="cell-main">{t.borrower_name}</div><div className="cell-sub">{t.borrower_id_number} · {t.borrower_email}{t.borrower_phone ? ` · ${t.borrower_phone}` : ''}</div></div> },
    { key: 'i', label: 'Outstanding equipment', render: (t) => <div className="small">{(t.items || []).filter((i) => i.outstanding > 0).map((i) => `${i.equipment_name} ×${i.outstanding}`).join(', ')}</div> },
    { key: 'd', label: 'Due', nowrap: true, render: (t) => fmtDate(t.due_date) },
    { key: 'o', label: 'Days overdue', render: (t) => <span className="badge badge-error">{t.days_overdue} day{t.days_overdue === 1 ? '' : 's'}</span> },
    { key: 's', label: 'Status', render: (t) => <StatusBadge status={t.display_status} label={BORROWING_STATUS_LABELS[t.display_status]} /> },
  ];
  return (
    <>
      <PageHeader title="Overdue Monitoring" subtitle="Borrowings that passed their due date with equipment still outstanding." />
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <StatCard icon={AlertTriangle} label="Overdue borrowings" value={list.total} tone={list.total ? 'bad' : 'good'} />
        <StatCard icon={AlertTriangle} label="Longest overdue (in this view)" value={worst ? `${worst} d` : '—'} tone={worst ? 'warn' : 'good'} />
      </div>
      <div className="card">
        <FilterBar filters={filters} fields={[...bf, { key: 'due_from', label: 'Due from', type: 'date' }, { key: 'due_to', label: 'Due to', type: 'date' }]} sorts={SORTS}
          searchPlaceholder="Search borrower, ID number, equipment, code…" total={list.total} loading={list.loading} />
        <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(t) => t.transaction_id} filtered={filters.active.length > 0}
          onRowClick={(t) => detailNavigation.open({ transaction: t.transaction_id })} empty={<EmptyState title="Nothing is overdue" message="All borrowed equipment is within its due date." />} />
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
      </div>
      {values.transaction && <TransactionDrawer id={values.transaction} onClose={() => detailNavigation.close('transaction')} onChanged={list.reload} />}
    </>
  );
}
