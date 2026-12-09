import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Undo2 } from 'lucide-react';
import { Alert, DetailList, Field, Section, Spinner, StatusBadge } from '../../components/ui.jsx';
import Modal from '../../components/Modal.jsx';
import { PhotoComparison, SubmissionView } from '../../components/Photos.jsx';
import { ReturnHistory, TransactionLines } from '../../components/Borrowing.jsx';
import RequestProgress from '../../components/RequestProgress.jsx';
import { useRecord } from '../../hooks/useList.js';
import { post } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { BORROWING_STATUS_LABELS, CONDITIONS } from '../../utils/constants.js';
import { fmtDate, fmtDateTime, localInputToIso, nowLocalInput } from '../../utils/format.js';

export default function TransactionDrawer({ id, onClose, onChanged }) {
  const { data: tx, loading, error, reload } = useRecord(`/transactions/${id}`);
  const [confirming, setConfirming] = useState(false);
  const [progressRefresh, setProgressRefresh] = useState(0);
  const [reminderState, setReminderState] = useState({ id: null, at: null });
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderError, setReminderError] = useState('');
  const [clock, setClock] = useState(Date.now());
  const ui = useUi();
  const done = () => { reload(); onChanged?.(); setProgressRefresh((value) => value + 1); };
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const pending = tx?.after?.find((s) => s.status === 'pending');
  const lastAfter = pending || tx?.after?.[0];
  const reminderAt = reminderState.id === id ? reminderState.at : tx?.last_reminder_sent_at;
  const nextReminderAt = reminderAt ? new Date(reminderAt).getTime() + 24 * 60 * 60 * 1000 : 0;
  const reminderCooldown = nextReminderAt > clock;

  const sendReminder = async () => {
    setSendingReminder(true);
    setReminderError('');
    try {
      const result = await post(`/transactions/${id}/overdue-reminder`);
      setReminderState({ id, at: result.data.last_reminder_sent_at });
      setProgressRefresh((value) => value + 1);
      reload();
    } catch (e) {
      if (e.status === 429 && e.fields?.last_reminder_sent_at) {
        setReminderState({ id, at: e.fields.last_reminder_sent_at });
        setProgressRefresh((value) => value + 1);
      }
      setReminderError(e.status === 429 && e.fields?.next_allowed_at
        ? `Next reminder is allowed at ${fmtDateTime(e.fields.next_allowed_at)}.`
        : e.message);
    } finally {
      setSendingReminder(false);
    }
  };

  const copyContact = async (label, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      ui.success(`${label} copied.`);
    } catch {
      ui.error(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  return (
    <Modal variant="centered" size="wide" title={tx ? `Borrowing ${tx.transaction_code}` : 'Borrowing details'} subtitle={tx && `From request ${tx.request_code}`} onClose={onClose} onBack={onClose}>
      {loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
        <div className="stack">
          <div className="row"><StatusBadge status={tx.display_status} label={BORROWING_STATUS_LABELS[tx.display_status]} />{tx.is_overdue && <span className="small" style={{ color: 'var(--error)' }}>{tx.days_overdue} day(s) overdue</span>}</div>
          {tx.is_overdue && <div className="stack-sm">
            <div className="row">
              <button className="btn btn-danger-outline btn-sm" onClick={sendReminder} disabled={sendingReminder || reminderCooldown}>
                {sendingReminder ? <><Spinner /> Sending…</> : reminderCooldown ? 'Reminder sent' : 'Send reminder'}
              </button>
              <span className="small muted">
                {reminderAt
                  ? `Last reminder sent ${fmtDateTime(reminderAt)}${reminderCooldown ? ' · Next allowed in 24 hours' : ' · Reminder available again'}`
                  : 'No reminder sent yet'}
              </span>
            </div>
            {reminderError && <Alert tone="error">{reminderError}</Alert>}
            <div className="row small">
              <span>Email: {tx.borrower_email || '—'}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => copyContact('Email', tx.borrower_email)} disabled={!tx.borrower_email}><Copy size={14} /> Copy</button>
              <span>Phone: {tx.borrower_phone || '—'}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => copyContact('Phone', tx.borrower_phone)} disabled={!tx.borrower_phone}><Copy size={14} /> Copy</button>
            </div>
          </div>}
          <RequestProgress key={progressRefresh} requestId={tx.request_id} view="admin" />
          <DetailList items={[['Borrower', `${tx.borrower_name} (${tx.borrower_role})`], ['ID number', tx.borrower_id_number], ['Contact', `${tx.borrower_email} · ${tx.borrower_phone || '—'}`],
            ['College / program', `${tx.borrower_college || '—'} / ${tx.borrower_program || '—'}`], ['Released', `${fmtDateTime(tx.release_date)} by ${tx.released_by_name}`],
            ['Due', fmtDate(tx.due_date)], ['Outstanding', `${tx.outstanding_qty} of ${tx.released_qty} item(s)`], tx.release_remarks && ['Release remarks', tx.release_remarks]]} />
          <Section title="Released equipment"><TransactionLines lines={tx.lines} /></Section>

          {tx.outstanding_qty > 0 && (
            pending ? (
              <Alert tone="warning" icon={CheckCircle2}>
                <div className="row-between"><span><strong>Return photos are waiting.</strong> Physically check the equipment, then confirm the return.</span>
                  <button className="btn btn-primary btn-sm" onClick={() => setConfirming(true)}><Undo2 size={14} /> Review &amp; confirm return</button></div></Alert>
            ) : <Alert tone="info">The borrower has not submitted after-borrowing photos yet. A return can only be confirmed once they have.</Alert>
          )}

          <Section title="Photo comparison"><PhotoComparison before={tx.before} after={lastAfter} /></Section>
          {tx.after.length > 0 && <Section title="After-borrowing submissions">
            <div className="stack">{tx.after.map((s) => <div key={s.submission_id} className="card card-pad"><SubmissionView submission={s} title={`Submission #${s.submission_id}`} /></div>)}</div></Section>}
          <Section title="Return history"><ReturnHistory returns={tx.returns} /></Section>
        </div>)}
      {confirming && tx && pending && <ReturnForm tx={tx} submission={pending} onClose={() => setConfirming(false)} onDone={() => { setConfirming(false); done(); }} />}
    </Modal>
  );
}

