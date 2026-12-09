import { Link } from 'react-router-dom';
import { AlertTriangle, Bell, CalendarClock, ClipboardList, PackageOpen, PackageSearch } from 'lucide-react';
import { EmptyState, ErrorState, Loading, PageHeader, StatCard, StatusBadge } from '../../components/ui.jsx';
import { BORROWING_STATUS_LABELS } from '../../utils/constants.js';
import { useRecordRaw } from '../admin/useRaw.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { fmtDate, fmtDateTime, timeAgo } from '../../utils/format.js';
import PendingAccountNotices from '../../components/PendingAccountNotices.jsx';

export default function BorrowerDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useRecordRaw('/dashboard');
  const pending = user?.account_status === 'pending';
  if (loading) return <><PendingAccountNotices user={user} /><PageHeader title="Dashboard" /><Loading rows={6} /></>;
  if (error) return <><PendingAccountNotices user={user} /><ErrorState message={error} onRetry={reload} /></>;
  const s = data.stats;

  return (
    <>
      <PendingAccountNotices user={user} />
      <PageHeader title={`Welcome, ${user.first_name}`} subtitle={pending ? 'Browse equipment while your account is under review.' : 'Your borrowing summary at a glance.'}
        actions={<Link to="/catalog" className="btn btn-primary"><PackageSearch size={16} /> Browse equipment</Link>} />
      <div className={`grid ${pending ? '' : 'grid-4'}`} style={{ marginBottom: 16 }}>
        <StatCard icon={PackageSearch} label="Equipment available now" value={s.available_equipment} tone="good" to="/catalog" />
        {!pending && <StatCard icon={ClipboardList} label="Pending requests" value={s.pending_requests} tone={s.pending_requests ? 'warn' : ''} to="/borrowings?tab=requests&status=pending" />}
        {!pending && <StatCard icon={PackageOpen} label="Active borrowings" value={s.active_borrowings} sub={s.approved_awaiting_release ? `${s.approved_awaiting_release} approved, awaiting release` : undefined} to="/borrowings?tab=active" />}
        {!pending && <StatCard icon={AlertTriangle} label="Overdue" value={s.overdue_items} tone={s.overdue_items ? 'bad' : 'good'} to="/borrowings?tab=active" />}
      </div>

      {!pending && data.overdue.length > 0 && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}><AlertTriangle size={16} />
          <div><strong>You have overdue equipment.</strong> Please return it as soon as possible.
            {data.overdue.map((o) => <div key={o.transaction_id} className="small">{o.transaction_code}: {o.equipment} — {o.days_overdue} day(s) overdue (was due {fmtDate(o.due_date)})</div>)}</div></div>
      )}

      {!pending && <div className="grid grid-2">
        <div className="card"><div className="card-head"><h2>Due soon</h2><Link to="/borrowings?tab=active" className="small">My borrowings</Link></div>
          <div className="card-body">
            {data.upcoming.length === 0 ? <EmptyState icon={CalendarClock} title="Nothing due this week" /> : data.upcoming.map((u) => (
              <div className="list-item" key={u.transaction_id}>
                <div className="grow"><div className="strong">{u.equipment}</div><div className="small muted">{u.transaction_code} · due {fmtDate(u.due_date)}</div></div>
              </div>
            ))}
          </div></div>
        <div className="card"><div className="card-head"><h2>Recent requests</h2><Link to="/borrowings?tab=requests" className="small">View all</Link></div>
          <div className="card-body">
            {data.recentRequests.length === 0 ? <EmptyState icon={ClipboardList} title="No requests yet" message="Pick equipment from the catalog to make your first request." /> : data.recentRequests.map((r) => (
              <div className="list-item" key={r.request_id}>
                <div className="grow"><Link to={`/borrowings?tab=requests&request=${r.request_id}`} state={{ detailBack: true }} className="strong">{r.request_code}</Link>
                  <div className="small muted truncate">{r.equipment}</div><div className="xs muted">{timeAgo(r.updated_at)}</div></div>
                <StatusBadge status={r.display_status} label={BORROWING_STATUS_LABELS[r.display_status]} />
              </div>
            ))}
          </div></div>
      </div>}

      <div className="card" style={{ marginTop: 16 }}><div className="card-head"><h2>Latest notifications</h2><Link to="/notifications" className="small">View all</Link></div>
        <div className="card-body">
          {data.notifications.length === 0 ? <EmptyState icon={Bell} title="No notifications" /> : data.notifications.map((n) => (
            <div className="list-item" key={n.notification_id}>
              <div className="grow"><div className={n.is_read ? '' : 'strong'}>{n.title}</div><div className="small muted">{n.message}</div><div className="xs muted">{fmtDateTime(n.created_at)}</div></div>
              {!n.is_read && <span className="unread-dot" style={{ width: 8, height: 8, background: 'var(--crimson)', borderRadius: '50%', marginTop: 6 }} />}
            </div>
          ))}
        </div></div>
    </>
  );
}
