import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, RefreshCw, X, Image as ImageIcon } from 'lucide-react';
import { fetchBlob } from '../api/client.js';
import { fmtDateTime } from '../utils/format.js';
import { StatusBadge } from './ui.jsx';

export const MAX_PHOTOS_PER_ITEM = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const blobCache = new Map();
/** Loads a protected photo with the Authorization header and exposes it as an object URL. */
export function useSecureUrl(url) {
  const [src, setSrc] = useState(blobCache.get(url) || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return undefined;
    if (blobCache.has(url)) { setSrc(blobCache.get(url)); return undefined; }
    let live = true;
    fetchBlob(url).then((b) => { const o = URL.createObjectURL(b); blobCache.set(url, o); if (live) setSrc(o); }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [url]);
  return { src, failed };
}

export function SecureImage({ url, alt, className, onClick }) {
  const { src, failed } = useSecureUrl(url);
  if (failed) return <div className={`${className || ''} center muted xs`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Unavailable</div>;
  if (!src) return <div className={`skeleton ${className || ''}`} style={{ width: '100%', height: '100%' }} />;
  return <img src={src} alt={alt} className={className} onClick={onClick} loading="lazy" />;
}

export function Lightbox({ url, localSrc, alt, onClose }) {
  const { src } = useSecureUrl(localSrc ? null : url);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" style={{ zIndex: 150, background: 'rgba(10,10,14,.82)' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="lightbox">
        <button className="btn btn-icon" style={{ position: 'absolute', top: 8, right: 8, background: '#fff' }} onClick={onClose} aria-label="Close preview"><X size={18} /></button>
        {(localSrc || src) ? <img src={localSrc || src} alt={alt} /> : <div className="skeleton" style={{ width: 400, height: 300 }} />}
      </div>
    </div>
  );
}

/** Navigable protected-photo viewer for reviewing one equipment line's photo set. */
export function PhotoGallery({ photos, onClose }) {
  const [index, setIndex] = useState(0);
  const current = photos[index];
  const { src, failed } = useSecureUrl(current?.url);
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      if (event.key === 'ArrowLeft') setIndex((value) => (value - 1 + photos.length) % photos.length);
      if (event.key === 'ArrowRight') setIndex((value) => (value + 1) % photos.length);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose, photos.length]);
  return (
    <div className="overlay photo-gallery-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="lightbox photo-gallery" role="dialog" aria-modal="true" aria-label={`Photos of ${current?.equipment_name || 'equipment'}`}>
        <button type="button" className="btn btn-icon photo-gallery-close" onClick={onClose} aria-label="Close preview"><X size={18} /></button>
        <button type="button" className="btn btn-icon photo-gallery-prev" onClick={() => setIndex((value) => (value - 1 + photos.length) % photos.length)} aria-label="Previous photo"><ChevronLeft size={22} /></button>
        {failed ? <div className="muted center">Photo unavailable.</div>
          : src ? <img src={src} alt={`${current?.equipment_name || 'Equipment'} photo ${index + 1}`} />
            : <div className="skeleton" style={{ width: 400, height: 300 }} />}
        <button type="button" className="btn btn-icon photo-gallery-next" onClick={() => setIndex((value) => (value + 1) % photos.length)} aria-label="Next photo"><ChevronRight size={22} /></button>
        <div className="photo-gallery-count">{index + 1} / {photos.length}</div>
      </div>
    </div>
  );
}

