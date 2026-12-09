import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Bell, BarChart3, ClipboardList, History, LayoutDashboard, LockKeyhole, LogOut, Menu, Package, PackageSearch, ShieldCheck, User, Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { get } from '../api/client.js';
import { initials } from '../utils/format.js';

const ADMIN_NAV = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admin/accounts', label: 'Account Management', icon: Users, badge: 'pending' },
  { to: '/admin/equipment', label: 'Equipment Management', icon: Package },
  { to: '/admin/borrowing', label: 'Borrowing Management', icon: ClipboardList },
  { to: '/admin/overdue', label: 'Overdue Monitoring', icon: AlertTriangle },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/audit-logs', label: 'Audit Logs', icon: History },
  { to: '/admin/profile', label: 'Profile and Settings', icon: User },
];
const BORROWER_NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/catalog', label: 'Equipment Catalog', icon: PackageSearch },
  { to: '/borrowings', label: 'Borrowing', icon: ClipboardList },
  { to: '/profile', label: 'Profile', icon: User },
];

export default function AppShell({ children }) {
  const { user, logout, isAdmin } = useAuth();
  const pending = user?.account_status === 'pending';
  const nav = isAdmin ? ADMIN_NAV : BORROWER_NAV;
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [counts, setCounts] = useState({ unread: 0, pending: 0 });
  const loc = useLocation();
  const navigate = useNavigate();
  const menuRef = useRef(null);

  useEffect(() => { setOpen(false); setMenu(false); }, [loc.pathname]);

  // Refresh counters on navigation, visibility changes, and page-announced updates.
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [n, p] = await Promise.all([get('/notifications/unread-count'), isAdmin ? get('/users/summary') : Promise.resolve(null)]);
        if (live) setCounts({ unread: n.count, pending: p?.pending || 0 });
      } catch { /* the shell must never break the page */ }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    load();
    const t = setInterval(load, 10000);
    window.addEventListener('counts:refresh', load);
    window.addEventListener('data:refresh', load);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener('counts:refresh', load);
      window.removeEventListener('data:refresh', load);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [isAdmin, loc.pathname]);

  useEffect(() => {
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const doLogout = async () => { await logout(); navigate('/login', { replace: true }); };
  const notifPath = isAdmin ? '/admin/notifications' : '/notifications';
  const profilePath = isAdmin ? '/admin/profile' : '/profile';

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <div className="brand-logo" aria-hidden="true">
            <img src="/campus-equipment-logo.png" alt="" />
          </div>
          <div><div className="t1">Campus Equipment</div><div className="t2">Borrowing and Inventory System</div></div>
        </div>
        <nav className="sidebar-nav">
          {nav.map((n) => {
            const count = n.badge ? counts[n.badge] : 0;
            if (pending && n.to === '/borrowings') {
              return <div key={n.to} className="nav-item nav-item-locked" aria-disabled="true" title="Borrowing unlocks after approval.">
                <n.icon size={18} /><span>{n.label}</span><LockKeyhole size={15} />
              </div>;
            }
            return (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
                <n.icon size={18} /><span>{n.label}</span>{count > 0 && <span className="count">{count > 99 ? '99+' : count}</span>}
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-foot">Campus Equipment</div>
      </aside>
      <div className={`scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="spacer" />
          <Link to={notifPath} className="icon-btn" aria-label={`Notifications, ${counts.unread} unread`}>
            <Bell size={19} />{counts.unread > 0 && <span className="dot">{counts.unread > 99 ? '99+' : counts.unread}</span>}
          </Link>
          <div style={{ position: 'relative' }} ref={menuRef}>
            <button className="user-chip" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}>
              <span className="avatar">{initials(user.full_name)}</span>
              <span className="who"><div className="n">{user.full_name}</div><div className="r">{user.role_name}</div></span>
            </button>
            {menu && (
              <div className="menu" role="menu">
                <Link className="menu-item" to={profilePath} role="menuitem"><User size={16} /> {isAdmin ? 'Profile and Settings' : 'Profile'}</Link>
                <div className="menu-sep" />
                <button className="menu-item" onClick={doLogout} role="menuitem"><LogOut size={16} /> Sign out</button>
              </div>
            )}
          </div>
        </header>
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
