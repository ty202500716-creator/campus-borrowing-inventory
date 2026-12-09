import { useEffect, useMemo, useState } from 'react';
import { Check, Pause, Play, X } from 'lucide-react';
import { Alert, DetailList, PageHeader, Pagination, Spinner, StatusBadge, Tabs, Badge } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { useDetailNavigation, useFilters } from '../../hooks/useFilters.js';
import { useList, useRecord } from '../../hooks/useList.js';
import { get, post } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { fmtDateTime, initials } from '../../utils/format.js';

const KEYS = ['tab', 'q', 'status', 'college_id', 'program_id', 'department', 'sort', 'user', 'include_archived'];
const FILTER_KEYS = ['q', 'status', 'college_id', 'program_id', 'department', 'sort'];
const DEFAULTS = { tab: 'all', sort: 'newest' };
const IGNORE = ['tab', 'user'];
const SORTS = [{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'name_desc', label: 'Name Z–A' }, { value: 'email', label: 'Email' }, { value: 'status', label: 'Status' }];
const STATUSES = ['pending', 'active', 'rejected', 'suspended'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }));

export default function Accounts() {
  const ui = useUi();
  const filters = useFilters(KEYS, DEFAULTS, IGNORE);
  const detailNavigation = useDetailNavigation(filters);
  const { values, page } = filters;
  const [summary, setSummary] = useState(null);
  const [colleges, setColleges] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [departments, setDepartments] = useState([]);

  const loadSummary = () => get('/users/summary').then(setSummary).catch(() => {});
  useEffect(() => {
    const refreshSummary = () => loadSummary();
    loadSummary();
    get('/colleges').then((r) => setColleges(r.data)).catch(() => {});
    get('/users/departments').then((r) => setDepartments(r.data)).catch(() => {});
    window.addEventListener('data:refresh', refreshSummary);
    return () => window.removeEventListener('data:refresh', refreshSummary);
  }, []);
  useEffect(() => {
    if (!values.college_id) { setPrograms([]); return; }
    get(`/colleges/${values.college_id}/programs`).then((r) => setPrograms(r.data)).catch(() => {});
  }, [values.college_id]);

  const params = { tab: values.tab, q: values.q, status: values.status, college_id: values.college_id, program_id: values.program_id, department: values.department, sort: values.sort, page, limit: 10, include_archived: values.include_archived === 'true' };
  const list = useList('/users', params);

  const fields = useMemo(() => [
    ...(values.tab === 'pending' ? [] : [{ key: 'status', label: 'Status', all: 'All statuses', options: STATUSES }]),
    { key: 'college_id', label: 'College', all: 'All colleges', options: colleges.map((c) => ({ value: c.college_id, label: c.college_name })), resets: { program_id: '' } },
    ...(values.tab !== 'staff' ? [{ key: 'program_id', label: 'Program', all: 'All programs', disabled: !values.college_id, options: programs.map((p) => ({ value: p.program_id, label: p.program_name })) }] : []),
    ...(values.tab !== 'students' ? [{ key: 'department', label: 'Department', all: 'All departments', options: departments.map((d) => ({ value: d, label: d })) }] : []),
  ], [values.tab, values.college_id, colleges, programs, departments]);

  const changed = () => list.reload();
  const quick = async (e, u, action) => {
    e.stopPropagation();
    if (action === 'approve') {
      try { const r = await post(`/users/${u.user_id}/approve`); ui.success(r.message); changed(); } catch (err) { ui.error(err.message); }
    } else openAction(u, action);
  };
  const [actionFor, setActionFor] = useState(null);
  const openAction = (u, action, refreshRecord) => setActionFor({ u, action, refreshRecord });

  const cols = [
    { key: 'name', label: 'Name', render: (u) => (
      <div className="cell-flex"><span className="avatar">{initials(u.full_name)}</span><div><div className="cell-main">{u.full_name}</div><div className="cell-sub">{u.email}</div></div></div>) },
    { key: 'role', label: 'Role', render: (u) => <Badge tone={u.role === 'student' ? 'info' : 'brand'}>{u.role_name}</Badge> },
    { key: 'id', label: 'ID number', render: (u) => <div><span className="mono">{u.id_number}</span>{u.role === 'staff' && u.position_title && <div className="cell-sub">{u.position_title}</div>}</div> },
    { key: 'college', label: 'College', render: (u) => <div><div>{u.college_code || u.college_name || '—'}</div><div className="cell-sub">{u.program_name || u.department || '—'}</div></div> },
    { key: 'status', label: 'Status', render: (u) => <div className="row nowrap"><StatusBadge status={u.account_status} />{u.is_archived && <Badge>Archived</Badge>}</div> },
    { key: 'created', label: 'Registered', nowrap: true, render: (u) => fmtDateTime(u.created_at) },
    { key: 'actions', label: 'Actions', hideLabel: true, render: (u) => (
      <div className="row nowrap" style={{ justifyContent: 'flex-end' }}>
        {!u.is_archived && u.account_status === 'pending' && (<>
          <button className="btn btn-success btn-sm" onClick={(e) => quick(e, u, 'approve')}><Check size={14} /> Approve</button>
          <button className="btn btn-danger-outline btn-sm" onClick={(e) => quick(e, u, 'reject')}><X size={14} /> Reject</button></>)}
        {!u.is_archived && u.account_status === 'active' && <button className="btn btn-secondary btn-sm" onClick={(e) => quick(e, u, 'suspend')}><Pause size={14} /> Suspend</button>}
        {!u.is_archived && u.account_status === 'suspended' && <button className="btn btn-secondary btn-sm" onClick={(e) => quick(e, u, 'reactivate')}><Play size={14} /> Reactivate</button>}
      </div>) },
  ];

  const tabs = [{ value: 'all', label: 'All Accounts', count: summary?.all }, { value: 'students', label: 'Students', count: summary?.students },
    { value: 'staff', label: 'Staff', count: summary?.staff }, { value: 'pending', label: 'Pending Approval', count: summary?.pending }];

  return (
    <>
      <PageHeader title="Account Management" subtitle="Review registrations and manage student and staff accounts." />
      <Tabs tabs={tabs} value={values.tab} onChange={(t) => { filters.clearAll(); filters.set({ tab: t, user: '' }); }} />
      <div className="card">
        <FilterBar filters={{ ...filters, active: filters.active.filter((k) => FILTER_KEYS.includes(k)) }} fields={fields} sorts={SORTS}
          searchPlaceholder="Search name, email or ID number…" total={list.total} loading={list.loading} />
        <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(u) => u.user_id}
          filtered={filters.active.length > 0} onRowClick={(u) => detailNavigation.open({ user: u.user_id })} />
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
      </div>
      {values.user && <AccountDrawer id={values.user} onClose={() => detailNavigation.close('user')} onAction={openAction} />}
      {actionFor && <ActionModal
        {...actionFor}
        onClose={() => setActionFor(null)}
        onDone={() => {
          actionFor.refreshRecord?.();
          setActionFor(null);
          changed();
        }}
      />}
    </>
  );
}

