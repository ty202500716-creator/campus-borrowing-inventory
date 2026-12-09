import { useEffect, useState } from 'react';
import { Check, PackageCheck, X } from 'lucide-react';
import { Alert, Badge, DetailList, EmptyState, Field, PageHeader, Pagination, Section, Spinner, StatusBadge, Tabs } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { PhotoGallery, SubmissionView } from '../../components/Photos.jsx';
import { ItemThumb } from '../../components/Borrowing.jsx';
import RequestProgress from '../../components/RequestProgress.jsx';
import TransactionDrawer from './TransactionDrawer.jsx';
import { useDetailNavigation, useFilters } from '../../hooks/useFilters.js';
import { useList, useRecord } from '../../hooks/useList.js';
import { get, post } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { BORROWING_STATUS_LABELS, BORROWING_STATUS_OPTIONS, CONDITIONS } from '../../utils/constants.js';
import { fmtDate, fmtDateTime, localInputToIso, nowLocalInput } from '../../utils/format.js';

const KEYS = ['tab', 'view', 'q', 'status', 'stage', 'college_id', 'program_id', 'department', 'request_from', 'request_to', 'borrow_from', 'borrow_to', 'release_from', 'release_to',
  'due_from', 'due_to', 'from', 'to', 'sort', 'equipment_id', 'request', 'transaction'];
const DEFAULTS = { tab: 'requests', sort: '' };
const IGNORE = ['tab', 'view', 'request', 'transaction'];
const REQ_SORTS = [{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'borrow_date', label: 'Borrow date' }, { value: 'due_date', label: 'Return date' }, { value: 'updated', label: 'Recently updated' }, { value: 'status', label: 'Status' }];
const TX_SORTS = [{ value: 'due_date', label: 'Due date (soonest)' }, { value: 'most_overdue', label: 'Most overdue' }, { value: 'newest', label: 'Newest release' }, { value: 'oldest', label: 'Oldest release' }, { value: 'borrower', label: 'Borrower name' }, { value: 'outstanding', label: 'Most outstanding' }];

