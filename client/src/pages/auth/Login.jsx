import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Eye, EyeOff, LogIn, LockKeyhole, Mail,
} from 'lucide-react';
import { Alert, Field, Spinner } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { safeInternalPath } from '../../utils/safeRedirect.js';
import '../../styles/login.css';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(''); setFields({});
    try {
      const u = await login(form.email.trim(), form.password);
      const wanted = safeInternalPath(new URLSearchParams(loc.search).get('redirect'))
        || safeInternalPath(loc.state?.from);
      const ok = u.role !== 'admin' && wanted && !wanted.startsWith('/admin');
      nav(u.role === 'admin' ? '/admin/dashboard' : (ok ? wanted : '/dashboard'), { replace: true });
    } catch (err) {
      setError(err.message); setFields(err.fields || {});
    } finally { setBusy(false); }
  };

  return (
    <div className="login-page">
      <div className="login-shell">
        <header className="login-workspace-header">
          <Link to="/" className="login-brand-lockup">
            <div className="brand-logo login-brand-logo" aria-hidden="true">
              <img src="/campus-equipment-logo.png" alt="" />
            </div>
            <span>
              <strong>Campus Equipment</strong>
              <small>Borrowing and Inventory System</small>
            </span>
          </Link>
          <nav className="login-nav" aria-label="Login navigation">
            <Link to="/" className="login-home-link"><ArrowLeft size={15} /> Home</Link>
            <Link to={`/register${loc.search}`} className="login-register-link">Register</Link>
          </nav>
        </header>

        <main className="login-workspace">
          <section className="login-card" aria-labelledby="login-title">
            <header className="login-card-heading">
              <h1 id="login-title">Welcome back</h1>
              <p>Sign in to access the Campus Equipment portal.</p>
            </header>

            <form className="login-form" onSubmit={submit} noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <Field label="Email" htmlFor="email" error={fields.email} className="login-field">
                <span className="login-input-wrap">
                  <Mail className="login-input-icon" size={18} aria-hidden="true" />
                  <input
                    id="email"
                    className="login-input"
                    type="email"
                    autoComplete="email"
                    placeholder="name@school.edu.ph"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    aria-invalid={Boolean(fields.email)}
                    required
                    autoFocus
                  />
                </span>
              </Field>

              <Field label="Password" htmlFor="password" error={fields.password} className="login-field">
                <span className="login-input-wrap">
                  <LockKeyhole className="login-input-icon" size={18} aria-hidden="true" />
                  <input
                    id="password"
                    className="login-input login-password-input"
                    type={show ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    aria-invalid={Boolean(fields.password)}
                    required
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? 'Hide password' : 'Show password'}
                  >
                    {show ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </span>
              </Field>

              <button className="login-submit" type="submit" disabled={busy}>
                {busy ? <Spinner /> : <LogIn size={19} />}
                <span>Sign in</span>
              </button>
            </form>

            <div className="login-register-callout">
              <p>
                New here? <Link to={`/register${loc.search}`}>Create an account</Link>
              </p>
            </div>
          </section>

          <ol className="login-process-strip" aria-label="How equipment borrowing works">
            <li><span>01</span><div><strong>Request</strong><small>Choose items and submit</small></div></li>
            <li><span>02</span><div><strong>Approval</strong><small>Wait for staff review</small></div></li>
            <li><span>03</span><div><strong>Pickup &amp; return</strong><small>Collect and return on time</small></div></li>
          </ol>

          <footer className="login-support">
            <span>Need account approval? Contact your college custodian or email </span>
            <a href="mailto:support@school.edu.ph">support@school.edu.ph</a>
          </footer>
        </main>

        <footer className="login-page-footer">
          <span>© CAMPUS EQUIP</span>
          <span>Zamboanga City</span>
        </footer>
      </div>
    </div>
  );
}
