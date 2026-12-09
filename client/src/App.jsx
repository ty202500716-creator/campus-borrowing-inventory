import { useEffect, useRef } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import AppShell from './components/AppShell.jsx';
import { Loading } from './components/ui.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/auth/Login.jsx';
import Register from './pages/auth/Register.jsx';
import AdminDashboard from './pages/admin/Dashboard.jsx';
import Accounts from './pages/admin/Accounts.jsx';
import EquipmentManagement from './pages/admin/EquipmentManagement.jsx';
import BorrowingManagement from './pages/admin/BorrowingManagement.jsx';
import Overdue from './pages/admin/Overdue.jsx';
import Reports from './pages/admin/Reports.jsx';
import AuditLogs from './pages/admin/AuditLogs.jsx';
import BorrowerDashboard from './pages/borrower/Dashboard.jsx';
import Catalog from './pages/borrower/Catalog.jsx';
import MyBorrowings from './pages/borrower/MyBorrowings.jsx';
import Notifications from './pages/shared/Notifications.jsx';
import Profile from './pages/shared/Profile.jsx';

const home = (user) => (user?.role === 'admin' ? '/admin/dashboard' : '/dashboard');

function Guard({ role }) {
  const { user, ready, refresh } = useAuth();
  const loc = useLocation();
  const locationKey = `${loc.pathname}${loc.search}`;
  const previousLocation = useRef(locationKey);
  useEffect(() => {
    if (previousLocation.current === locationKey) return;
    previousLocation.current = locationKey;
    if (ready && user) refresh({ silent: true });
  }, [locationKey, ready, user, refresh]);
  if (!ready) return <div className="page"><Loading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (role === 'admin' && user.role !== 'admin') return <Navigate to={home(user)} replace />;
  if (role === 'borrower' && user.role === 'admin') return <Navigate to={home(user)} replace />;
  if (role === 'borrower' && user.account_status === 'pending' && loc.pathname.startsWith('/borrowings')) {
    return <Navigate to="/dashboard" replace />;
  }
  return <AppShell><Outlet /></AppShell>;
}

function Public() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="page"><Loading /></div>;
  if (user) return <Navigate to={home(user)} replace />;
  return <Outlet />;
}

function Root() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="page"><Loading /></div>;
  if (user && (user.role === 'admin' || location.pathname !== '/')) return <Navigate to={home(user)} replace />;
  return <Home />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Root />} />
      <Route element={<Public />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/register/success" element={<Navigate to="/login" replace />} />
        <Route path="/register/student" element={<Register kind="student" />} />
        <Route path="/register/staff" element={<Register kind="staff" />} />
      </Route>

      <Route element={<Guard role="admin" />}>
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/admin/accounts" element={<Accounts />} />
        <Route path="/admin/equipment" element={<EquipmentManagement />} />
        <Route path="/admin/borrowing" element={<BorrowingManagement />} />
        <Route path="/admin/overdue" element={<Overdue />} />
        <Route path="/admin/notifications" element={<Notifications />} />
        <Route path="/admin/reports" element={<Reports />} />
        <Route path="/admin/audit-logs" element={<AuditLogs />} />
        <Route path="/admin/profile" element={<Profile />} />
      </Route>

      <Route element={<Guard role="borrower" />}>
        <Route path="/dashboard" element={<BorrowerDashboard />} />
        <Route path="/catalog" element={<Catalog />} />
        <Route path="/borrowings" element={<MyBorrowings />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/profile" element={<Profile />} />
      </Route>

      <Route path="*" element={<Root />} />
    </Routes>
  );
}
