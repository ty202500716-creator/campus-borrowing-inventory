import { useEffect, useState } from 'react';
import { PageHeader, Pagination } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { useFilters } from '../../hooks/useFilters.js';
import { useList } from '../../hooks/useList.js';
import { get } from '../../api/client.js';
import { fmtDateTime, titleCase } from '../../utils/format.js';

const KEYS = ['q', 'action', 'entity_type', 'from', 'to'];

export default function AuditLogs() {
  const filters = useFilters(KEYS);
  const { values, page } = filters;
  const [actions, setActions] = useState([]);
  const [detail, setDetail] = useState(null);
  useEffect(() => { get('/audit-logs/actions').then((r) => setActions(r.data)).catch(() => {}); }, []);
  const list = useList('/audit-logs', { ...values, page, limit: 20 });
  const entities = [...new Set(actions.map((a) => a.split('.')[0]))];
  const cols = [
    { key: 't', label: 'When', nowrap: true, render: (a) => fmtDateTime(a.created_at) },
    { key: 'u', label: 'User', render: (a) => a.user_name || <span className="muted">System</span> },
    { key: 'a', label: 'Action', render: (a) => <span className="mono">{a.action}</span> },
    { key: 'e', label: 'Record', render: (a) => `${titleCase(a.entity_type || '')}${a.entity_id ? ` #${a.entity_id}` : ''}` },
    { key: 'd', label: 'Details', render: (a) => <span className="small muted truncate" style={{ display: 'inline-block', maxWidth: 320 }}>{a.details ? JSON.stringify(a.details) : '—'}</span> },
  ];
  return (
    <>
      <PageHeader title="Audit Logs" subtitle="A permanent, read-only record of important actions. Entries cannot be edited or deleted." />
      <div className="card">
        <FilterBar filters={filters} searchPlaceholder="Search action, user or details…" total={list.total} loading={list.loading}
          fields={[{ key: 'action', label: 'Action', all: 'All actions', options: actions.map((a) => ({ value: a, label: a })) },
            { key: 'entity_type', label: 'Record type', all: 'All records', options: entities.map((e) => ({ value: e, label: titleCase(e) })) },
            { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]} />
        <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(a) => a.audit_id} filtered={filters.active.length > 0} onRowClick={setDetail} />
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={20} onPage={filters.setPage} />
      </div>
      {detail && (
        <Modal title="Audit entry" subtitle={`#${detail.audit_id} · ${fmtDateTime(detail.created_at)}`} onClose={() => setDetail(null)} onBack={() => setDetail(null)}>
          <dl className="detail-list"><dt>User</dt><dd>{detail.user_name || 'System'}</dd><dt>Action</dt><dd className="mono">{detail.action}</dd><dt>Record</dt><dd>{detail.entity_type} {detail.entity_id}</dd><dt>IP address</dt><dd>{detail.ip_address || '—'}</dd></dl>
          <pre className="mono" style={{ background: 'var(--bg)', padding: 12, borderRadius: 8, overflow: 'auto', marginTop: 12, fontSize: 12 }}>{JSON.stringify(detail.details, null, 2)}</pre>
        </Modal>)}
    </>
  );
}
