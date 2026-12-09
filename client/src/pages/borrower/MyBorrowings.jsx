import { useEffect, useState } from 'react';
import { Camera, Upload, XCircle } from 'lucide-react';
import { Alert, DetailList, EmptyState, PageHeader, Pagination, Section, Spinner, StatusBadge, Tabs } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { PhotoComparison, PhotoUploader, SubmissionView, buildPhotoForm } from '../../components/Photos.jsx';
import { RequestItems, ReturnHistory, TransactionLines } from '../../components/Borrowing.jsx';
import RequestProgress from '../../components/RequestProgress.jsx';
import { useDetailNavigation, useFilters } from '../../hooks/useFilters.js';
import { useList, useRecord } from '../../hooks/useList.js';
import { post, postForm } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { BORROWING_STATUS_LABELS, BORROWING_STATUS_OPTIONS } from '../../utils/constants.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';

const KEYS = ['tab', 'q', 'status', 'request_from', 'request_to', 'due_from', 'due_to', 'release_from', 'release_to', 'sort', 'request', 'transaction'];
const DEFAULTS = { tab: 'requests' };
const IGNORE = ['tab', 'request', 'transaction'];
const REQ_SORTS = [{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'borrow_date', label: 'Borrow date' }, { value: 'updated', label: 'Recently updated' }];
const TX_SORTS = [{ value: 'due_date', label: 'Due date (soonest)' }, { value: 'newest', label: 'Newest release' }, { value: 'oldest', label: 'Oldest release' }];

export default function MyBorrowings() {
  const filters = useFilters(KEYS, DEFAULTS, IGNORE);
  const detailNavigation = useDetailNavigation(filters);
  const { values } = filters; const tab = values.tab;
  const [tick, setTick] = useState(0);
  const changed = () => { setTick((t) => t + 1); window.dispatchEvent(new Event('counts:refresh')); };
  const tabs = [{ value: 'requests', label: 'My Requests' }, { value: 'active', label: 'Active Borrowings' }, { value: 'history', label: 'Borrowing History' }];

  return (
    <>
      <PageHeader title="Borrowing" subtitle="Track your requests, the equipment you have, and your history." />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { filters.clearAll(); filters.set({ tab: t, request: '', transaction: '' }); }} />
      {tab === 'requests'
        ? <Requests filters={filters} tick={tick} detailNavigation={detailNavigation} />
        : <Transactions key={tab} view={tab} filters={filters} tick={tick} detailNavigation={detailNavigation} />}
      {values.request && <RequestDrawer id={values.request} onClose={() => detailNavigation.close('request')} onChanged={changed}
        onOpenTx={(id) => detailNavigation.open({ request: '', tab: 'active', transaction: id })} />}
      {values.transaction && <TransactionDrawer id={values.transaction} onClose={() => detailNavigation.close('transaction')} onChanged={changed} />}
    </>
  );
}

function Requests({ filters, tick, detailNavigation }) {
  const { values, page } = filters;
  const list = useList('/requests', { q: values.q, status: values.status, request_from: values.request_from, request_to: values.request_to, sort: values.sort || 'newest', page, limit: 10, tick });
  const cols = [
    { key: 'c', label: 'Request', render: (r) => <div>
      <button type="button" className="cell-link" title="View request details" aria-label={`View details for request ${r.request_code}`}
        onClick={(e) => { e.stopPropagation(); detailNavigation.open({ request: r.request_id }); }}>{r.request_code}</button>
      <div className="cell-sub">{fmtDateTime(r.requested_date)}</div>
    </div> },
    { key: 'i', label: 'Equipment', render: (r) => <span className="small">{(r.items || []).map((i) => `${i.equipment_name} ×${i.quantity}`).join(', ')}</span> },
    { key: 'd', label: 'Borrow → Return', nowrap: true, render: (r) => <span className="small">{fmtDate(r.intended_borrow_date)} → {fmtDate(r.requested_due_date)}</span> },
    { key: 's', label: 'Status', render: (r) => <StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} /> },
  ];
  return (
    <div className="card">
      <FilterBar filters={filters} sorts={REQ_SORTS} searchPlaceholder="Search request code or equipment…" total={list.total} loading={list.loading}
        fields={[{ key: 'status', label: 'Status', all: 'All statuses', options: BORROWING_STATUS_OPTIONS },
          { key: 'request_from', label: 'Requested from', type: 'date' }, { key: 'request_to', label: 'Requested to', type: 'date' }]} />
      <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(r) => r.request_id} filtered={filters.active.length > 0}
        onRowClick={(r) => detailNavigation.open({ request: r.request_id })} empty={<EmptyState title="No requests yet" message="Browse the catalog to make your first request." />} />
      <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
    </div>
  );
}