function AccountDrawer({ id, onClose, onAction }) {
  const { data: u, loading, error, reload } = useRecord(`/users/${id}`);
  return (
    <Modal variant="centered" title="Account details" onClose={onClose} onBack={onClose}>
      {loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
        <div className="stack">
          <div className="row"><span className="avatar lg">{initials(u.full_name)}</span>
            <div><h2>{u.full_name}</h2><div className="row" style={{ gap: 6 }}><Badge tone="brand">{u.role_name}</Badge><StatusBadge status={u.account_status} /></div></div></div>
          {u.is_archived && <Alert tone="warning">Archived test account. Sign-in is disabled; borrowing and audit history is retained.</Alert>}
          {u.account_status === 'rejected' && u.rejection_reason && <Alert tone="error"><strong>Rejection reason:</strong> {u.rejection_reason}</Alert>}
          {u.account_status === 'suspended' && u.rejection_reason && <Alert tone="warning"><strong>Suspension reason:</strong> {u.rejection_reason}</Alert>}
            {u.active_borrowings > 0 && <Alert tone="warning">Has unreturned items. This borrower must return all released equipment before making a new request.</Alert>}
          <DetailList items={[
            ['Email', u.email], ['Phone', u.phone_number], ['Gender', u.gender || '—'], [u.role === 'student' ? 'Student no.' : 'Staff no.', <span className="mono">{u.id_number}</span>],
            ['College', u.college_name], u.role === 'student' && ['Program', u.program_name], u.role === 'student' && ['Year level', u.year_level],
            u.role === 'staff' && ['Position / Designation', u.position_title || 'Not provided'],
            ['Registered', fmtDateTime(u.created_at)], ['Last sign-in', fmtDateTime(u.last_login_at)],
            u.reviewed_at && ['Reviewed', `${fmtDateTime(u.reviewed_at)}${u.reviewed_by_name ? ` by ${u.reviewed_by_name}` : ''}`],
            ['Total requests', u.total_requests], ['Active borrowings', u.active_borrowings]]} />
          <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
            {!u.is_archived && u.account_status === 'pending' && (<>
              <button className="btn btn-success" onClick={() => onAction(u, 'approve', reload)}><Check size={16} /> Approve</button>
              <button className="btn btn-danger-outline" onClick={() => onAction(u, 'reject', reload)}><X size={16} /> Reject</button></>)}
            {!u.is_archived && u.account_status === 'active' && <button className="btn btn-secondary" onClick={() => onAction(u, 'suspend', reload)}><Pause size={16} /> Suspend</button>}
            {!u.is_archived && u.account_status === 'suspended' && <button className="btn btn-secondary" onClick={() => onAction(u, 'reactivate', reload)}><Play size={16} /> Reactivate</button>}
            <button className="btn btn-ghost" onClick={reload}>Refresh</button>
          </div>
        </div>)}
    </Modal>
  );
}

