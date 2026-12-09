import { AlertTriangle, Check, X } from 'lucide-react';
import { Alert, Spinner } from './ui.jsx';
import { useRecord } from '../hooks/useList.js';
import { fmtDateTime } from '../utils/format.js';

const STATE_TEXT = {
  current: 'In progress',
  overdue: 'Overdue',
};

function StepIcon({ state, index }) {
  if (state === 'done') return <Check size={16} aria-hidden="true" />;
  if (state === 'rejected' || state === 'cancelled') return <X size={16} aria-hidden="true" />;
  if (state === 'overdue') return <AlertTriangle size={15} aria-hidden="true" />;
  return index + 1;
}

export default function RequestProgress({ requestId, view }) {
  const { data: progress, loading, error } = useRecord(`/requests/${requestId}/progress`, { enabled: !!requestId });

  if (loading) return <div className="request-progress-loading"><Spinner /> Loading request progress…</div>;
  if (error || !progress) return <p className="request-progress-error" role="alert">Couldn't load request progress</p>;

  let message = progress.message[view] || '';
  if (progress.status === 'overdue') {
    message = view === 'borrower'
      ? `Overdue since ${fmtDateTime(progress.dueDate)}. Return the item and upload return photos now.`
      : `Overdue by ${progress.daysOverdue || 1} day(s). Follow up with the borrower.`;
  } else if (view === 'admin' && progress.resolution) {
    const { type, by, at } = progress.resolution;
    message = `${type === 'cancelled' ? 'Cancelled' : 'Rejected'} by ${by}${at ? ` on ${fmtDateTime(at)}` : ''}.`;
  }

  return (
    <section className="request-progress" aria-label="Request progress">
      <h3>Request progress</h3>
      <ol className="request-progress-steps">
        {progress.stages.map((step, index) => (
          <li className={`request-progress-step is-${step.state}`} key={step.key}>
            <span className="request-progress-marker"><StepIcon state={step.state} index={index} /></span>
            <div className="request-progress-copy">
              <strong>{step.label}</strong>
              {STATE_TEXT[step.state] && <span className="request-progress-state">{STATE_TEXT[step.state]}</span>}
              {step.at && <time dateTime={new Date(step.at).toISOString()}>{fmtDateTime(step.at)}</time>}
              {step.note && <span className="request-progress-note">{step.note}</span>}
            </div>
          </li>
        ))}
      </ol>
      {message && <Alert tone={progress.status === 'overdue' || progress.status === 'rejected' ? 'error' : progress.status === 'returned' ? 'success' : 'info'}>
        {message}
      </Alert>}
      {view === 'admin' && <div className="request-progress-activity">
        <h4>Activity</h4>
        {progress.activity?.length ? (
          <ol>
            {progress.activity.map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <time dateTime={new Date(event.at).toISOString()}>{fmtDateTime(event.at)}</time>
                <span>{event.action}</span>
                <span className="muted">{event.who}</span>
              </li>
            ))}
          </ol>
        ) : <p className="muted small">No activity recorded.</p>}
      </div>}
    </section>
  );
}
