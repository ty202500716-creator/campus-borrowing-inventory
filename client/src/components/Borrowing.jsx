import { imageUrl } from '../api/client.js';
import { fmtDate, fmtDateTime } from '../utils/format.js';
import { Badge, StatusBadge } from './ui.jsx';

export const ItemThumb = ({ p, name }) => (p ? <img className="thumb" src={imageUrl(p)} alt={name} loading="lazy" /> : <div className="thumb" aria-hidden="true" />);

export function RequestItems({ items, requestStatus }) {
  const tones = { pending: 'warning', approved: 'success', rejected: 'error' };
  return (
    <div className="table-wrap card"><table className="data stack-mobile"><thead><tr><th>Equipment</th><th>Requested</th><th>Available now</th><th>Admin decision</th></tr></thead>
      <tbody>{(items || []).map((i) => {
        const released = requestStatus === 'released';
        const label = released
          ? i.item_status === 'rejected' ? 'Rejected / Not released'
            : i.released_quantity > 0 ? 'Released' : 'Approved / Not released'
          : i.item_status ? `${i.item_status[0].toUpperCase()}${i.item_status.slice(1)}` : 'Pending';
        const tone = released && i.item_status === 'approved' && !i.released_quantity ? 'neutral' : tones[i.item_status] || 'neutral';
        return (
          <tr key={i.request_item_id}>
            <td data-label="Equipment"><div className="cell-flex"><ItemThumb p={i.image_path} name={i.equipment_name} /><div><div className="cell-main">{i.equipment_name}</div><div className="cell-sub">{i.equipment_code}</div></div></div></td>
            <td data-label="Requested"><strong>{i.quantity}</strong></td>
            <td data-label="Available now">{i.is_active ? i.available_quantity : <span className="muted">Deactivated</span>}</td>
            <td data-label="Admin decision"><div className="stack-sm" style={{ gap: 4 }}>
              <Badge tone={tone}>{label}</Badge>
              {released && i.item_status === 'approved' && i.released_quantity > 0 && <span className="small">Released quantity: {i.released_quantity}</span>}
              {i.item_admin_remarks && <span className="small" role="note">Reason: {i.item_admin_remarks}</span>}
              {i.item_reviewed_at && <span className="muted xs">Reviewed {fmtDateTime(i.item_reviewed_at)}{i.item_reviewed_by_name ? ` by ${i.item_reviewed_by_name}` : ''}</span>}
            </div></td>
          </tr>
        );
      })}</tbody></table></div>
  );
}

export function TransactionLines({ lines }) {
  return (
    <div className="table-wrap card"><table className="data stack-mobile"><thead><tr><th>Equipment</th><th>Released</th><th>Returned</th><th>Outstanding</th><th>Condition at release</th></tr></thead>
      <tbody>{lines.map((l) => (
        <tr key={l.transaction_item_id}>
          <td data-label="Equipment"><div className="cell-flex"><ItemThumb p={l.image_path} name={l.equipment_name} /><div><div className="cell-main">{l.equipment_name}</div>
            <div className="cell-sub">{l.asset_tag ? `Asset ${l.asset_tag}${l.serial_number ? ` · S/N ${l.serial_number}` : ''}` : l.equipment_code}</div></div></div></td>
          <td data-label="Released">{l.quantity_released}</td><td data-label="Returned">{l.quantity_returned}</td>
          <td data-label="Outstanding"><strong>{l.quantity_outstanding}</strong></td>
          <td data-label="Condition at release">{l.condition_at_release ? <StatusBadge status={l.condition_at_release} /> : '—'}</td>
        </tr>))}</tbody></table></div>
  );
}

export function ReturnHistory({ returns }) {
  if (!returns?.length) return <p className="muted small">No return has been confirmed yet.</p>;
  return (
    <div className="stack-sm">
      {returns.map((r) => (
        <div key={r.return_id} className="card card-pad">
          <div className="row-between"><strong>{r.return_code}</strong><span className="muted small">{fmtDateTime(r.return_date)} · confirmed by {r.processed_by_name}</span></div>
          {r.return_remarks && <p className="small muted" style={{ marginTop: 4 }}>{r.return_remarks}</p>}
          <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {(r.items || []).map((i, k) => (
              <li key={k}>{i.equipment_name}{i.asset_tag ? ` (${i.asset_tag})` : ''}: {i.quantity_returned} returned, condition <strong>{i.condition_on_return}</strong>
                {i.quantity_unusable > 0 && <> — <span style={{ color: 'var(--error)' }}>{i.quantity_unusable} unusable (not restocked)</span></>}{i.remarks ? ` — ${i.remarks}` : ''}</li>))}
          </ul>
        </div>))}
    </div>
  );
}

export const dateRange = (a, b) => `${fmtDate(a)} → ${fmtDate(b)}`;
