import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bell, CheckCheck, ClipboardCheck, Package, UserCheck } from 'lucide-react';
import { PageHeader, Pagination, EmptyState, ErrorState, Loading } from '../../components/ui.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import { useFilters } from '../../hooks/useFilters.js';
import { useList } from '../../hooks/useList.js';
import { post } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { timeAgo } from '../../utils/format.js';

const KEYS = ['unread'];
const iconFor = (t) => (/overdue|due/.test(t) ? AlertTriangle : /account/.test(t) ? UserCheck : /return|release|request|ready/.test(t) ? ClipboardCheck : /stock|equipment/.test(t) ? Package : Bell);

export default function Notifications() {
  const filters = useFilters(KEYS);
  const nav = useNavigate();
  const ui = useUi();
  const list = useList('/notifications', { unread: filters.values.unread, page: filters.page, limit: 15 });
  const refreshCounts = () => window.dispatchEvent(new Event('counts:refresh'));

  const open = async (n) => {
    if (!n.is_read) { try { await post(`/notifications/${n.notification_id}/read`); refreshCounts(); } catch { /* still navigate */ } }
    if (n.link_path) nav(n.link_path, /(?:request|transaction)=/.test(n.link_path) ? { state: { detailBack: true } } : undefined);
    else list.reload();
  };
  const readAll = async () => {
    try { await post('/notifications/read-all'); ui.success('All notifications marked as read.'); refreshCounts(); list.reload(); } catch (e) { ui.error(e.message); }
  };

  return (
    <>
      <PageHeader title="Notifications" subtitle="Updates about your accounts, requests and borrowings."
        actions={<button className="btn btn-secondary" onClick={readAll}><CheckCheck size={16} /> Mark all as read</button>} />
      <div className="card">
        <FilterBar filters={filters} noSearch total={list.total} loading={list.loading}
          fields={[{ key: 'unread', label: 'Show', all: 'All notifications', options: [{ value: '1', label: 'Unread only' }] }]} />
        {list.error ? <ErrorState message={list.error} onRetry={list.reload} />
          : list.loading && !list.rows.length ? <Loading />
            : !list.rows.length ? <EmptyState icon={Bell} title="No notifications" message={filters.values.unread ? 'You have no unread notifications.' : 'You are all caught up.'} />
              : list.rows.map((n) => {
                const I = iconFor(n.notification_type);
                return (
                  <div key={n.notification_id} className={`notif ${n.is_read ? '' : 'unread'}`} role="button" tabIndex={0} onClick={() => open(n)} onKeyDown={(e) => e.key === 'Enter' && open(n)}>
                    <div className="ico"><I size={18} /></div>
                    <div className="grow"><div className="strong">{n.title}</div><div className="small muted">{n.message}</div><div className="xs muted" style={{ marginTop: 4 }}>{timeAgo(n.created_at)}</div></div>
                    {!n.is_read && <span className="unread-dot" aria-label="Unread" />}
                  </div>
                );
              })}
        <Pagination page={list.extra?.page || 1} totalPages={list.totalPages} total={list.total} limit={15} onPage={filters.setPage} />
      </div>
    </>
  );
}