export function useBorrowerFilters(values) {
  const [colleges, setColleges] = useState([]); const [programs, setPrograms] = useState([]); const [departments, setDepartments] = useState([]);
  useEffect(() => { get('/colleges').then((r) => setColleges(r.data)).catch(() => {}); get('/users/departments').then((r) => setDepartments(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    if (!values.college_id) { setPrograms([]); return; }
    get(`/colleges/${values.college_id}/programs`).then((r) => setPrograms(r.data)).catch(() => {});
  }, [values.college_id]);
  return [
    { key: 'college_id', label: 'College', all: 'All colleges', options: colleges.map((c) => ({ value: c.college_id, label: c.college_name })), resets: { program_id: '' } },
    { key: 'program_id', label: 'Program', all: 'All programs', disabled: !values.college_id, options: programs.map((p) => ({ value: p.program_id, label: p.program_name })) },
    { key: 'department', label: 'Department', all: 'All departments', options: departments.map((d) => ({ value: d, label: d })) },
  ];
}

export default function BorrowingManagement() {
  const filters = useFilters(KEYS, DEFAULTS, IGNORE);
  const detailNavigation = useDetailNavigation(filters);
  const { values } = filters;
  const tab = values.tab;
  const tabs = [{ value: 'requests', label: 'Requests' }, { value: 'active', label: 'Active Borrowings' }, { value: 'releases', label: 'Releases' }, { value: 'returns', label: 'Returns' }];
  const [tick, setTick] = useState(0);
  const refresh = () => { setTick((t) => t + 1); window.dispatchEvent(new Event('counts:refresh')); };
  const openRequest = (r) => detailNavigation.open({ request: r.request_id });
  const openTx = (t) => detailNavigation.open({ transaction: t.transaction_id });

  return (
    <>
      <PageHeader title="Borrowing Management" subtitle="Review requests, release equipment and confirm returns." />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { filters.clearAll(); filters.set({ tab: t, view: '', request: '', transaction: '' }); }} />
      {(tab === 'requests' || tab === 'releases') && <RequestsTab key={tab} mode={tab} filters={filters} tick={tick} onOpen={openRequest} />}
      {tab === 'active' && <ActiveTab filters={filters} tick={tick} onOpen={openTx} />}
      {tab === 'returns' && <ReturnsTab filters={filters} tick={tick} onOpen={openTx} />}
      {values.request && <RequestDrawer id={values.request} onClose={() => detailNavigation.close('request')} onChanged={refresh}
        onOpenTx={(id) => detailNavigation.open({ request: '', tab: 'active', transaction: id })}
        onOpenRequest={(id) => detailNavigation.open({ request: id })} />}
      {values.transaction && <TransactionDrawer id={values.transaction} onClose={() => detailNavigation.close('transaction')} onChanged={refresh} />}
    </>
  );
}

function itemsText(items) { return (items || []).map((i) => `${i.equipment_name} ×${i.quantity}`).join(', '); }

function RequestsTab({ mode, filters, tick, onOpen }) {
  const { values, page } = filters;
  const bf = useBorrowerFilters(values);
  const { data: selectedEquipment } = useRecord(values.equipment_id ? `/equipment/${values.equipment_id}` : null);
  const releases = mode === 'releases';
  const params = { q: values.q, status: releases ? 'releaseable' : values.status, stage: releases ? values.stage : '', college_id: values.college_id, program_id: values.program_id, department: values.department,
    request_from: values.request_from, request_to: values.request_to, borrow_from: values.borrow_from, borrow_to: values.borrow_to, equipment_id: values.equipment_id,
    sort: values.sort || 'newest', page, limit: 10, tick };
  const list = useList('/requests', params);
  const fields = [
    releases ? { key: 'stage', label: 'Release stage', all: 'All stages', options: [{ value: 'ready_to_release', label: 'Ready to release' }] }
      : { key: 'status', label: 'Status', all: 'All statuses', options: BORROWING_STATUS_OPTIONS },
    ...bf,
    { key: 'request_from', label: 'Requested from', type: 'date' }, { key: 'request_to', label: 'Requested to', type: 'date' },
    { key: 'borrow_from', label: 'Borrow date from', type: 'date' }, { key: 'borrow_to', label: 'Borrow date to', type: 'date' },
    ...(values.equipment_id ? [{ key: 'equipment_id', label: 'Equipment', all: 'All equipment', options: [{
      value: values.equipment_id,
      label: selectedEquipment && Number(selectedEquipment.equipment_id) === Number(values.equipment_id)
        ? `${selectedEquipment.equipment_name} (${selectedEquipment.equipment_code})` : values.equipment_id,
    }] }] : []),
  ];
  const cols = [
    { key: 'code', label: 'Request', render: (r) => <div><div className="cell-main">{r.request_code}</div><div className="cell-sub">{fmtDateTime(r.requested_date)}</div></div> },
    { key: 'b', label: 'Borrower', render: (r) => <div><div className="cell-main">{r.borrower_name}</div><div className="cell-sub">{r.borrower_role} · {r.borrower_id_number}</div></div> },
    { key: 'i', label: 'Equipment', render: (r) => <div style={{ maxWidth: 280 }} className="small">{itemsText(r.items)}</div> },
    { key: 'd', label: 'Borrow → Return', nowrap: true, render: (r) => <span className="small">{fmtDate(r.intended_borrow_date)} → {fmtDate(r.requested_due_date)}</span> },
    { key: 's', label: 'Status', render: (r) => <StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} /> },
  ];
  return (
    <div className="card">
      <FilterBar filters={filters} fields={fields} sorts={REQ_SORTS} searchPlaceholder="Search request code, borrower, ID number, equipment…" total={list.total} loading={list.loading} />
      <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(r) => r.request_id} onRowClick={onOpen} filtered={filters.active.length > 0}
        empty={<EmptyState title={releases ? 'Nothing waiting for release' : 'No requests yet'} message={releases ? 'Approved requests appear here until the equipment is released.' : undefined} />} />
      <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
    </div>
  );
}