function Transactions({ view, filters, tick, detailNavigation }) {
  const { values, page } = filters;
  const history = view === 'history';
  const list = useList('/transactions', { view: history ? 'history' : 'active', q: values.q, status: values.status, release_from: values.release_from, release_to: values.release_to,
    due_from: values.due_from, due_to: values.due_to, sort: values.sort || (history ? 'newest' : 'due_date'), page, limit: 10, tick });
  const cols = [
    { key: 'c', label: 'Borrowing', render: (t) => <div>
      <button type="button" className="cell-link" title="View borrowing details" aria-label={`View details for borrowing ${t.transaction_code}`}
        onClick={(e) => { e.stopPropagation(); detailNavigation.open({ transaction: t.transaction_id }); }}>{t.transaction_code}</button>
      <div className="cell-sub">{t.request_code}</div>
    </div> },
    { key: 'i', label: 'Equipment', render: (t) => <span className="small">{(t.items || []).map((i) => `${i.equipment_name} ×${i.released}`).join(', ')}</span> },
    { key: 'r', label: 'Released', nowrap: true, render: (t) => fmtDate(t.release_date) }, { key: 'd', label: 'Due', nowrap: true, render: (t) => fmtDate(t.due_date) },
    { key: 'o', label: 'Outstanding', render: (t) => `${t.outstanding_qty} / ${t.released_qty}` },
    { key: 's', label: 'Status', render: (t) => <StatusBadge status={t.display_status} label={BORROWING_STATUS_LABELS[t.display_status]} /> },
  ];
  const statusOptions = history ? BORROWING_STATUS_OPTIONS.filter(({ value }) => value === 'returned')
    : BORROWING_STATUS_OPTIONS.filter(({ value }) => ['awaiting_admin_check', 'partially_returned', 'overdue', 'borrowed'].includes(value));
  return (
    <div className="card">
      <FilterBar filters={filters} sorts={TX_SORTS} searchPlaceholder="Search borrowing code or equipment…" total={list.total} loading={list.loading}
        fields={[{ key: 'status', label: 'Status', all: 'All statuses', options: statusOptions }, { key: 'release_from', label: 'Released from', type: 'date' }, { key: 'release_to', label: 'Released to', type: 'date' },
          { key: 'due_from', label: 'Due from', type: 'date' }, { key: 'due_to', label: 'Due to', type: 'date' }]} />
      <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(t) => t.transaction_id} filtered={filters.active.length > 0}
        onRowClick={(t) => detailNavigation.open({ transaction: t.transaction_id })}
        empty={<EmptyState title={history ? 'No borrowing history yet' : 'You have no equipment out'} message={history ? 'Completed borrowings will appear here.' : 'Approved and released requests will appear here.'} />} />
      <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
    </div>
  );
}

/** Shared "upload photos" form. lines: [{ id, name }]. endpoint: POST url. */
function PhotoForm({ lines, endpoint, intro, submitLabel, onDone, onDirtyChange, requireAll }) {
  const ui = useUi();
  const [files, setFiles] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [errors, setErrors] = useState({}); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const dirty = Object.values(files).some((photos) => photos.length) || confirmed || Boolean(remarks);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const submit = async () => {
    setError(''); setErrors({});
    const local = {};
    for (const l of lines) if (requireAll && !(files[l.id]?.length)) local[l.id] = `Add at least one photo of ${l.name}.`;
    if (!Object.values(files).some((f) => f.length)) { setError('Add at least one photo.'); return; }
    if (Object.keys(local).length) { setErrors(local); return; }
    setBusy(true);
    try {
      const r = await postForm(endpoint, buildPhotoForm(files, { condition_confirmed: confirmed ? 'true' : 'false', borrower_remarks: remarks }));
      ui.success(r.message);
      setFiles({}); setConfirmed(false); setRemarks('');
      onDirtyChange?.(false); onDone();
    } catch (e) {
      const mapped = {};
      for (const [k, v] of Object.entries(e.fields || {})) mapped[k.replace('photos_', '')] = v;
      setErrors(mapped); setError(e.fields?.condition_confirmed ? '' : e.message); setBusy(false);
    }
  };
  return (
    <div className="stack">
      {intro}
      {error && <Alert tone="error">{error}</Alert>}
      <PhotoUploader lines={lines} value={files} onChange={setFiles} errors={errors} />
      <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I confirm these photos show the actual condition of the equipment.{errors.condition_confirmed && <span className="field-error" style={{ display: 'block' }}>{errors.condition_confirmed}</span>}</span></label>
      <div className="field"><label htmlFor="ph-rem">Remarks (optional)</label><textarea id="ph-rem" className="textarea" maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Mention scratches, missing parts or anything the Admin should know." /></div>
      <div><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? <Spinner /> : <Upload size={16} />} {submitLabel}</button></div>
    </div>
  );
}

