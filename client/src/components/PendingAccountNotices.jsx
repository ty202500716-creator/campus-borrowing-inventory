import { useLocation, useNavigate, Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { Alert } from './ui.jsx';

export default function PendingAccountNotices({ user }) {
  const location = useLocation();
  const navigate = useNavigate();
  const pending = user?.account_status === 'pending';
  const showWelcome = location.state?.registrationWelcome === true;

  const dismissWelcome = () => navigate(`${location.pathname}${location.search}`, {
    replace: true,
    state: { ...(location.state || {}), registrationWelcome: false },
  });

  return (
    <>
      {pending && <div className="pending-account-banner">
        <Alert tone="warning" icon={AlertTriangle}>
          Waiting for approval. You can browse equipment now; requests open once you’re approved.{' '}
          <Link to="/profile">View my details</Link>
        </Alert>
      </div>}
      {showWelcome && <section className="card card-pad registration-welcome" aria-label="Registration submitted">
        <div className="registration-welcome-heading">
          <strong>Welcome, {user?.first_name}! Your registration was submitted.</strong>
          <button type="button" className="btn btn-ghost btn-icon" onClick={dismissWelcome} aria-label="Dismiss welcome message">
            <X size={17} />
          </button>
        </div>
        <p>An administrator will review your account. Here’s what happens next:</p>
        <div className="registration-steps" aria-label="Registration progress">
          <span className="registration-step done"><CheckCircle2 size={18} /> Submitted</span>
          <ArrowRight size={16} aria-hidden="true" />
          <span className="registration-step current"><span className="registration-step-marker">2</span> Admin review (in progress)</span>
          <ArrowRight size={16} aria-hidden="true" />
          <span className="registration-step"><span className="registration-step-marker">3</span> Start borrowing</span>
        </div>
      </section>}
    </>
  );
}