function txCols() {
  return [
    { key: 'c', label: 'Borrowing', render: (t) => <div><div className="cell-main">{t.transaction_code}</div><div className="cell-sub">{t.request_code}</div></div> },
    { key: 'b', label: 'Borrower', render: (t) => <div><div className="cell-main">{t.borrower_name}</div><div className="cell-sub">{t.borrower_role} · {t.borrower_id_number}</div></div> },
    { key: 'i', label: 'Equipment', render: (t) => <div className="small" style={{ maxWidth: 260 }}>{(t.items || []).map((i) => `${i.equipment_name} ×${i.released}`).join(', ')}</div> },
    { key: 'r', label: 'Released', nowrap: true, render: (t) => fmtDate(t.release_date) },
    { key: 'd', label: 'Due', nowrap: true, render: (t) => fmtDate(t.due_date) },
    { key: 'o', label: 'Outstanding', render: (t) => `${t.outstanding_qty} / ${t.released_qty}` },
    { key: 's', label: 'Status', render: (t) => <StatusBadge status={t.display_status} label={BORROWING_STATUS_LABELS[t.display_status]} /> },
  ];
}

function ActiveTab({ filters, tick, onOpen }) {
  const { values, page } = filters;
  const bf = useBorrowerFilters(values);
  const params = { view: 'active', q: values.q, status: values.status, college_id: values.college_id, program_id: values.program_id, department: values.department,
    release_from: values.release_from, release_to: values.release_to, due_from: values.due_from, due_to: values.due_to, sort: values.sort || 'due_date', page, limit: 10, tick };
  const list = useList('/transactions', params);
  const activeStatuses = BORROWING_STATUS_OPTIONS.filter(({ value }) => ['awaiting_admin_check', 'partially_returned', 'overdue', 'borrowed'].includes(value));
  const fields = [{ key: 'status', label: 'Status', all: 'All statuses', options: activeStatuses },
    ...bf, { key: 'release_from', label: 'Released from', type: 'date' }, { key: 'release_to', label: 'Released to', type: 'date' }, { key: 'due_from', label: 'Due from', type: 'date' }, { key: 'due_to', label: 'Due to', type: 'date' }];
  return (
    <div className="card">
      <FilterBar filters={filters} fields={fields} sorts={TX_SORTS} searchPlaceholder="Search borrowing code, borrower, ID number, equipment…" total={list.total} loading={list.loading} />
      <DataTable columns={txCols()} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(t) => t.transaction_id} onRowClick={onOpen} filtered={filters.active.length > 0}
        empty={<EmptyState title="No active borrowings" message="Equipment that is currently out will be listed here." />} />
      <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
    </div>
  );
}

