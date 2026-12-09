import { Link } from 'react-router-dom';
import { AlertTriangle, Camera, ClipboardList, Package, PackageCheck, PackageOpen, Users, UserCheck } from 'lucide-react';
import { ErrorState, Loading, PageHeader, StatCard, StatusBadge } from '../../components/ui.jsx';
import { Donut, GroupedBars, StockBars } from '../../components/Charts.jsx';
import { BORROWING_STATUS_LABELS } from '../../utils/constants.js';
import { useRecordRaw } from './useRaw.js';
import { fmtDateTime, timeAgo, titleCase } from '../../utils/format.js';

const STATUS_COLORS = { pending: 'var(--warning)', ready_to_release: 'var(--info)', awaiting_admin_check: 'var(--info)', partially_returned: 'var(--warning)',
  overdue: 'var(--error)', borrowed: 'var(--info)', returned: 'var(--success)', rejected: 'var(--error)', cancelled: 'var(--neutral)' };

export default function AdminDashboard() {
  const { data, loading, error, reload } = useRecordRaw('/dashboard');
  if (loading) return <><PageHeader title="Dashboard" /><Loading rows={6} /></>;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const s = data.stats;

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live overview of accounts, inventory and borrowing activity." />
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <StatCard icon={UserCheck} label="Pending accounts" value={s.pending_accounts} tone={s.pending_accounts ? 'warn' : ''} to="/admin/accounts?tab=pending" />
        <StatCard icon={ClipboardList} label="Pending requests" value={s.pending_requests} tone={s.pending_requests ? 'warn' : ''} to="/admin/borrowing?tab=requests&status=pending" />
        <StatCard icon={Camera} label="Returns awaiting verification" value={s.returns_awaiting_verification}
          to="/admin/borrowing?tab=returns" />
        <StatCard icon={AlertTriangle} label="Overdue borrowings" value={s.overdue_transactions} sub={`${s.overdue_equipment} item(s) outstanding`} tone={s.overdue_transactions ? 'bad' : 'good'} to="/admin/overdue" />
        <StatCard icon={Users} label="Registered users" value={s.total_users} to="/admin/accounts" />
        <StatCard icon={Package} label="Equipment types" value={s.equipment_types} sub={`${s.total_equipment} units in total`} to="/admin/equipment" />
        <StatCard icon={PackageCheck} label="Available equipment" value={s.available_equipment} tone="good" to="/admin/equipment?tab=inventory" />
        <StatCard icon={PackageOpen} label="Currently borrowed" value={s.borrowed_equipment} sub={`${s.active_borrowings} active borrowing(s)`} to="/admin/borrowing?tab=active" />
      </div>

      <div className="grid grid-main" style={{ marginBottom: 16 }}>
        <div className="card"><div className="card-head"><h2>Requests and releases, last 6 months</h2></div>
          <div className="card-body"><GroupedBars data={data.monthly} series={[{ key: 'requests', label: 'Requests', color: 'var(--color-primary)' }, { key: 'releases', label: 'Releases', color: 'var(--color-logo-background)' }]} /></div></div>
        <div className="card"><div className="card-head"><h2>Requests by status</h2></div>
          <div className="card-body"><Donut data={data.requestsByStatus.map((r) => ({ label: BORROWING_STATUS_LABELS[r.status] || titleCase(r.status), value: r.count, color: STATUS_COLORS[r.status] || 'var(--text-2)' }))} /></div></div>
      </div>

      <div className="grid grid-2">
        <div className="card"><div className="card-head"><h2>Stock by category</h2><Link to="/admin/equipment?tab=categories" className="small">Manage</Link></div>
          <div className="card-body">{data.byCategory.length ? <StockBars data={data.byCategory} /> : <p className="muted small">No categories yet.</p>}</div></div>
        <div className="stack">
          <div className="card"><div className="card-head"><h2>Recent requests</h2><Link to="/admin/borrowing?tab=requests" className="small">View all</Link></div>
            <div className="card-body">
              {data.recentRequests.length === 0 && <p className="muted small">No requests yet.</p>}
              {data.recentRequests.map((r) => (
                <div className="list-item" key={r.request_id}>
                  <div className="grow"><Link to={`/admin/borrowing?tab=requests&request=${r.request_id}`} state={{ detailBack: true }} className="strong">{r.request_code}</Link>
                    <div className="small muted">{r.borrower_name} · {r.item_count} item(s) · {timeAgo(r.requested_date)}</div></div>
                  <StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} />
                </div>
              ))}
            </div></div>
          <div className="card"><div className="card-head"><h2>Recent activity</h2><Link to="/admin/audit-logs" className="small">Audit logs</Link></div>
            <div className="card-body">
              {data.recentActivity.length === 0 && <p className="muted small">No activity yet.</p>}
              {data.recentActivity.map((a) => (
                <div className="list-item" key={a.audit_id}>
                  <div className="grow"><div className="small strong">{titleCase(a.action.replace('.', ' '))}</div><div className="xs muted">{a.user_name || 'System'} · {fmtDateTime(a.created_at)}</div></div>
                </div>
              ))}
            </div></div>
        </div>
      </div>
    </>
  );
}
