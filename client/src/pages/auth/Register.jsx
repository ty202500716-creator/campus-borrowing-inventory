import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Building2, CheckCircle2, Eye, EyeOff, GraduationCap,
  IdCard, LockKeyhole, Mail, Phone, ShieldCheck, UserPlus, UserRound,
} from 'lucide-react';
import { Alert, BackButton, Field, Spinner } from '../../components/ui.jsx';
import { get, post } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { YEAR_LEVELS } from '../../utils/constants.js';
import { safeInternalPath } from '../../utils/safeRedirect.js';
import '../../styles/register.css';

const empty = {
  first_name: '', middle_initial: '', last_name: '', gender: '', email: '', phone_number: '',
  college_id: '', program_id: '', year_level: '', student_number: '', staff_number: '',
  position_designation: '', other_position_title: '', password: '', confirm_password: '',
};

const POSITIONS = ['Instructor', 'Assistant Professor', 'Associate Professor', 'Professor', 'Dean', 'OIC-Dean', 'Associate Dean', 'Other'];
const NON_ACADEMIC = 'non_academic';

function RegistrationField({ icon: Icon, label, htmlFor, ...props }) {
  return (
    <Field {...props} htmlFor={htmlFor} className={`register-field ${props.className || ''}`}
      label={<span className="register-label"><Icon size={15} aria-hidden="true" />{label}</span>} />
  );
}

function PasswordField({ id, label, value, onChange, error, visible, onToggle, hint }) {
  return (
    <RegistrationField icon={LockKeyhole} label={label} required error={error} hint={hint} htmlFor={id}>
      <span className="register-input-shell">
        <input id={id} type={visible ? 'text' : 'password'} className="input register-input register-password-input"
          value={value} onChange={onChange} autoComplete="new-password" required />
        <button type="button" className="register-password-toggle" onClick={onToggle}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
    </RegistrationField>
  );
}

function RegisterPage({ children, loginHref }) {
  return (
    <div className="register-page">
      <header className="register-topbar"><div className="register-topbar-inner">
        <Link to="/" className="register-brand">
          <div className="brand-logo register-brand-logo" aria-hidden="true">
            <img src="/campus-equipment-logo.png" alt="" />
          </div>
          <span><strong>Campus Equipment</strong><small>Borrowing and Inventory System</small></span>
        </Link>
        <nav className="register-nav" aria-label="Registration navigation">
          <Link to="/" className="register-home-link">Home</Link>
          <span>Already registered?</span><Link to={loginHref} className="register-login-link">Sign in</Link>
        </nav>
      </div></header>
      <main className="register-main">{children}</main>
      <footer className="register-footer">
        <span>© 2026 Campus Equipment Borrowing and Inventory System. All rights reserved.</span>
        <span>Campus Equipment Borrowing and Inventory System · Zamboanga City</span>
      </footer>
    </div>
  );
}