function ReturnsTab({ filters, tick, onOpen }) {
  const { values, page } = filters;
  const view = values.view || 'awaiting';
  const awaiting = view === 'awaiting';
  const tx = useList('/transactions', { view: 'active', pending_docs: 1, q: values.q, sort: values.sort || 'due_date', page, limit: 10, tick }, { enabled: awaiting });
  const hist = useList('/returns', { q: values.q, from: values.from, to: values.to, page, limit: 10, tick }, { enabled: !awaiting });
  const list = awaiting ? tx : hist;
  const histCols = [
    { key: 'c', label: 'Return', render: (r) => <div><div className="cell-main">{r.return_code}</div><div className="cell-sub">{r.transaction_code}</div></div> },
    { key: 'b', label: 'Borrower', render: (r) => r.borrower_name }, { key: 'd', label: 'Returned on', nowrap: true, render: (r) => fmtDateTime(r.return_date) },
    { key: 'q', label: 'Quantity', render: (r) => <span>{r.quantity_returned}{r.quantity_unusable > 0 && <span style={{ color: 'var(--error)' }}> ({r.quantity_unusable} unusable)</span>}</span> },
    { key: 'p', label: 'Confirmed by', render: (r) => r.processed_by_name },
  ];
  return (
    <div className="stack">
      <div><div className="segmented" role="tablist">
        <button className={awaiting ? 'active' : ''} onClick={() => filters.set({ view: '' })}>Awaiting confirmation</button>
        <button className={!awaiting ? 'active' : ''} onClick={() => filters.set({ view: 'history' })}>Return history</button></div></div>
      <div className="card">
        <FilterBar filters={filters} noSearch={false} fields={awaiting ? [] : [{ key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
          sorts={awaiting ? TX_SORTS.slice(0, 2) : undefined} searchPlaceholder="Search code, borrower or equipment…" total={list.total} loading={list.loading} />
        {awaiting
          ? <DataTable columns={txCols()} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(t) => t.transaction_id} onRowClick={onOpen} filtered={filters.active.length > 0}
            empty={<EmptyState icon={PackageCheck} title="No returns waiting" message="When a borrower uploads their after-borrowing photos, the return appears here for you to check and confirm." />} />
          : <DataTable columns={histCols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(r) => r.return_id} onRowClick={(r) => onOpen({ transaction_id: r.transaction_id })} filtered={filters.active.length > 0}
            empty={<EmptyState title="No returns recorded yet" />} />}
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
      </div>
    </div>
  );
}

function RequestDrawer({ id, onClose, onChanged, onOpenTx, onOpenRequest }) {
  const ui = useUi();
  const { data: r, loading, error, reload } = useRecord(`/requests/${id}`);
  const [busy, setBusy] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [progressRefresh, setProgressRefresh] = useState(0);
  const after = () => { reload(); onChanged(); setProgressRefresh((value) => value + 1); };

  const act = async (fn) => { setBusy(true); try { const res = await fn(); ui.success(res.message); after(); } catch (e) { ui.error(e.message); } finally { setBusy(false); } };
  const approveItem = (item) => act(() => post(`/requests/${id}/approve`, { request_item_id: item.request_item_id }));
  const rejectItem = async (item) => {
    const reason = await ui.confirm({ title: `Reject ${item.equipment_name}`, confirmLabel: 'Reject item', danger: true,
      message: `Enter a reason for rejecting ${item.equipment_name} (quantity: ${item.quantity}). Other equipment items will not be affected.`,
      reasonLabel: 'Reason for rejection', reasonRequired: true });
    if (!reason || reason === true) return;
    await act(() => post(`/requests/${id}/reject`, { request_item_id: item.request_item_id, remarks: reason }));
  };
  const stage = r?.release_stage;
  const processedItems = (r?.items || []).filter((item) => item.item_status !== 'pending').length;
  const approvedItems = (r?.items || []).filter((item) => item.item_status === 'approved');
  const hasRejectedItems = (r?.items || []).some((item) => item.item_status === 'rejected');
  const allItemsRejected = r?.items?.length > 0 && r.items.every((item) => item.item_status === 'rejected');
  const canReviewItems = ['pending', 'partially_approved', 'partially_rejected'].includes(r?.request_status);

  return (
    <Modal variant="centered" size="wide" title={r ? `Request ${r.request_code}` : 'Request details'} subtitle={r && `Submitted ${fmtDateTime(r.requested_date)}`} onClose={onClose} onBack={onClose}>
      {loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
        <div className="stack">
          <div className="row"><StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} /></div>
          <RequestProgress key={progressRefresh} requestId={r.request_id} view="admin" />
          <DetailList items={[['Borrower', `${r.borrower_name} (${r.borrower_role})`], ['ID number', r.borrower_id_number], ['Contact', `${r.borrower_email} · ${r.borrower_phone || '—'}`],
            ['College / program', `${r.borrower_college || '—'} / ${r.borrower_program || '—'}`], ['Purpose', r.purpose], ['Borrow date', fmtDate(r.intended_borrow_date)], ['Return date', fmtDate(r.requested_due_date)],
            r.borrower_remarks && ['Borrower remarks', r.borrower_remarks], r.reviewed_at && ['Reviewed', `${fmtDateTime(r.reviewed_at)} by ${r.reviewed_by_name}`], r.admin_remarks && ['Admin remarks', r.admin_remarks]]} />
          <BorrowerHistory requestId={id} onOpenRequest={onOpenRequest} />
          <Section title="Requested equipment">
            <div className="card card-pad stack-sm">
              <div className="row-between"><strong>{processedItems} of {r.items.length} equipment items processed</strong>
                <span className="muted small">{r.items.length - processedItems} awaiting decision</span></div>
              <progress className="request-review-progress" value={processedItems} max={r.items.length || 1} aria-label={`${processedItems} of ${r.items.length} equipment items processed`} />
            </div>
            <div className="request-item-review-grid">
                {r.items.map((item) => <RequestItemApprovalCard key={item.request_item_id} item={item} canReview={canReviewItems}
                  released={r.request_status === 'released'}
                busy={busy} onApprove={() => approveItem(item)} onReject={() => rejectItem(item)} />)}
            </div>
          </Section>

          {allItemsRejected && <Section title="Release">
              <Alert tone="error">This request cannot be released because all items were rejected.</Alert>
          </Section>}

          {stage === 'ready_to_release' && (
            <Section title="Release">
              <div className="stack-sm">
                <Alert tone="info">Only approved items will be released: {approvedItems.map((item) => `${item.equipment_name} (${item.quantity})`).join(', ')}.{hasRejectedItems ? ' Rejected items are excluded.' : ''}</Alert>
                <div><button className="btn btn-primary" onClick={() => setReleasing(true)}><PackageCheck size={16} /> Record release</button></div>
              </div>
            </Section>)}

          {r.request_status === 'released' && (
            <Section title="Pickup and return">
              <div className="stack-sm">
                {Object.values((r.items || []).filter((item) => item.item_status === 'approved' && item.released_quantity > 0).reduce((groups, item) => {
                  const key = `${item.pickup_location || ''}|${item.return_location || ''}`;
                  if (!groups[key]) groups[key] = { pickup_location: item.pickup_location, return_location: item.return_location, office_hours: item.office_hours, location_notes: item.location_notes, items: [] };
                  groups[key].items.push(item);
                  return groups;
                }, {})).map((group, index) => (
                  <div className="card card-pad" key={index}>
                    <div className="row-between"><strong>{group.items[0]?.category_name || 'Equipment location'}</strong></div>
                    <div className="small" style={{ marginTop: 8 }}>Items: {group.items.map((item) => item.equipment_name).join(', ')}</div>
                    <DetailList items={[['Pick up at', group.pickup_location || 'Location to be announced, contact the admin'], ['Return to', group.return_location || 'Location to be announced, contact the admin'], ['Hours', group.office_hours || '—'], ['Notes', group.location_notes || '—']]} />
                  </div>
                ))}
              </div>
            </Section>)}

          {r.request_status === 'released' && (
            <Section title="Before-borrowing photos">
              <div className="before-review-grid">
                {r.items.filter((item) => item.item_status === 'approved' && item.released_quantity > 0).map((item) => {
                  const review = (r.before_reviews || []).find((photo) => photo.request_item_id === item.request_item_id);
                  return <BeforePhotoReviewCard key={item.request_item_id}
                    item={review ? { ...review, quantity: item.released_quantity }
                      : { ...item, photos: [], status: null, quantity: item.released_quantity }} />;
                })}
              </div>
            </Section>)}

          {r.request_status === 'released' && r.transaction_id && (
            <Alert tone="success">Released as {r.transaction_code}. <button className="btn btn-ghost btn-sm" onClick={() => onOpenTx(r.transaction_id)}>Open borrowing</button></Alert>)}

          {r.submissions.length > 0 && (
            <Section title="Photo submission history"><div className="stack">{r.submissions.map((s) => <div key={s.submission_id} className="card card-pad"><SubmissionView submission={s} title={`${s.stage === 'before' ? 'Before' : 'After'}-borrowing photos`} /></div>)}</div></Section>)}
        </div>)}
      {releasing && r && <ReleaseForm request={r} onClose={() => setReleasing(false)} onDone={() => { setReleasing(false); after(); }} />}
    </Modal>
  );
}

