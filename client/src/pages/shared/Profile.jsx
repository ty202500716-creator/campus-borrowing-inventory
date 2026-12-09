import { useState } from 'react';
import { KeyRound, Save } from 'lucide-react';
import { Alert, DetailList, Field, PageHeader, Spinner, StatusBadge } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useUi } from '../../context/UiContext.jsx';
import { put } from '../../api/client.js';
import { YEAR_LEVELS } from '../../utils/constants.js';
import { fmtDateTime, initials } from '../../utils/format.js';

export default function Profile() {
  const { user, setUser } = useAuth();
  const ui = useUi();
  const initialPhone = (() => {
    const digits = String(user.phone_number || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('63')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    if (digits.length === 10) return digits;
    return '';
  })();
  const [form, setForm] = useState({ first_name: user.first_name, middle_initial: user.middle_initial || '', last_name: user.last_name, phone_number: initialPhone,
    year_level: user.year_level || '', department: user.department || '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [pwErrors, setPwErrors] = useState({});
  const [pwBusy, setPwBusy] = useState(false);
  const on = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const onPhone = (e) => setForm({ ...form, phone_number: e.target.value.replace(/\D/g, '').slice(0, 10) });

  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErrors({});
    try { const r = await put('/auth/me', { ...form, phone_number: `+63${form.phone_number}` }); setUser(r.user); ui.success(r.message); }
    catch (err) { setErrors(err.fields || {}); ui.error(err.message); } finally { setBusy(false); }
  };
  const changePw = async (e) => {
    e.preventDefault(); setPwBusy(true); setPwErrors({});
    try { const r = await put('/auth/password', pw); ui.success(r.message); setPw({ current_password: '', new_password: '', confirm_password: '' }); }
    catch (err) { setPwErrors(err.fields || {}); ui.error(err.message); } finally { setPwBusy(false); }
  };

  const isStudent = user.role === 'student'; const isStaff = user.role === 'staff';
  return (
    <>
      <PageHeader title={user.role === 'admin' ? 'Profile and Settings' : 'Profile'} subtitle="Update your contact details and password." />
      <div className="grid grid-main">
        <div className="stack">
          <form className="card card-pad stack" onSubmit={save} noValidate>
            <h2>Personal information</h2>
            <div className="form-grid">
              <Field label="First name" required error={errors.first_name} htmlFor="p-fn"><input id="p-fn" className="input" value={form.first_name} onChange={on('first_name')} /></Field>
              <div className="form-grid" style={{ gridTemplateColumns: '90px 1fr' }}>
                <Field label="M.I." error={errors.middle_initial} htmlFor="p-mi"><input id="p-mi" className="input" value={form.middle_initial} onChange={on('middle_initial')} /></Field>
                <Field label="Last name" required error={errors.last_name} htmlFor="p-ln"><input id="p-ln" className="input" value={form.last_name} onChange={on('last_name')} /></Field>
              </div>
              <Field label="Email" hint="Email cannot be changed."><input className="input" value={user.email} disabled /></Field>
              <Field label="Phone number" required error={errors.phone_number} hint="Exactly 10 digits after +63." htmlFor="p-ph">
                <span className="profile-phone"><span>+63</span><input id="p-ph" className="input" type="tel" inputMode="numeric" value={form.phone_number} onChange={onPhone} placeholder="9171234567" maxLength={10} /></span>
              </Field>
              {isStudent && (
                <Field label="Year level" required error={errors.year_level} htmlFor="p-yl">
                  <select id="p-yl" className="select" value={form.year_level} onChange={on('year_level')}>{YEAR_LEVELS.map((y) => <option key={y} value={y}>Year {y}</option>)}</select>
                </Field>
              )}
              {isStaff && <Field label="Department" required error={errors.department} htmlFor="p-dp"><input id="p-dp" className="input" value={form.department} placeholder={form.department ? '' : '—'} onChange={on('department')} /></Field>}
            </div>
            <div className="form-actions"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Save size={16} />} Save changes</button></div>
          </form>

          <form className="card card-pad stack" onSubmit={changePw} noValidate>
            <h2>Change password</h2>
            <div className="form-grid">
              <Field className="full" label="Current password" required error={pwErrors.current_password} htmlFor="pw-c"><input id="pw-c" type="password" className="input" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></Field>
              <Field label="New password" required error={pwErrors.new_password} hint="8-72 characters with upper and lower case letters and a number." htmlFor="pw-n"><input id="pw-n" type="password" className="input" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
              <Field label="Confirm new password" required error={pwErrors.confirm_password} htmlFor="pw-2"><input id="pw-2" type="password" className="input" autoComplete="new-password" value={pw.confirm_password} onChange={(e) => setPw({ ...pw, confirm_password: e.target.value })} /></Field>
            </div>
            <div className="form-actions"><button className="btn btn-secondary" disabled={pwBusy}>{pwBusy ? <Spinner /> : <KeyRound size={16} />} Update password</button></div>
          </form>
        </div>

        <div className="card card-pad stack">
          <div className="row"><span className="avatar lg">{initials(user.full_name)}</span><div><h2>{user.full_name}</h2><div className="muted small">{user.role_name}</div></div></div>
          <DetailList items={[
            ['Status', <StatusBadge status={user.account_status} />],
            user.gender && ['Gender', user.gender],
            user.id_number && [isStudent ? 'Student no.' : 'Staff no.', user.id_number],
            user.college_name && ['College', user.college_name],
            user.program_name && ['Program', user.program_name],
            !isStudent && ['Department', user.department || '—'],
            ['Last sign-in', fmtDateTime(user.last_login_at)],
            ['Member since', fmtDateTime(user.created_at)],
          ]} />
          {user.role !== 'admin' && <Alert tone="info">Your college, program and ID number can only be changed by the Admin.</Alert>}
        </div>
      </div>
    </>
  );
}