function RequestDrawer({ id, onClose, onChanged, onOpenTx }) {
  const ui = useUi();
  const { data: r, loading, error, reload } = useRecord(`/requests/${id}`);
  const [hasDraft, setHasDraft] = useState(false);
  const [progressRefresh, setProgressRefresh] = useState(0);
  const goBack = async () => {
    if (hasDraft) {
      const discard = await ui.confirm({ title: 'Leave this request?', confirmLabel: 'Leave', cancelLabel: 'Stay',
        danger: true, message: 'Your unsent photo upload will be lost if you leave.' });
      if (!discard) return;
    }
    onClose();
  };
  const after = () => { reload(); onChanged(); setProgressRefresh((value) => value + 1); };
  const cancel = async () => {
    const ok = await ui.confirm({ title: 'Cancel request', confirmLabel: 'Cancel request', cancelLabel: 'Keep it', danger: true, message: `Cancel ${r.request_code}? This cannot be undone.` });
    if (!ok) return;
    try { const res = await post(`/requests/${id}/cancel`); ui.success(res.message); after(); } catch (e) { ui.error(e.message); }
  };
  const pendingDecisions = (r?.items || []).some((item) => item.item_status === 'pending');
  const canStillBeReleased = !['released', 'rejected', 'cancelled'].includes(r?.request_status);
  return (
    <Modal variant="centered" size="wide" title={r ? `Request ${r.request_code}` : 'Request details'} subtitle={r && `Submitted ${fmtDateTime(r.requested_date)}`} onClose={goBack} onBack={goBack}>
      {loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
        <div className="stack">
          <div className="row"><StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} /></div>
          <RequestProgress key={progressRefresh} requestId={r.request_id} view="borrower" />
          <DetailList items={[['Purpose', r.purpose], ['Borrow date', fmtDate(r.intended_borrow_date)], ['Return date', fmtDate(r.requested_due_date)], r.borrower_remarks && ['Your remarks', r.borrower_remarks],
            r.reviewed_at && ['Reviewed', `${fmtDateTime(r.reviewed_at)}${r.reviewed_by_name ? ` by ${r.reviewed_by_name}` : ''}`], r.admin_remarks && ['Admin remarks', r.admin_remarks]]} />
          <Section title="Equipment"><RequestItems items={r.items} requestStatus={r.request_status} /></Section>
          {r.request_status === 'released' && (
            <Section title="Pickup and return">
              <div className="stack-sm">
                {Object.values((r.items || []).filter((item) => item.item_status === 'approved' && item.released_quantity > 0).reduce((groups, item) => {
                  const key = `${item.pickup_location || item.category_pickup_location || ''}|${item.return_location || item.category_return_location || ''}`;
                  if (!groups[key]) groups[key] = { pickup_location: item.pickup_location || item.category_pickup_location, return_location: item.return_location || item.category_return_location, office_hours: item.office_hours || item.category_office_hours, location_notes: item.location_notes || item.category_location_notes, category_name: item.category_name, items: [] };
                  groups[key].items.push(item);
                  return groups;
                }, {})).map((group, index) => (
                  <div className="card card-pad pickup-location-card" key={index}>
                    <strong>{group.category_name}</strong>
                    <div className="small" style={{ marginTop: 6 }}>{group.items.map((item) => `${item.equipment_name} ×${item.released_quantity}`).join(', ')}</div>
                    <DetailList items={[
                      ['Pick up at', group.pickup_location || 'Location to be announced, contact the admin'],
                      ['Return to', group.return_location || 'Location to be announced, contact the admin'],
                      ['Hours', group.office_hours || '—'],
                      ['Notes', group.location_notes || '—'],
                    ]} />
                  </div>
                ))}
                {(r.items || []).filter((item) => item.item_status === 'rejected').length > 0 && (
                  <div className="card card-pad" style={{ borderStyle: 'dashed' }}>
                    <strong>Rejected, No pickup needed</strong>
                    <div className="small" style={{ marginTop: 6 }}>{r.items.filter((item) => item.item_status === 'rejected').map((item) => item.equipment_name).join(', ')}</div>
                  </div>
                )}
              </div>
            </Section>)}

          {pendingDecisions && <Alert tone="info">The Admin is reviewing the remaining equipment items. Approved items can proceed after every item decision is complete.</Alert>}
          {r.request_status === 'rejected' && <Alert tone="error" icon={XCircle}>This request was rejected.{r.admin_remarks && <> Reason: {r.admin_remarks}</>}</Alert>}
          {canStillBeReleased && <Alert tone="info" icon={Camera}>You can upload before-borrowing photos once the equipment is released to you.</Alert>}
          {r.request_status === 'released' && r.transaction_id && <Alert tone="success">Released as {r.transaction_code}. <button className="btn btn-ghost btn-sm" onClick={() => onOpenTx(r.transaction_id)}>Open borrowing</button></Alert>}

          {r.submissions?.some((s) => s.stage === 'before') && <Section title="Your before-borrowing photos"><div className="stack">{r.submissions.filter((s) => s.stage === 'before').map((s) => <div key={s.submission_id} className="card card-pad"><SubmissionView submission={s} title={`Submission #${s.submission_id}`} /></div>)}</div></Section>}
          {['pending', 'partially_approved', 'partially_rejected', 'approved'].includes(r.request_status) && <div><button className="btn btn-danger-outline" onClick={cancel}>Cancel request</button></div>}
        </div>)}
    </Modal>
  );
}

