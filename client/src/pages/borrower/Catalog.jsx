import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { LockKeyhole, Minus, PackageSearch, Plus, ShoppingBasket, Trash2 } from 'lucide-react';
import { Alert, DetailList, EmptyState, ErrorState, Field, Loading, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { useFilters } from '../../hooks/useFilters.js';
import { useList } from '../../hooks/useList.js';
import { get, imageUrl, post } from '../../api/client.js';
import { useCart } from '../../context/CartContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useUi } from '../../context/UiContext.jsx';
import PendingAccountNotices from '../../components/PendingAccountNotices.jsx';
import { CONDITIONS } from '../../utils/constants.js';
import { addDays, fmtDate, todayStr } from '../../utils/format.js';

const KEYS = ['q', 'category_id', 'brand', 'condition', 'availability', 'sort'];
const SORTS = [{ value: 'name', label: 'Name A–Z' }, { value: 'name_desc', label: 'Name Z–A' }, { value: 'availability', label: 'Most available' }, { value: 'newest', label: 'Newest' }];

export default function Catalog() {
  const filters = useFilters(KEYS, { sort: 'name' });
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { values, page } = filters;
  const { user } = useAuth();
  const pending = user?.account_status === 'pending';
  const cart = useCart();
  const ui = useUi();
  const [categories, setCategories] = useState([]); const [brands, setBrands] = useState([]);
  const [selected, setSelected] = useState(null); const [requesting, setRequesting] = useState(false);
  const [detailQuantities, setDetailQuantities] = useState({});
  const [requestRestoreError, setRequestRestoreError] = useState('');
  const [requestAttempt, setRequestAttempt] = useState(0);
  const handledReturn = useRef('');
  useEffect(() => { get('/categories').then((r) => setCategories(r.data)).catch(() => {}); get('/equipment/brands').then((r) => setBrands(r.data)).catch(() => {}); }, []);
  const list = useList('/equipment', { ...values, sort: values.sort || 'name', page, limit: 12 });

  useEffect(() => {
    const equipmentId = searchParams.get('equipment');
    if (!equipmentId || searchParams.get('request') !== '1') {
      handledReturn.current = '';
      return undefined;
    }
    const key = `${equipmentId}:request`;
    if (handledReturn.current === key) return undefined;
    let active = true;
    const restoreRequest = async () => {
      try {
        const result = await get(`/equipment/${encodeURIComponent(equipmentId)}`);
        if (!active) return;
        if (pending) {
          setSelected(result.data);
          handledReturn.current = key;
          setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            next.delete('equipment');
            next.delete('request');
            return next;
          }, { replace: true, state: location.state });
          return;
        }
        const existing = cart.items.some((item) => String(item.equipment_id) === String(equipmentId));
        if (!existing) cart.add(result.data);
        if (!active) return;
        handledReturn.current = key;
        setRequestRestoreError('');
        setRequesting(true);
        setSearchParams((previous) => {
          const next = new URLSearchParams(previous);
          next.delete('equipment');
          next.delete('request');
          return next;
        }, { replace: true, state: location.state });
      } catch (error) {
        if (active) setRequestRestoreError(`Couldn't add the selected equipment to your request: ${error.message}`);
      }
    };
    restoreRequest();
    return () => { active = false; };
  }, [searchParams, setSearchParams, cart.items, cart.add, requestAttempt, pending, location.state]);

  const fields = [
    { key: 'category_id', label: 'Category', all: 'All categories', options: categories.map((c) => ({ value: c.category_id, label: c.category_name })) },
    { key: 'brand', label: 'Brand', all: 'All brands', options: brands.map((b) => ({ value: b, label: b })) },
    { key: 'condition', label: 'Condition', all: 'Any condition', options: CONDITIONS },
    { key: 'availability', label: 'Availability', all: 'Any', options: [{ value: 'available', label: 'Available now' }, { value: 'unavailable', label: 'Unavailable' }] },
  ];
  const add = (eq, qty) => {
    if (pending) return;
    cart.add(eq, qty); ui.success(`${eq.equipment_name} added to your request.`);
    setDetailQuantities((current) => { const next = { ...current }; delete next[eq.equipment_id]; return next; });
    setSelected(null);
  };

  return (
    <>
      <PendingAccountNotices user={user} />
      <PageHeader title="Equipment Catalog" subtitle={pending ? 'Browse equipment while your account is under review.' : 'Browse available equipment and add what you need to a request.'} />
      {requestRestoreError && <Alert tone="error">{requestRestoreError} <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
        handledReturn.current = '';
        setRequestAttempt((attempt) => attempt + 1);
      }}>Try again</button></Alert>}
      {!pending && cart.count > 0 && <div className="catalog-request-action">
        <button className="btn btn-primary cart-fab" onClick={() => setRequesting(true)}><ShoppingBasket size={18} /> Request ({cart.count})</button>
      </div>}
      <div className="card">
        <FilterBar filters={filters} fields={fields} sorts={SORTS} searchPlaceholder="Search equipment, brand, model or category…" total={list.total} loading={list.loading} />
        {list.error ? <ErrorState message={list.error} onRetry={list.reload} />
          : list.loading && !list.rows.length ? <Loading rows={5} />
            : !list.rows.length ? <EmptyState icon={PackageSearch}
              title={list.total === 0 && filters.active.length === 0 ? 'No equipment is currently listed' : 'No equipment found'}
              message={list.total === 0 && filters.active.length === 0
                ? 'Campus inventory will appear here once equipment has been added.'
                : 'Try different keywords or clear the filters.'} />
              : (
                <div className="eq-grid" style={{ opacity: list.loading ? 0.6 : 1 }}>
                  {list.rows.map((e) => (
                    <button key={e.equipment_id} type="button" className="eq-card" onClick={() => setSelected(e)}>
                      <div className="img">{e.image_path ? <img src={imageUrl(e.image_path)} alt={e.equipment_name} loading="lazy" /> : null}<StatusBadge status={e.availability} /></div>
                      <div className="body">
                        <div className="name">{e.equipment_name}</div>
                        <div className="meta">{e.category_name}{e.brand ? ` · ${e.brand}` : ''}</div>
                        {e.description && <div className="desc">{e.description}</div>}
                        <div className="foot"><span><strong>{e.available_quantity}</strong> <span className="muted">of {e.total_quantity} available</span></span><StatusBadge status={e.condition_status} /></div>
                      </div>
                    </button>))}
                </div>)}
        <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={12} onPage={filters.setPage} />
      </div>
      {selected && <EquipmentDetail equipment={selected} quantity={detailQuantities[selected.equipment_id] || 1}
        onQuantityChange={(quantity) => setDetailQuantities((current) => ({ ...current, [selected.equipment_id]: quantity }))}
        inCart={!pending && cart.items.find((i) => i.equipment_id === selected.equipment_id)} pending={pending}
        onAdd={add} onClose={() => setSelected(null)} />}
      {requesting && !pending && <RequestForm onClose={() => setRequesting(false)} />}
    </>
  );
}