function ReturnForm({ tx, submission, onClose, onDone }) {
  const ui = useUi();
  const documented = useMemo(() => new Set(submission.photos.map((p) => p.request_item_id)), [submission]);
  const open = tx.lines.filter((l) => l.quantity_outstanding > 0);
  const [rows, setRows] = useState(() => Object.fromEntries(open.map((l) => [l.transaction_item_id, {
    quantity_returned: documented.has(l.request_item_id) ? l.quantity_outstanding : 0, condition_on_return: 'good', quantity_unusable: 0, remarks: '' }])));
  const [remarks, setRemarks] = useState('');
  const [when, setWhen] = useState(nowLocalInput());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const upd = (id, patch) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const items = open.map((l) => {
        const r = rows[l.transaction_item_id];
        return { transaction_item_id: l.transaction_item_id, quantity_returned: Number(r.quantity_returned) || 0, condition_on_return: r.condition_on_return,
          quantity_unusable: r.condition_on_return === 'damaged' ? Number(r.quantity_returned) || 0 : Number(r.quantity_unusable) || 0, remarks: r.remarks };
      });
      const res = await post('/returns', { transaction_id: tx.transaction_id, submission_id: submission.submission_id, return_remarks: remarks, return_date: localInputToIso(when), items });
      ui.success(res.message || 'Return confirmed.'); onDone();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const rejectDocs = async () => {
    const reason = await ui.confirm({ title: 'Send photos back', confirmLabel: 'Send back', danger: true, reasonLabel: 'What should the borrower fix?', reasonRequired: true,
      message: 'The borrower will be asked to upload new after-borrowing photos.' });
    if (!reason || reason === true) return;
    try { const r = await post(`/returns/docs/${submission.submission_id}/reject`, { remarks: reason }); ui.success(r.message || 'Photos sent back.'); onDone(); } catch (e) { ui.error(e.message); }
  };

  return (
    <Modal title="Confirm return" subtitle={`${tx.transaction_code} · ${tx.borrower_name}`} size="xl" onClose={onClose}
      footer={<><button className="btn btn-danger-outline" onClick={rejectDocs} disabled={busy}>Send photos back</button><span className="grow" />
        <button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner />} Confirm return</button></>}>
      <div className="stack">
        {error && <Alert tone="error">{error}</Alert>}
        <Alert tone="info">Only record what you have physically checked. Equipment marked <strong>damaged</strong> (or unusable) is not added back to available stock.</Alert>
        <PhotoComparison before={tx.before} after={submission} />
        <div className="table-wrap card"><table className="data stack-mobile">
          <thead><tr><th>Equipment</th><th>Outstanding</th><th>Returning now</th><th>Condition</th><th>Unusable</th><th>Remarks</th></tr></thead>
          <tbody>{open.map((l) => {
            const r = rows[l.transaction_item_id]; const has = documented.has(l.request_item_id); const dmg = r.condition_on_return === 'damaged';
            return (
              <tr key={l.transaction_item_id}>
                <td data-label="Equipment"><div className="cell-main">{l.equipment_name}</div><div className="cell-sub">{l.asset_tag ? `Asset ${l.asset_tag}` : l.equipment_code}{!has && ' · no after photo'}</div></td>
                <td data-label="Outstanding">{l.quantity_outstanding}</td>
                <td data-label="Returning now"><input type="number" min="0" max={l.quantity_outstanding} className="input" style={{ width: 84 }} disabled={!has}
                  value={r.quantity_returned} onChange={(e) => upd(l.transaction_item_id, { quantity_returned: e.target.value })} aria-label={`Quantity returned for ${l.equipment_name}`} /></td>
                <td data-label="Condition"><select className="select" value={r.condition_on_return} disabled={!has} onChange={(e) => upd(l.transaction_item_id, { condition_on_return: e.target.value })} aria-label="Condition on return">
                  {CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></td>
                <td data-label="Unusable"><input type="number" min="0" max={Number(r.quantity_returned) || 0} className="input" style={{ width: 84 }} disabled={!has || dmg}
                  value={dmg ? r.quantity_returned : r.quantity_unusable} onChange={(e) => upd(l.transaction_item_id, { quantity_unusable: e.target.value })} aria-label="Unusable quantity" /></td>
                <td data-label="Remarks"><input className="input" maxLength={500} value={r.remarks} disabled={!has} onChange={(e) => upd(l.transaction_item_id, { remarks: e.target.value })} placeholder="Optional" /></td>
              </tr>);
          })}</tbody></table></div>
        <div className="form-grid">
          <Field label="Return date and time" htmlFor="ret-when" hint="Leave as now unless you are recording an earlier return."><input id="ret-when" type="datetime-local" className="input" value={when} max={nowLocalInput()} onChange={(e) => setWhen(e.target.value)} /></Field>
          <Field label="Overall remarks" htmlFor="ret-rem"><input id="ret-rem" className="input" maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></Field>
        </div>
      </div>
    </Modal>
  );
}