export default function Register({ kind }) {
  const nav = useNavigate();
  const location = useLocation();
  const { setSession } = useAuth();
  const redirect = safeInternalPath(new URLSearchParams(location.search).get('redirect'));
  const returnQuery = redirect?.startsWith('/catalog?') ? new URLSearchParams(redirect.split('?')[1]) : null;
  const catalogReturn = returnQuery?.get('request') === '1' && returnQuery.get('equipment') ? redirect : null;
  const registrationDestination = catalogReturn || '/dashboard';
  const loginHref = redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login';
  const registrationSearch = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';
  const isAccountSelection = !kind;
  const isStudent = kind === 'student';
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(empty);
  const [colleges, setColleges] = useState([]);
  const [collegesLoading, setCollegesLoading] = useState(true);
  const [collegesError, setCollegesError] = useState('');
  const [collegesRetry, setCollegesRetry] = useState(0);
  const [programs, setPrograms] = useState([]);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [programsError, setProgramsError] = useState('');
  const [programsRetry, setProgramsRetry] = useState(0);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    let active = true;
    setCollegesLoading(true);
    setCollegesError('');
    get('/colleges')
      .then((r) => { if (active) setColleges(r.data); })
      .catch((e) => {
        if (active) {
          setColleges([]);
          setCollegesError(e.message);
        }
      })
      .finally(() => { if (active) setCollegesLoading(false); });
    return () => { active = false; };
  }, [collegesRetry]);
  useEffect(() => {
    setForm(empty); setStep(1); setErrors({}); setError('');
  }, [kind]);
  useEffect(() => {
    let active = true;
    setPrograms([]);
    setProgramsError('');
    if (!isStudent || !form.college_id) {
      setProgramsLoading(false);
      return () => { active = false; };
    }
    setProgramsLoading(true);
    get(`/colleges/${form.college_id}/programs`)
      .then((r) => { if (active) setPrograms(r.data); })
      .catch((e) => {
        if (active) {
          setPrograms([]);
          setProgramsError(e.message);
        }
      })
      .finally(() => { if (active) setProgramsLoading(false); });
    return () => { active = false; };
  }, [form.college_id, isStudent, programsRetry]);

  const on = (key) => (e) => {
    const value = e.target.value;
    if (key === 'college_id') {
      setPrograms([]);
      setProgramsError('');
    }
    setForm((current) => ({
      ...current, [key]: value,
      ...(key === 'college_id' ? { program_id: '' } : {}),
    }));
  };
  const onPhone = (e) => setForm((current) => ({ ...current, phone_number: e.target.value.replace(/\D/g, '').slice(0, 10) }));

  const validateStep = () => {
    const next = {};
    if (step === 1) {
      if (!form.first_name.trim()) next.first_name = 'First name is required.';
      if (!form.last_name.trim()) next.last_name = 'Last name is required.';
      if (!form.gender) next.gender = 'Gender is required.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) next.email = 'Enter a valid email address.';
      else if (!form.email.trim().toLowerCase().endsWith('@school.edu.ph')) next.email = 'Use your school email address ending in @school.edu.ph.';
      if (!/^9\d{9}$/.test(form.phone_number)) next.phone_number = 'Enter exactly 10 digits starting with 9.';
    } else if (step === 2) {
      if (collegesLoading) next.college_id = 'Wait for college options to finish loading.';
      else if (collegesError) next.college_id = 'Reload college options before continuing.';
      else if (!form.college_id) next.college_id = 'College is required.';
      if (isStudent) {
        if (!form.student_number.trim()) next.student_number = 'Student number is required.';
        if (programsLoading) next.program_id = 'Wait for program options to finish loading.';
        else if (programsError) next.program_id = 'Reload program options before continuing.';
        else if (!form.program_id) next.program_id = 'Program is required.';
        if (!form.year_level) next.year_level = 'Year level is required.';
      } else {
        if (!form.staff_number.trim()) next.staff_number = 'Staff / Employee number is required.';
        if (!form.position_designation) next.position_designation = 'Position / Designation is required.';
        if (form.position_designation === 'Other' && !form.other_position_title.trim()) next.other_position_title = 'Enter your position / designation.';
      }
    } else if (step === 3) {
      if (form.password.length < 8 || form.password.length > 72) next.password = 'Password must be 8-72 characters.';
      else if (!/[a-z]/.test(form.password) || !/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password)) next.password = 'Use uppercase, lowercase and a number.';
      if (!form.confirm_password) next.confirm_password = 'Please confirm your password.';
      else if (form.password !== form.confirm_password) next.confirm_password = 'Passwords do not match.';
    }
    setErrors(next);
    if (Object.keys(next).length) { setError('Please correct the highlighted fields.'); return false; }
    setError('');
    return true;
  };

  const next = () => { if (validateStep()) setStep((s) => Math.min(3, s + 1)); };

  const submit = async (e) => {
    e.preventDefault();
    if (!validateStep()) return;
    setBusy(true); setError(''); setErrors({});
    const body = {
      first_name: form.first_name, middle_initial: form.middle_initial, last_name: form.last_name, gender: form.gender,
      email: form.email, phone_number: `+63${form.phone_number}`,
      college_id: !isStudent && form.college_id === NON_ACADEMIC ? null : form.college_id,
      password: form.password, confirm_password: form.confirm_password,
      ...(isStudent
        ? { student_number: form.student_number, program_id: form.program_id, year_level: form.year_level }
        : { staff_number: form.staff_number, position_designation: form.position_designation,
            ...(form.position_designation === 'Other' ? { other_position_title: form.other_position_title } : {}) }),
    };
    try {
      const r = await post(`/auth/register/${kind}`, body);
      setSession(r);
      nav(registrationDestination, { replace: true, state: { registrationWelcome: true } });
    } catch (err) {
      setError(err.message); setErrors(err.fields || {});
      if (err.fields) {
        if (err.fields.first_name || err.fields.middle_initial || err.fields.last_name || err.fields.gender || err.fields.email || err.fields.phone_number) setStep(1);
        else if (err.fields.college_id || err.fields.program_id || err.fields.student_number || err.fields.staff_number || err.fields.position_designation) setStep(2);
      }
    } finally { setBusy(false); }
  };

  if (isAccountSelection) {
    return (
      <RegisterPage loginHref={loginHref}>
        <div className="register-page-heading"><span className="register-eyebrow">Campus Equip · Campus Services</span>
          <h1>Create Your Account</h1><p>Select your account type to begin the registration process.</p></div>
        <section className="account-selection" aria-label="Account type selection">
          <button type="button" className="account-choice" onClick={() => nav(`/register/student${registrationSearch}`)}>
            <span className="account-choice-icon"><GraduationCap size={30} /></span>
            <span><strong>Student Registration</strong><small>For currently enrolled Students.</small></span><ArrowRight size={20} />
          </button>
          <button type="button" className="account-choice" onClick={() => nav(`/register/staff${registrationSearch}`)}>
            <span className="account-choice-icon"><Building2 size={30} /></span>
            <span><strong>Staff Registration</strong><small>For faculty and administrative personnel.</small></span><ArrowRight size={20} />
          </button>
        </section>
      </RegisterPage>
    );
  }

  const stepLabels = ['Personal Information', 'Institutional Information', 'Account Credentials'];

  return (
    <RegisterPage loginHref={loginHref}>
      <>
          <Link to={`/register${registrationSearch}`} className="register-change-type">
            <ArrowLeft size={16} aria-hidden="true" /> Change account type
          </Link>
          <div className="register-page-heading"><span className="register-eyebrow">Campus Equip · Campus Services</span>
            <h1>{isStudent ? 'Student Registration' : 'Staff Registration'}</h1>
            <p>Create your account for administrator review and approval.</p></div>
          <div className="wizard-progress" aria-label={`Step ${step} of 3`}>
            {stepLabels.map((label, index) => (
              <div className={`wizard-step ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'complete' : ''}`} key={label}>
                <span>{step > index + 1 ? <CheckCircle2 size={16} /> : index + 1}</span><small>{label}</small>
              </div>
            ))}
          </div>
          <form className="register-card" onSubmit={submit} noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            {collegesError && <Alert tone="error">
              Couldn't load college options: {collegesError}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCollegesRetry((count) => count + 1)}>Try again</button>
            </Alert>}
            {isStudent && programsError && <Alert tone="error">
              Couldn't load program options: {programsError}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setProgramsRetry((count) => count + 1)}>Try again</button>
            </Alert>}
            <div className="register-card-top"><span className="register-role-badge">{isStudent ? 'Student access' : 'Staff access'}</span>
              <p>Step {step} of 3 – {stepLabels[step - 1]}</p></div>

            {step === 1 && (
              <section className="register-section">
                <header className="register-section-heading"><span className="register-section-icon"><UserRound size={19} /></span>
                  <span><h2>Personal Information</h2><p>Provide your name and contact details.</p></span></header>
                <div className="register-fields">
                  <div className="register-name-fields">
                    <RegistrationField icon={UserRound} label="First name" required error={errors.first_name} htmlFor="r-first">
                      <input id="r-first" className="input register-input" value={form.first_name} onChange={on('first_name')} maxLength={80} required /></RegistrationField>
                    <RegistrationField icon={UserRound} label="Middle initial (optional)" error={errors.middle_initial} htmlFor="r-mi">
                      <input id="r-mi" className="input register-input" value={form.middle_initial} onChange={on('middle_initial')} maxLength={5} /></RegistrationField>
                    <RegistrationField icon={UserRound} label="Last name" required error={errors.last_name} htmlFor="r-last">
                      <input id="r-last" className="input register-input" value={form.last_name} onChange={on('last_name')} maxLength={80} required /></RegistrationField>
                  </div>
                  <RegistrationField icon={UserRound} label="Gender" required error={errors.gender} htmlFor="r-gender">
                    <select id="r-gender" className="select register-input" value={form.gender} onChange={on('gender')} required>
                      <option value="">Select gender</option><option value="Male">Male</option><option value="Female">Female</option>
                    </select>
                  </RegistrationField>
                  <RegistrationField icon={Mail} label="Email address" required error={errors.email} hint="Use your school email address (@school.edu.ph)." htmlFor="r-email">
                    <input id="r-email" type="email" className="input register-input" placeholder="name@school.edu.ph" value={form.email} onChange={on('email')} autoComplete="email" required /></RegistrationField>
                  <RegistrationField icon={Phone} label="Contact number" required error={errors.phone_number} hint="Exactly 10 digits after +63." htmlFor="r-phone">
                    <span className="register-phone-prefix"><span>+63</span><span className="register-phone-divider" /><input id="r-phone" type="tel" inputMode="numeric" className="register-phone-input"
                      value={form.phone_number} onChange={onPhone} placeholder="9XX XXX XXXX" maxLength={10} required /></span></RegistrationField>
                </div>
              </section>
            )}

            {step === 2 && (
              <section className="register-section">
                <header className="register-section-heading"><span className="register-section-icon">{isStudent ? <GraduationCap size={19} /> : <Building2 size={19} />}</span>
                  <span><h2>{isStudent ? 'Student Information' : 'Staff Information'}</h2><p>{isStudent ? 'Select your college and academic program.' : 'Provide your university ID and position / designation.'}</p></span></header>
                <div className="register-fields">
                  <RegistrationField icon={IdCard} label={isStudent ? 'Student number' : 'Employee number'} required error={isStudent ? errors.student_number : errors.staff_number} htmlFor="r-idno">
                    <input id="r-idno" className="input register-input" value={isStudent ? form.student_number : form.staff_number}
                      onChange={on(isStudent ? 'student_number' : 'staff_number')} maxLength={40} required /></RegistrationField>
                  <RegistrationField icon={Building2} label="College" required error={errors.college_id} htmlFor="r-college">
                    <select id="r-college" className="select register-input" value={form.college_id} onChange={on('college_id')} disabled={collegesLoading || Boolean(collegesError)} required>
                      <option value="">{collegesLoading ? 'Loading colleges…' : collegesError ? 'College options unavailable' : 'Select college'}</option>{colleges.map((c) => <option key={c.college_id} value={c.college_id}>{c.college_name}</option>)}
                      {!isStudent && <option value={NON_ACADEMIC}>Non-academic office</option>}</select></RegistrationField>
                  {isStudent ? (
                    <>
                      <RegistrationField icon={GraduationCap} label="Program" required error={errors.program_id} hint={!form.college_id ? 'Select a college first.' : programsLoading ? 'Loading programs…' : undefined} htmlFor="r-program">
                        <select id="r-program" className="select register-input" value={form.program_id} onChange={on('program_id')} disabled={!form.college_id || programsLoading || Boolean(programsError)} required>
                          <option value="">{!form.college_id ? 'Select a college first' : programsLoading ? 'Loading programs…' : programsError ? 'Program options unavailable' : 'Select program'}</option>{programs.map((p) => <option key={p.program_id} value={p.program_id}>{p.program_name}</option>)}</select></RegistrationField>
                      <RegistrationField icon={GraduationCap} label="Year level" required error={errors.year_level} htmlFor="r-year">
                        <select id="r-year" className="select register-input" value={form.year_level} onChange={on('year_level')} required>
                          <option value="">Select year level</option>{YEAR_LEVELS.map((y) => <option key={y} value={y}>Year {y}</option>)}</select></RegistrationField>
                    </>
                  ) : (
                    <>
                      <RegistrationField icon={GraduationCap} label="Position / Designation" required error={errors.position_designation} htmlFor="r-position">
                        <select id="r-position" className="select register-input" value={form.position_designation} onChange={on('position_designation')} required>
                          <option value="">Select position / designation</option>{POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}</select></RegistrationField>
                      {form.position_designation === 'Other' && <RegistrationField icon={GraduationCap} label="Specify position / designation" required error={errors.other_position_title} htmlFor="r-position-other">
                        <input id="r-position-other" className="input register-input" value={form.other_position_title} onChange={on('other_position_title')} maxLength={120} required /></RegistrationField>}
                    </>
                  )}
                </div>
              </section>
            )}

            {step === 3 && (
              <section className="register-section">
                <header className="register-section-heading"><span className="register-section-icon"><ShieldCheck size={19} /></span>
                  <span><h2>Account Credentials</h2><p>Create a secure password for your account.</p></span></header>
                <div className="register-fields">
                  <PasswordField id="r-pw" label="Password" value={form.password} onChange={on('password')} error={errors.password}
                    visible={showPassword} onToggle={() => setShowPassword((v) => !v)} hint="8-72 characters with an uppercase letter, lowercase letter and number." />
                  <PasswordField id="r-pw2" label="Confirm password" value={form.confirm_password} onChange={on('confirm_password')} error={errors.confirm_password}
                    visible={showConfirmPassword} onToggle={() => setShowConfirmPassword((v) => !v)} />
                </div>
              </section>
            )}

            <div className="wizard-actions">
              {step > 1 ? <BackButton className="register-back-arrow" onClick={() => setStep((s) => s - 1)} /> : <span />}
              {step < 3 ? <button type="button" className="register-submit" onClick={next}>Next <ArrowRight size={16} /></button> :
                <button className="register-submit" type="submit" disabled={busy}>{busy ? <Spinner /> : <UserPlus size={18} />}<span>Submit Registration</span></button>}
            </div>
            <p className="register-signin-note">Already have an account? <Link to={loginHref}>Sign in</Link></p>
          </form>
      </>
    </RegisterPage>
  );
}