/** Thumbnail grid for already-uploaded (protected) photos. */
export function PhotoGrid({ photos }) {
  const [open, setOpen] = useState(null);
  if (!photos.length) return <p className="muted small">No photos.</p>;
  return (
    <>
      <div className="photo-grid">
        {photos.map((p) => (
          <button key={p.photo_id} type="button" className="photo-tile" onClick={() => setOpen(p)} aria-label={`View photo of ${p.equipment_name}`}>
            <SecureImage url={p.url} alt={p.equipment_name} />
          </button>
        ))}
      </div>
      {open && <Lightbox url={open.url} alt={open.equipment_name} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Groups photos by equipment line. */
function groupByEquipment(photos) {
  const m = new Map();
  for (const p of photos || []) {
    if (!m.has(p.request_item_id)) m.set(p.request_item_id, { id: p.request_item_id, name: p.equipment_name, code: p.equipment_code, photos: [] });
    m.get(p.request_item_id).photos.push(p);
  }
  return m;
}

/**
 * Submission summary: status, who/when, remarks and photos grouped per equipment.
 */
export function SubmissionView({ submission, title }) {
  const groups = [...groupByEquipment(submission.photos).values()];
  return (
    <div className="stack-sm">
      <div className="row-between">
        <strong>{title}</strong>
        {submission.stage !== 'before' && <StatusBadge status={submission.status} />}
      </div>
      <div className="muted xs">Submitted {fmtDateTime(submission.submitted_at)} by {submission.submitted_by_name}
        {submission.condition_confirmed && ' · Borrower confirmed the photos show the actual condition'}</div>
      {submission.borrower_remarks && <div className="small">Borrower remarks: {submission.borrower_remarks}</div>}
      {submission.admin_remarks && <div className="small"><strong>Admin remarks:</strong> {submission.admin_remarks}</div>}
      {groups.map((g) => (
        <div key={g.id}><div className="small strong" style={{ marginBottom: 6 }}>{g.name}</div><PhotoGrid photos={g.photos} /></div>
      ))}
    </div>
  );
}

/** Before vs after photos per equipment. Side by side on desktop, stacked on mobile (CSS). */
export function PhotoComparison({ before, after }) {
  const b = groupByEquipment(before?.photos);
  const a = groupByEquipment(after?.photos);
  const ids = [...new Set([...b.keys(), ...a.keys()])];
  if (!ids.length) return <p className="muted small">No photos to compare yet.</p>;
  return (
    <div className="stack">
      {ids.map((id) => {
        const name = (b.get(id) || a.get(id)).name;
        return (
          <div key={id}>
            <div className="strong" style={{ marginBottom: 8 }}>{name}</div>
            <div className="compare">
              <div className="pane">
                <div className="pane-title"><strong className="small">Before borrowing</strong>{before && <span className="muted xs">{fmtDateTime(before.submitted_at)}</span>}</div>
                <PhotoGrid photos={b.get(id)?.photos || []} />
              </div>
              <div className="pane">
                <div className="pane-title"><strong className="small">After borrowing</strong>{after && <span className="muted xs">{fmtDateTime(after.submitted_at)}</span>}</div>
                <PhotoGrid photos={a.get(id)?.photos || []} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Dropzone({ line, files, onChange, error }) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [localError, setLocalError] = useState('');
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const [zoom, setZoom] = useState(null);

  const addFiles = (list) => {
    const incoming = [...list];
    let msg = '';
    const accepted = [];
    for (const f of incoming) {
      if (!OK_TYPES.includes(f.type)) { msg = `“${f.name}” is not a JPG, PNG or WEBP image.`; continue; }
      if (f.size > MAX_PHOTO_BYTES) { msg = `“${f.name}” is larger than 5 MB.`; continue; }
      accepted.push(f);
    }
    const merged = [...files, ...accepted];
    if (merged.length > MAX_PHOTOS_PER_ITEM) msg = `You can add at most ${MAX_PHOTOS_PER_ITEM} photos per item.`;
    setLocalError(msg);
    onChange(merged.slice(0, MAX_PHOTOS_PER_ITEM));
  };

  return (
    <div className={`dropzone ${drag ? 'drag' : ''} ${error || localError ? 'has-error' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}>
      <div className="row-between">
        <div><strong>{line.name}</strong>{line.hint && <div className="muted xs">{line.hint}</div>}</div>
        <div className="row">
          {files.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onChange([]); input.current?.click(); }}><RefreshCw size={14} /> Replace all</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={files.length >= MAX_PHOTOS_PER_ITEM} onClick={() => input.current?.click()}><ImagePlus size={14} /> Add photos</button>
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      {files.length === 0 ? (
        <div className="muted small center" style={{ padding: '10px 0' }}><ImageIcon size={18} style={{ verticalAlign: -4 }} /> Drop images here or use “Add photos” (JPG, PNG or WEBP, up to 5 MB each, max {MAX_PHOTOS_PER_ITEM}).</div>
      ) : (
        <div className="photo-grid">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="photo-tile" onClick={() => setZoom(previews[i])}>
              <img src={previews[i]} alt={`Preview ${i + 1} of ${line.name}`} />
              <button type="button" className="x" aria-label={`Remove photo ${i + 1}`} onClick={(e) => { e.stopPropagation(); onChange(files.filter((_, j) => j !== i)); }}><X size={13} /></button>
            </div>
          ))}
        </div>
      )}
      {(error || localError) && <span className="field-error" role="alert">{error || localError}</span>}
      {zoom && <Lightbox localSrc={zoom} alt="Preview" onClose={() => setZoom(null)} />}
    </div>
  );
}

/** One dropzone per equipment line. value: { [lineId]: File[] } */
export function PhotoUploader({ lines, value, onChange, errors = {} }) {
  return (
    <div className="stack-sm">
      {lines.map((l) => (
        <Dropzone key={l.id} line={l} files={value[l.id] || []} error={errors[l.id]} onChange={(files) => onChange({ ...value, [l.id]: files })} />
      ))}
    </div>
  );
}

/** Builds the multipart body expected by the API. */
export function buildPhotoForm(value, extra = {}) {
  const fd = new FormData();
  for (const [id, files] of Object.entries(value)) files.forEach((f) => fd.append(`photos_${id}`, f));
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null) fd.append(k, v);
  return fd;
}