function EquipmentDetail({ equipment: e, quantity, onQuantityChange, inCart, pending, onAdd, onClose }) {
  const can = e.is_active && e.total_quantity > 0;
  return (
    <Modal variant="centered" title={e.equipment_name} subtitle={e.equipment_code} onClose={onClose} onBack={onClose}
      footer={pending ? <button className="btn btn-secondary" disabled><LockKeyhole size={16} /> Request after approval</button> : can ? (<>
        <div className="row" style={{ marginRight: 'auto' }}>
          <button className="btn btn-secondary btn-icon" onClick={() => onQuantityChange(Math.max(1, quantity - 1))} aria-label="Decrease quantity"><Minus size={16} /></button>
          <input className="input" style={{ width: 70, textAlign: 'center' }} type="number" min="1" max={e.total_quantity} value={quantity} onChange={(ev) => onQuantityChange(Math.max(1, Math.min(e.total_quantity, Number(ev.target.value) || 1)))} aria-label="Quantity" />
          <button className="btn btn-secondary btn-icon" onClick={() => onQuantityChange(Math.min(e.total_quantity, quantity + 1))} aria-label="Increase quantity"><Plus size={16} /></button></div>
        <button className="btn btn-primary" onClick={() => onAdd(e, quantity)}><Plus size={16} /> {inCart ? 'Add more to request' : 'Add to request'}</button></>) : null}>
      <div className="stack">
        {e.image_path ? <img className="thumb-lg" src={imageUrl(e.image_path)} alt={e.equipment_name} /> : <div className="thumb-lg" />}
        <div className="row"><StatusBadge status={e.availability} /><StatusBadge status={e.condition_status} /></div>
        {e.description && <p>{e.description}</p>}
        <DetailList items={[['Category', e.category_name], ['Brand', e.brand], ['Model', e.model], ['Available now', `${e.available_quantity} of ${e.total_quantity}`]]} />
        {e.available_quantity === 0 && <Alert tone="warning">{pending ? 'Nothing is available right now.' : 'Nothing is available right now. You can still request it; the Admin will approve only when stock allows.'}</Alert>}
        {inCart && <Alert tone="info">{inCart.quantity} already in your request.</Alert>}
      </div>
    </Modal>
  );
}

