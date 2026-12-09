import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import Modal from '../components/Modal.jsx';

const UiContext = createContext(null);
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((message, type = 'success') => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => dismiss(id), type === 'error' ? 7000 : 4000);
  }, [dismiss]);

  /** Promise-based confirmation. opts: { title, message, confirmLabel, danger, reasonLabel, reasonRequired } -> false | true | reason string */
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve, reason: '' })), []);
  const close = (result) => { dialog?.resolve(result); setDialog(null); };

  const value = useMemo(() => ({
    toast, success: (m) => toast(m, 'success'), error: (m) => toast(m, 'error'), info: (m) => toast(m, 'info'), confirm,
  }), [toast, confirm]);

  const Icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  const needsReason = dialog?.reasonLabel;
  const blocked = needsReason && dialog.reasonRequired && !dialog.reason.trim();

  return (
    <UiContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.type] || Info;
          return (
            <div key={t.id} className={`toast ${t.type}`}>
              <I size={18} />
              <div className="grow">{t.message}</div>
              <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={14} /></button>
            </div>
          );
        })}
      </div>
      {dialog && (
        <Modal title={dialog.title || 'Please confirm'} onClose={() => close(false)} size="sm"
          footer={(
            <>
              <button className="btn btn-secondary" onClick={() => close(false)}>{dialog.cancelLabel || 'Cancel'}</button>
              <button className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`} disabled={blocked}
                onClick={() => close(needsReason ? dialog.reason.trim() || true : true)}>{dialog.confirmLabel || 'Confirm'}</button>
            </>
          )}>
          <div className="stack-sm">
            {dialog.message && <p>{dialog.message}</p>}
            {needsReason && (
              <div className="field">
                <label htmlFor="confirm-reason">{dialog.reasonLabel}{dialog.reasonRequired && <span className="req"> *</span>}</label>
                <textarea id="confirm-reason" className="textarea" maxLength={500} value={dialog.reason} autoFocus
                  onChange={(e) => setDialog((d) => ({ ...d, reason: e.target.value }))} />
                {dialog.reasonRequired && <span className="field-hint">A reason is required before you can confirm this action.</span>}
              </div>
            )}
          </div>
        </Modal>
      )}
    </UiContext.Provider>
  );
}