function TransactionDrawer({ id, onClose, onChanged }) {
  const ui = useUi();
  const { data: tx, loading, error, reload } = useRecord(`/transactions/${id}`);
  const [hasDraft, setHasDraft] = useState(false);
  const [progressRefresh, setProgressRefresh] = useState(0);
  const goBack = async () => {
    if (hasDraft) {
      const discard = await ui.confirm({ title: 'Leave this borrowing?', confirmLabel: 'Leave', cancelLabel: 'Stay',
        danger: true, message: 'Your unsent return photo upload will be lost if you leave.' });
      if (!discard) return;
    }
    onClose();
  };
  const after = () => { reload(); onChanged(); setProgressRefresh((value) => value + 1); };
  const pending = tx?.after?.find((s) => s.status === 'pending');
  const rejected = tx?.after?.[0]?.status === 'rejected' ? tx.after[0] : null;
  const outstanding = (tx?.items || []).filter((item) => item.outstanding > 0);
  const beforeReviews = tx?.before_reviews || [];
  const beforeReadyIds = new Set(beforeReviews.filter((item) => item.photos?.length > 0 && item.status !== 'rejected').map((item) => item.request_item_id));
  const beforeUploadLines = beforeReviews.filter((item) => {
    const line = outstanding.find((candidate) => candidate.request_item_id === item.request_item_id);
    return line && (!item.photos?.length || item.status === 'rejected');
  }).map((item) => ({ id: item.request_item_id, name: item.equipment_name, hint: `Quantity: ${item.released}` }));
  const returnLines = outstanding.filter((item) => beforeReadyIds.has(item.request_item_id))
    .map((item) => ({ id: item.request_item_id, name: item.equipment_name, hint: `Outstanding: ${item.outstanding}` }));
  const beforeReadyForAll = outstanding.length > 0 && outstanding.every((item) => beforeReadyIds.has(item.request_item_id));
  return (
    <Modal variant="centered" size="wide" title={tx ? `Borrowing ${tx.transaction_code}` : 'Borrowing details'} subtitle={tx && `From request ${tx.request_code}`} onClose={goBack} onBack={goBack}>
      {loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
        <div className="stack">
          <div className="row"><StatusBadge status={tx.display_status} label={BORROWING_STATUS_LABELS[tx.display_status]} />{tx.is_overdue && <span className="small" style={{ color: 'var(--error)' }}>{tx.days_overdue} day(s) overdue</span>}</div>
          <RequestProgress key={progressRefresh} requestId={tx.request_id} view="borrower" />
          <DetailList items={[['Released', fmtDateTime(tx.release_date)], ['Due', fmtDate(tx.due_date)], ['Outstanding', `${tx.outstanding_qty} of ${tx.released_qty} item(s)`], tx.release_remarks && ['Release remarks', tx.release_remarks]]} />
          {tx.outstanding_qty > 0 && (
            <>
              <Alert tone="warning">Ready for pickup. Collect your items at the locations below, then upload your before photos.</Alert>
              <div className="pickup-layout">
                <div className="stack-sm">
                  {Object.values((tx.items || []).reduce((groups, item) => {
                    const key = `${item.pickup_location}|${item.return_location}`;
                    if (!groups[key]) groups[key] = { pickup_location: item.pickup_location, return_location: item.return_location, office_hours: item.office_hours, location_notes: item.location_notes, category_name: item.category_name, items: [] };
                    groups[key].items.push(item);
                    return groups;
                  }, {})).map((group, index) => (
                    <div className="card card-pad pickup-location-card" key={index}>
                      <strong>{group.category_name}</strong>
                      <div className="small" style={{ marginTop: 6 }}>{group.items.map((item) => `${item.equipment_name} ×${item.outstanding}`).join(', ')}</div>
                      <DetailList items={[
                        ['Pick up at', group.pickup_location || 'Location to be announced, contact the admin'],
                        ['Return to', group.return_location || 'Location to be announced, contact the admin'],
                        ['Hours', group.office_hours || '—'],
                        ['Notes', group.location_notes || '—'],
                      ]} />
                    </div>
                  ))}
                </div>
                <div className="card card-pad pickup-next-step">
                  <strong>Next step</strong>
                  <div className="small muted" style={{ margin: '8px 0 12px' }}>Upload photos after you collect the approved items.</div>
                  {beforeUploadLines.length > 0 && <button type="button" className="btn btn-primary full-width-mobile" onClick={() => document.querySelector('[data-before-photos]')?.scrollIntoView({ behavior: 'smooth' })}><Camera size={16} /> Upload before photos</button>}
                </div>
              </div>
            </>)}
          <Section title="Equipment"><TransactionLines lines={tx.lines} /></Section>
          {tx.is_overdue && <Alert tone="error">
            <strong>This item is {tx.days_overdue} {tx.days_overdue === 1 ? 'day' : 'days'} overdue.</strong>
            <div>Please return it to the admin and upload your return photos as soon as possible. You can&apos;t make new borrowing requests until it&apos;s returned.</div>
            {tx.last_reminder_sent_at && <div>The admin sent you a reminder on {fmtDateTime(tx.last_reminder_sent_at)}.</div>}
          </Alert>}

          {tx.outstanding_qty > 0 && beforeUploadLines.length > 0 && !pending && (
            <Section title="Before-borrowing photos"><div data-before-photos>
              <PhotoForm lines={beforeUploadLines} endpoint={`/requests/${tx.request_id}/before-photos`} submitLabel="Submit before photos" onDone={after} onDirtyChange={setHasDraft}
                intro={<Alert tone="info" icon={Camera}>Take photos of the equipment you received.</Alert>} />
            </div>
            </Section>)}
          {tx.outstanding_qty > 0 && !pending && !beforeReadyForAll
            && <Alert tone="info">Upload before-borrowing photos for each item before submitting return photos.</Alert>}
          {tx.outstanding_qty > 0 && !pending && (
            beforeReadyForAll && <Section title="Return your equipment">
              {rejected && <Alert tone="warning">Your last return photos were sent back{rejected.admin_remarks ? `: ${rejected.admin_remarks}` : '.'} Please upload new ones.</Alert>}
              <PhotoForm lines={returnLines} endpoint={`/transactions/${id}/after-photos`} submitLabel="Submit return photos" onDone={after} onDirtyChange={setHasDraft}
                intro={<Alert tone="info" icon={Camera}>Return items to {tx.items?.[0]?.return_location || 'Location to be announced, contact the admin'}{tx.items?.[0]?.office_hours ? ` (${tx.items[0].office_hours})` : ''}.{tx.items?.[0]?.location_notes ? ` ${tx.items[0].location_notes}` : ''} Photograph each item you are returning. The return is complete once the Admin physically checks and confirms it.</Alert>} />
            </Section>)}
          {pending && <Alert tone="info">Your return photos were submitted. Hand the equipment to the Admin; the return is complete once they confirm it.</Alert>}

          {(tx.before || tx.after.length > 0) && <Section title="Photo comparison"><PhotoComparison before={tx.before} after={pending || tx.after[0]} /></Section>}
          <Section title="Return history"><ReturnHistory returns={tx.returns} /></Section>
        </div>)}
    </Modal>
  );
}