function RequestForm({ onClose }) {
  const cart = useCart(); const ui = useUi(); const nav = useNavigate();
  const today = todayStr();
  const [f, setF] = useState({ purpose: '', intended_borrow_date: addDays(today, 1), requested_due_date: addDays(today, 2), borrower_remarks: '' });
  const [errors, setErrors] = useState({}); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [unreturnedItems, setUnreturnedItems] = useState([]);
  const [checkingBorrowings, setCheckingBorrowings] = useState(true);
  const [borrowingsError, setBorrowingsError] = useState('');
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const hasDraft = Boolean(f.purpose.trim() || f.borrower_remarks.trim()
    || f.intended_borrow_date !== addDays(today, 1) || f.requested_due_date !== addDays(today, 2));
  useEffect(() => {
    let active = true;
    const checkBorrowings = async () => {
      try {
        const first = await get('/transactions', { view: 'active', page: 1, limit: 100 });
        const pages = await Promise.all(Array.from({ length: Math.max(0, first.totalPages - 1) },
          (_, index) => get('/transactions', { view: 'active', page: index + 2, limit: 100 })));
        const transactions = [...first.data, ...pages.flatMap((page) => page.data)];
        const details = [];
        for (let index = 0; index < transactions.length; index += 10) {
          details.push(...await Promise.all(transactions.slice(index, index + 10)
            .map((transaction) => get(`/transactions/${transaction.transaction_id}`))));
        }
        const items = details.flatMap(({ data: transaction }) => (transaction.lines || [])
          .filter((item) => item.quantity_outstanding > 0)
          .map((item) => ({
            equipment_name: item.equipment_name,
            equipment_code: item.equipment_code,
            quantity: item.quantity_outstanding,
            due_date: transaction.due_date,
            is_overdue: transaction.is_overdue,
          })));
        if (active) {
          setUnreturnedItems(items);
          setBorrowingsError('');
        }
      } catch (err) {
        if (active) setBorrowingsError(err.message);
      } finally {
        if (active) setCheckingBorrowings(false);
      }
    };
    checkBorrowings();
    return () => { active = false; };
  }, []);
  const requestClose = async () => {
    if (busy) return;
    if (hasDraft) {
      const discard = await ui.confirm({ title: 'Leave this request?', confirmLabel: 'Leave', cancelLabel: 'Stay',
        danger: true, message: 'Your unsent borrowing request details will be lost if you leave.' });
      if (!discard) return;
    }
    onClose();
  };

  const submit = async (e) => {
    e.preventDefault(); setError(''); setErrors({});
    const local = {};
    if (f.purpose.trim().length < 5) local.purpose = 'Describe the purpose (at least 5 characters).';
    if (!f.intended_borrow_date) local.intended_borrow_date = 'Choose a borrowing date.';
    else if (f.intended_borrow_date < today) local.intended_borrow_date = 'The borrowing date cannot be in the past.';
    if (!f.requested_due_date) local.requested_due_date = 'Choose a return date.';
    else if (f.requested_due_date < f.intended_borrow_date) local.requested_due_date = 'The return date cannot be before the borrowing date.';
    if (Object.keys(local).length) { setErrors(local); return; }
    setBusy(true);
    try {
      const r = await post('/requests', { ...f, items: cart.items.map((i) => ({ equipment_id: i.equipment_id, quantity: i.quantity })) });
      ui.success(r.message); cart.clear(); onClose();
      nav(`/borrowings?tab=requests&request=${r.data?.request_id || ''}`);
    } catch (err) {
      if (Array.isArray(err.fields?.unreturned_items)) setUnreturnedItems(err.fields.unreturned_items);
      setError(err.message); setErrors(err.fields || {}); setBusy(false);
    }
  };

  return (
    <Modal title="Borrowing request" subtitle="Review the equipment and tell us when you need it." size="wide" onClose={requestClose}
      footer={<><button className="btn btn-secondary" onClick={requestClose}>Keep browsing</button><button className="btn btn-primary" form="req-form" disabled={busy || checkingBorrowings || unreturnedItems.length > 0 || !cart.count}>{busy && <Spinner />} Submit request</button></>}>
      {cart.count === 0 ? <EmptyState icon={ShoppingBasket} title="Your request is empty" message="Add equipment from the catalog first." /> : (
        <form id="req-form" className="stack" onSubmit={submit} noValidate>
          {checkingBorrowings && <Alert tone="info">Checking for equipment that has not been returned…</Alert>}
          {borrowingsError && <Alert tone="warning">Could not check current borrowings: {borrowingsError} The server will still verify before accepting a request.</Alert>}
          {error && (!Object.keys(errors).length || Array.isArray(errors.unreturned_items)) && <Alert tone="error">{error}</Alert>}
          {unreturnedItems.length > 0 && <>
            <Alert tone="warning">You can't borrow new equipment until you return the items you currently have.</Alert>
            <div className="stack-sm">
              {unreturnedItems.map((item, index) => (
                <div key={`${item.equipment_code}-${item.due_date}-${index}`} className="card card-pad row-between">
                  <div><strong>{item.equipment_name}</strong><div className="cell-sub">{item.equipment_code} · {item.quantity} unreturned · Due {fmtDate(item.due_date)}</div></div>
                  {item.is_overdue && <StatusBadge status="overdue" />}
                </div>))}
            </div>
          </>}
          {errors.items && <Alert tone="error">{errors.items}</Alert>}
          <div className="stack-sm">
            {cart.items.map((i) => (
              <div key={i.equipment_id} className="card card-pad row-between" style={{ padding: 12 }}>
                <div className="cell-flex">{i.image_path ? <img className="thumb" src={imageUrl(i.image_path)} alt="" /> : <div className="thumb" />}
                  <div><div className="cell-main">{i.equipment_name}</div><div className="cell-sub">{i.available_quantity} available of {i.total_quantity}</div></div></div>
                <div className="row">
                  <input className="input" style={{ width: 80 }} type="number" min="1" max={i.total_quantity} value={i.quantity} onChange={(e) => cart.setQty(i.equipment_id, e.target.value)} aria-label={`Quantity of ${i.equipment_name}`} />
                  <button type="button" className="btn btn-ghost btn-icon" onClick={() => cart.remove(i.equipment_id)} aria-label={`Remove ${i.equipment_name}`}><Trash2 size={16} /></button></div>
              </div>))}
          </div>
          {cart.items.some((i) => i.quantity > i.available_quantity) && <Alert tone="warning">Some quantities are higher than what is available today. The Admin can only approve what is in stock.</Alert>}
          <div className="form-grid">
            <Field className="full" label="Purpose of borrowing" required error={errors.purpose} htmlFor="rq-p"><textarea id="rq-p" className="textarea" maxLength={500} value={f.purpose} onChange={on('purpose')} placeholder="e.g. Thesis defense presentation in Room 204" /></Field>
            <Field label="Intended borrowing date" required error={errors.intended_borrow_date} htmlFor="rq-b"><input id="rq-b" type="date" className="input" min={today} value={f.intended_borrow_date} onChange={on('intended_borrow_date')} /></Field>
            <Field label="Expected return date" required error={errors.requested_due_date} htmlFor="rq-d"><input id="rq-d" type="date" className="input" min={f.intended_borrow_date || today} value={f.requested_due_date} onChange={on('requested_due_date')} /></Field>
            <Field className="full" label="Additional remarks" error={errors.borrower_remarks} htmlFor="rq-r"><textarea id="rq-r" className="textarea" maxLength={1000} value={f.borrower_remarks} onChange={on('borrower_remarks')} placeholder="Optional" /></Field>
          </div>
          <p className="small muted">Submitting a request does not reserve or reduce stock. The Admin reviews your request and records the release. You can upload before-borrowing photos after the equipment is released to you.</p>
        </form>)}
    </Modal>
  );
}
