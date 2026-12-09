import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { BackButton } from './ui.jsx';

let activeModalCount = 0;
let previousBodyOverflow = '';

/** Accessible modal. "drawer" slides in from the right; "centered" stays centered at every viewport. */
export default function Modal({ title, subtitle, onClose, onBack, children, footer, size = 'md', variant = 'centered' }) {
  const ref = useRef(null);
  const overlayRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose; // keep the latest handler without re-running the focus effect on every render
  useEffect(() => {
    const prev = document.activeElement;
    if (activeModalCount === 0) previousBodyOverflow = document.body.style.overflow;
    activeModalCount += 1;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const overlays = document.querySelectorAll('.overlay');
      if (overlays[overlays.length - 1] !== overlayRef.current) return;
      e.stopPropagation();
      closeRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      activeModalCount = Math.max(0, activeModalCount - 1);
      if (activeModalCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
        previousBodyOverflow = '';
      }
      prev?.focus?.();
    };
  }, []);

  const isDrawer = variant === 'drawer';
  const isCentered = variant === 'centered';
  const cls = isDrawer ? `drawer ${size === 'wide' ? 'wide' : ''}` : `modal ${size === 'wide' ? 'wide' : size === 'xl' ? 'xl' : ''}`;
  const overlayCls = `overlay${isDrawer ? ' drawer-wrap' : ''}${isCentered ? ' centered-wrap' : ''}`;
  return (
    <div ref={overlayRef} className={overlayCls} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={cls} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="modal-head">
          {onBack && <BackButton onClick={onBack} />}
          <div className="grow">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