const COPY = {
  approve: { title: 'Approve account', verb: 'Approve', url: (id) => `/users/${id}/approve`, body: () => ({}), ask: false, cls: 'btn-success' },
  reject: { title: 'Reject registration', verb: 'Reject', url: (id) => `/users/${id}/reject`, body: (r) => ({ reason: r }), ask: 'Reason (optional, shown to the applicant)', cls: 'btn-danger' },
  suspend: { title: 'Suspend account', verb: 'Suspend', url: (id) => `/users/${id}/status`, body: (r) => ({ status: 'suspended', reason: r }), ask: 'Reason (optional)', cls: 'btn-danger' },
  reactivate: { title: 'Reactivate account', verb: 'Reactivate', url: (id) => `/users/${id}/status`, body: () => ({ status: 'active' }), ask: false, cls: 'btn-primary' },
};

function ActionModal({ u, action, onClose, onDone }) {
  const c = COPY[action];
  const ui = useUi();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { const r = await post(c.url(u.user_id), c.body(reason)); ui.success(r.message); onDone(); } catch (e) { ui.error(e.message); setBusy(false); }
  };
  return (
    <Modal title={c.title} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className={`btn ${c.cls}`} disabled={busy} onClick={run}>{busy && <Spinner />} {c.verb}</button></>}>
      <div className="stack-sm">
        <p>{c.verb} the account of <strong>{u.full_name}</strong> ({u.email})?</p>
        {action === 'suspend' && <p className="small muted">They will be signed out and unable to use the system until reactivated. Equipment they already borrowed stays on record.</p>}
        {c.ask && <div className="field"><label htmlFor="act-reason">{c.ask}</label><textarea id="act-reason" className="textarea" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
      </div>
    </Modal>
  );
}
