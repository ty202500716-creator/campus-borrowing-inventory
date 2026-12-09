import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function AuthLayout({ children, wide }) {
  return (
    <div className="auth-wrap">
      <div className="auth-side">
        <div>
          <div className="brand-logo" aria-hidden="true">
            <img src="/campus-equipment-logo.png" alt="" />
          </div>
          <h1>Campus Equipment Borrowing and Inventory System</h1>
          <p>Western Mindanao State University. Request equipment, track what is out, and keep the inventory accurate in one place.</p>
          <ul>
            <li><CheckCircle2 size={18} /> Browse the equipment catalog and request what you need</li>
            <li><CheckCircle2 size={18} /> Photo-documented release and return</li>
            <li><CheckCircle2 size={18} /> Live availability and due-date reminders</li>
          </ul>
        </div>
        <div className="small" style={{ opacity: 0.75 }}>© Western Mindanao State University</div>
      </div>
      <div className="auth-main">
        <div className={`auth-card ${wide ? 'wide' : ''}`}>
          <Link to="/" className="auth-home-link"><ArrowLeft size={16} /> Back to Home</Link>
          <div className="auth-mobile-brand">
            <div className="brand-logo" aria-hidden="true">
              <img src="/campus-equipment-logo.png" alt="" />
            </div>
            <span>Campus Equipment<br />Borrowing and Inventory System</span>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