function BorrowerHistory({ requestId, onOpenRequest }) {
  const { data: history, loading, error } = useRecord(`/requests/${requestId}/borrower-history`);
  const summaryItems = history ? [
    { label: 'Completed', value: history.summary.completed },
    { label: 'On time', value: history.summary.on_time },
    { label: 'Late', value: history.summary.late, tone: history.summary.late > 0 ? 'warning' : '' },
    { label: 'With issues', value: history.summary.returns_with_issues, tone: history.summary.returns_with_issues > 0 ? 'error' : '' },
    { label: 'Borrowed now', value: history.summary.borrowed_now },
    { label: 'Overdue now', value: history.summary.overdue_now, tone: history.summary.overdue_now > 0 ? 'error' : '' },
    { label: 'Last borrowed', value: fmtDate(history.summary.last_borrowed) },
  ] : [];
  return (
    <Section title="Borrower history">
      {loading ? <div className="row"><Spinner /> Loading borrower history…</div>
        : error ? <Alert tone="warning">Couldn't load borrower history</Alert>
          : history && (
            <div className="card card-pad stack-sm">
              <div className="borrower-history-standing">
                <span className="small muted">Borrower standing</span>
                <Badge tone={history.record.tone}>{history.record.label}</Badge>
                <span className="small muted">{history.record.reason}</span>
              </div>
              <div className="divider borrower-history-divider" />
              <div className="borrower-history-summary">
                {summaryItems.map((item) => (
                  <div className="borrower-history-stat" key={item.label}>
                    <span className="small muted">{item.label}</span>
                    <strong className={item.tone ? `borrower-history-stat-value ${item.tone}` : 'borrower-history-stat-value'}>
                      {item.value}
                    </strong>
                  </div>
                ))}
              </div>
              {history.recent_borrowings.length
                ? <div className="stack-sm">
                    <strong className="small">Recent borrowings</strong>
                    <div className="table-wrap borrower-history-table-wrap">
                      <table className="data borrower-history-table">
                        <thead>
                          <tr>
                            <th>Request no.</th>
                            <th>Equipment</th>
                            <th>Borrowed</th>
                            <th>Returned</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.recent_borrowings.map((borrowing) => (
                            <tr key={borrowing.transaction_id}>
                              <td>
                                <button type="button" className="cell-link" onClick={() => onOpenRequest(borrowing.request_id)}>
                                  {borrowing.request_code}
                                </button>
                              </td>
                              <td>{borrowing.equipment.map((item) => `${item.equipment_name} ×${item.quantity}`).join(', ') || '—'}</td>
                              <td>{fmtDate(borrowing.release_date)}</td>
                              <td>{fmtDate(borrowing.latest_return_date)}</td>
                              <td><StatusBadge status={borrowing.display_status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                : <div className="muted small">No past borrowings to show.</div>}
            </div>)}
    </Section>
  );
}

function RequestItemApprovalCard({ item, canReview, released, busy, onApprove, onReject }) {
  const tones = { pending: 'warning', approved: 'success', rejected: 'error' };
  const statusLabel = released
    ? item.item_status === 'rejected' ? 'Rejected / Not released'
      : item.released_quantity > 0 ? 'Released' : 'Approved / Not released'
    : item.item_status === 'pending' ? 'Pending' : item.item_status === 'approved' ? 'Approved' : 'Rejected';
  const statusTone = released && item.item_status === 'approved' && !item.released_quantity ? 'neutral' : tones[item.item_status] || 'neutral';
  return (
    <article className="card card-pad request-item-approval-card">
      <div className="request-item-approval-heading">
        <ItemThumb p={item.image_path} name={item.equipment_name} />
        <div className="grow">
          <div className="cell-main">{item.equipment_name}</div>
          <div className="cell-sub">{item.equipment_code}</div>
        </div>
        <Badge tone={statusTone}>
          {statusLabel}
        </Badge>
      </div>
      <div className="small">Requested quantity: <strong>{item.quantity}</strong></div>
      {released && item.released_quantity > 0 && <div className="small">Released quantity: <strong>{item.released_quantity}</strong></div>}
      <div className="small">Available quantity: <strong>{item.is_active ? item.available_quantity : 'Deactivated'}</strong></div>
      {item.item_reviewed_at && <div className="muted xs">Decision {fmtDateTime(item.item_reviewed_at)}{item.item_reviewed_by_name ? ` by ${item.item_reviewed_by_name}` : ''}</div>}
      {item.item_admin_remarks && <div className="small"><strong>Reason:</strong> {item.item_admin_remarks}</div>}
      {item.item_status === 'pending' && canReview && (
        <div className="row request-item-approval-actions">
          <button type="button" className="btn btn-success btn-sm" disabled={busy} onClick={onApprove}><Check size={15} /> Approve item</button>
          <button type="button" className="btn btn-danger-outline btn-sm" disabled={busy} onClick={onReject}><X size={15} /> Reject item</button>
        </div>)}
    </article>
  );
}

function BeforePhotoReviewCard({ item }) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  const hasPhotos = item.photos?.length > 0;
  return (
    <article className="card card-pad before-review-card">
      <div className="row-between">
        <div><strong>{item.equipment_name}</strong><div className="muted xs">{item.equipment_code} · Quantity: {item.quantity}</div></div>
        <Badge tone={hasPhotos ? 'success' : 'neutral'}>{hasPhotos ? 'Photos uploaded' : 'Not submitted'}</Badge>
      </div>
      {item.submitted_at && <div className="muted xs">Submitted {fmtDateTime(item.submitted_at)}{item.submitted_by_name ? ` by ${item.submitted_by_name}` : ''}</div>}
      {item.admin_remarks && <div className="small"><strong>Admin remarks:</strong> {item.admin_remarks}</div>}
      {hasPhotos
        ? <><span className="muted small">Before photos uploaded by the borrower.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setGalleryOpen(true)}>View photos ({item.photos.length})</button></>
        : <span className="muted small">Waiting for the borrower to upload before photos.</span>}
      {galleryOpen && <PhotoGallery photos={item.photos} onClose={() => setGalleryOpen(false)} />}
    </article>
  );
}

function ReleaseForm({ request, onClose, onDone }) {
  const ui = useUi();
  const approvedItems = request.items.filter((item) => item.item_status === 'approved');
  const hasRejectedItems = request.items.some((item) => item.item_status === 'rejected');
  const [rows, setRows] = useState(() => Object.fromEntries(approvedItems.map((i) => {
    const q = i.tracking_method === 'individual' ? Math.min(i.quantity, i.available_units?.length || 0) : Math.min(i.quantity, i.available_quantity);
    return [i.request_item_id, {
      quantity: q,
      unit_ids: [],
      condition: '',
      pickup_location: i.pickup_location || '',
      return_location: i.return_location || '',
      office_hours: i.office_hours || '',
      location_notes: i.location_notes || '',
    }];
  })));
  const [due, setDue] = useState(request.requested_due_date);
  const [when, setWhen] = useState(nowLocalInput());
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const upd = (id, patch) => setRows((s) => ({ ...s, [id]: { ...s[id], ...patch } }));
  const toggleUnit = (id, uid, max) => setRows((s) => {
    const cur = s[id].unit_ids; const has = cur.includes(uid);
    return { ...s, [id]: { ...s[id], unit_ids: has ? cur.filter((x) => x !== uid) : (cur.length < max ? [...cur, uid] : cur) } };
  });
  const releasePreview = approvedItems
    .filter((item) => Number(rows[item.request_item_id]?.quantity) > 0)
    .map((item) => `${item.equipment_name} (${Number(rows[item.request_item_id].quantity)})`);
  const missingLocationCount = approvedItems.filter((item) => {
    const quantity = Number(rows[item.request_item_id]?.quantity) || 0;
    return quantity > 0 && !rows[item.request_item_id]?.pickup_location?.trim();
  }).length;

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const items = approvedItems.map((i) => {
        const s = rows[i.request_item_id];
        return {
          request_item_id: i.request_item_id,
          quantity: Number(s.quantity) || 0,
          unit_ids: i.tracking_method === 'individual' ? s.unit_ids : undefined,
          condition: s.condition || undefined,
          pickup_location: s.pickup_location,
          return_location: s.return_location,
          office_hours: s.office_hours,
          location_notes: s.location_notes,
        };
      });
      const res = await post(`/requests/${request.request_id}/release`, { due_date: due, release_date: localInputToIso(when), release_remarks: remarks, items });
      ui.success(res.message); onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <Modal title="Record release" subtitle={`${request.request_code} · ${request.borrower_name}`} size="xl" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="rel-form" disabled={busy}>{busy && <Spinner />} Confirm release</button></>}>
      <form id="rel-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="table-wrap">
          <table className="data"><thead><tr><th>Item</th><th>Category</th><th>Borrower will pick up at</th></tr></thead>
            <tbody>{request.items.map((item) => <tr key={item.request_item_id}>
              <td>{item.equipment_name}</td><td>{item.category_name}</td>
              <td>{item.item_status === 'rejected' ? 'Rejected, no pickup' : (rows[item.request_item_id]?.pickup_location || 'Location to be announced, contact the admin.')}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {missingLocationCount > 0 && <Alert tone="warning">
          {missingLocationCount} item{missingLocationCount === 1 ? ' has' : 's have'} no location. If you release now, the borrower will see “Location to be announced, contact the admin.”
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { window.location.href = '/admin/equipment?tab=categories'; }}>Set category location</button>
          </div>
        </Alert>}
        <Alert tone="info">Only approved items will be released: {releasePreview.length ? releasePreview.join(', ') : 'select a quantity above 0'}.
          {hasRejectedItems && ' Rejected items are excluded.'} Releasing reduces available stock; set a quantity to 0 for any approved item you are not handing over.</Alert>
        {approvedItems.map((i) => {
          const s = rows[i.request_item_id]; const ind = i.tracking_method === 'individual';
          return (
            <div key={i.request_item_id} className="card card-pad stack-sm">
              <div className="row-between"><div><strong>{i.equipment_name}</strong><div className="muted xs">{i.equipment_code} · requested {i.quantity} · {ind ? `${i.available_units?.length || 0} unit(s) available` : `${i.available_quantity} available`}</div></div>
                <div className="row">
                  <Field label="Quantity" htmlFor={`q-${i.request_item_id}`}><input id={`q-${i.request_item_id}`} type="number" min="0" max={i.quantity} className="input" style={{ width: 90 }} value={s.quantity}
                    onChange={(e) => upd(i.request_item_id, { quantity: e.target.value, unit_ids: [] })} /></Field>
                  <Field label="Checked condition" htmlFor={`c-${i.request_item_id}`}><select id={`c-${i.request_item_id}`} className="select" style={{ width: 150 }} value={s.condition} onChange={(e) => upd(i.request_item_id, { condition: e.target.value })}>
                    <option value="">Use recorded</option>{CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field></div></div>
              {ind && Number(s.quantity) > 0 && (
                <div><div className="small strong" style={{ marginBottom: 6 }}>Select {s.quantity} unit(s) — {s.unit_ids.length} selected</div>
                  <div className="row" style={{ gap: 8 }}>{(i.available_units || []).map((u) => (
                    <label key={u.unit_id} className="chip" style={{ cursor: 'pointer', background: s.unit_ids.includes(u.unit_id) ? 'var(--crimson)' : undefined, color: s.unit_ids.includes(u.unit_id) ? '#fff' : undefined, padding: '6px 12px' }}>
                      <input type="checkbox" className="sr-only" checked={s.unit_ids.includes(u.unit_id)} onChange={() => toggleUnit(i.request_item_id, u.unit_id, Number(s.quantity))} />
                      {u.asset_tag}{u.serial_number ? ` · ${u.serial_number}` : ''} <span style={{ opacity: 0.8 }}>({u.unit_condition})</span></label>))}</div></div>)}
              <div className="form-grid">
                <div className="full">
                  <strong>Pickup and return location</strong>
                  <div className="muted xs">Confirm or adjust these details before release; saved locations are included in the borrower’s release notification.</div>
                </div>
                <Field label="Pickup location" htmlFor={`pickup-${i.request_item_id}`}>
                  <input id={`pickup-${i.request_item_id}`} className="input" maxLength={150} value={s.pickup_location}
                      onChange={(e) => upd(i.request_item_id, { pickup_location: e.target.value })} />
                </Field>
                <Field label="Return location" htmlFor={`return-${i.request_item_id}`}>
                  <input id={`return-${i.request_item_id}`} className="input" maxLength={150} value={s.return_location}
                      onChange={(e) => upd(i.request_item_id, { return_location: e.target.value })} />
                </Field>
                <Field label="Office hours" htmlFor={`hours-${i.request_item_id}`}>
                  <input id={`hours-${i.request_item_id}`} className="input" maxLength={100} value={s.office_hours}
                      onChange={(e) => upd(i.request_item_id, { office_hours: e.target.value })} />
                </Field>
                <Field className="full" label="Location notes" htmlFor={`notes-${i.request_item_id}`}>
                  <textarea id={`notes-${i.request_item_id}`} className="textarea" value={s.location_notes}
                      onChange={(e) => upd(i.request_item_id, { location_notes: e.target.value })} />
                </Field>
              </div>
            </div>);
        })}
        <div className="form-grid">
          <Field label="Due date" required htmlFor="rel-due" hint="Equipment is due by the end of this day."><input id="rel-due" type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Release date and time" htmlFor="rel-when"><input id="rel-when" type="datetime-local" className="input" value={when} max={nowLocalInput()} onChange={(e) => setWhen(e.target.value)} /></Field>
          <Field className="full" label="Release remarks" htmlFor="rel-rem"><textarea id="rel-rem" className="textarea" maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></Field>
        </div>
      </form>
    </Modal>
  );
}
