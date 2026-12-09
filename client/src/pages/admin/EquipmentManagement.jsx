import { useEffect, useRef, useState } from 'react';
import { History, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, Badge, DetailList, Field, PageHeader, Pagination, Spinner, StatusBadge, Tabs, EmptyState } from '../../components/ui.jsx';
import DataTable from '../../components/DataTable.jsx';
import FilterBar from '../../components/FilterBar.jsx';
import Modal from '../../components/Modal.jsx';
import { useDetailNavigation, useFilters } from '../../hooks/useFilters.js';
import { useList, useRecord } from '../../hooks/useList.js';
import { del, get, imageUrl, post, postForm, put, putForm } from '../../api/client.js';
import { useUi } from '../../context/UiContext.jsx';
import { BORROWING_STATUS_LABELS, CONDITIONS } from '../../utils/constants.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';

const KEYS = ['tab', 'q', 'category_id', 'brand', 'condition', 'tracking', 'status', 'stock', 'availability', 'sort', 'equipment'];
const DEFAULTS = { tab: 'catalog', sort: 'name' };
const IGNORE = ['tab', 'equipment'];
const SORTS = [{ value: 'name', label: 'Name A–Z' }, { value: 'name_desc', label: 'Name Z–A' }, { value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }, { value: 'availability', label: 'Most available' }];
const condOptions = CONDITIONS.map((c) => ({ value: c.value, label: c.label }));
const ADD_CATEGORY_OPTION = '__add_category__';

const Thumb = ({ p, name }) => (p ? <img className="thumb" src={imageUrl(p)} alt={name} loading="lazy" /> : <div className="thumb" aria-hidden="true" />);

export default function EquipmentManagement() {
  const filters = useFilters(KEYS, DEFAULTS, IGNORE);
  const detailNavigation = useDetailNavigation(filters);
  const { values, page } = filters;
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [form, setForm] = useState(null); // { equipment? }
  useEffect(() => {
    if (form?.returnToDetails && !values.equipment) setForm(null);
  }, [form?.returnToDetails, values.equipment]);
  const loadCategories = () => get('/categories', { include_inactive: 1 }).then((r) => setCategories(r.data)).catch(() => {});
  useEffect(() => {
    const loadReferenceData = () => {
      loadCategories();
      get('/equipment/brands').then((r) => setBrands(r.data)).catch(() => {});
    };
    loadReferenceData();
    window.addEventListener('data:refresh', loadReferenceData);
    return () => window.removeEventListener('data:refresh', loadReferenceData);
  }, []);

  const tab = values.tab;
  const tabs = [{ value: 'catalog', label: 'Equipment Catalog' }, { value: 'categories', label: 'Categories' }, { value: 'inventory', label: 'Inventory Monitoring' }];

  return (
    <>
      <PageHeader title="Equipment Management" subtitle="Manage the equipment catalog, categories and stock levels."
        actions={tab === 'catalog' && <button className="btn btn-primary" onClick={() => setForm({})}><Plus size={16} /> Add equipment</button>} />
      <Tabs tabs={tabs} value={tab} onChange={(t) => { filters.clearAll(); filters.set({ tab: t, equipment: '' }); }} />
      {tab === 'categories' ? <Categories categories={categories} reload={loadCategories} />
        : <EquipmentList key={tab} mode={tab} filters={filters} page={page} categories={categories} brands={brands} onEdit={(e) => setForm({ equipment: e })} />}
      {form && (!form.returnToDetails || values.equipment) && <EquipmentForm equipment={form.equipment} focusFirstField={form.returnToDetails} categories={categories.filter((c) => c.is_active || c.category_id === form.equipment?.category_id)}
        onCategoryCreated={(category) => setCategories((current) => [...current.filter((c) => c.category_id !== category.category_id), category]
          .sort((a, b) => a.category_name.localeCompare(b.category_name)))}
        onClose={() => setForm(null)}
        onSaved={() => { setForm(null); filters.set({ _r: Date.now() }, { resetPage: false }); loadCategories(); }} />}
      {values.equipment && !form?.returnToDetails && <EquipmentDrawer id={values.equipment} onClose={() => detailNavigation.close('equipment')} onEdit={(e) => setForm({ equipment: e, returnToDetails: true })} />}
    </>
  );
}

function EquipmentList({ mode, filters, page, categories, brands, onEdit }) {
  const ui = useUi();
  const { values } = filters;
  const inv = mode === 'inventory';
  const [deletingId, setDeletingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [allMatchingSelected, setAllMatchingSelected] = useState(false);
  const [excludedIds, setExcludedIds] = useState(() => new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const params = { q: values.q, category_id: values.category_id, brand: values.brand, condition: values.condition, tracking: values.tracking, status: values.status,
    stock: inv ? values.stock : '', availability: values.availability, sort: values.sort, page, limit: 10, _r: filters.sp.get('_r') };
  const list = useList('/equipment', params);
  const selectionFilterKey = JSON.stringify({ q: params.q, category_id: params.category_id, brand: params.brand, condition: params.condition,
    tracking: params.tracking, status: params.status, stock: params.stock, availability: params.availability, mode });
  useEffect(() => {
    setSelectedIds(new Set());
    setAllMatchingSelected(false);
    setExcludedIds(new Set());
  }, [selectionFilterKey]);

  const isSelected = (item) => allMatchingSelected
    ? !excludedIds.has(Number(item.equipment_id))
    : selectedIds.has(Number(item.equipment_id));
  const selectedCount = allMatchingSelected ? Math.max(0, list.total - excludedIds.size) : selectedIds.size;
  const pageSelected = list.rows.length > 0 && list.rows.every(isSelected);
  const toggleItem = (item) => {
    const id = Number(item.equipment_id);
    if (allMatchingSelected) {
      setExcludedIds((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
    } else {
      setSelectedIds((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
    }
  };
  const togglePage = () => {
    const pageIds = list.rows.map((item) => Number(item.equipment_id));
    if (allMatchingSelected) {
      setExcludedIds((current) => {
        const next = new Set(current);
        for (const id of pageIds) {
          if (pageSelected) next.add(id); else next.delete(id);
        }
        return next;
      });
      return;
    }
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of pageIds) {
        if (pageSelected) next.delete(id); else next.add(id);
      }
      return next;
    });
  };

  const deleteSelected = async () => {
    if (!selectedCount || bulkDeleting) return;
    const ok = await ui.confirm({
      title: 'Delete selected equipment?',
      message: allMatchingSelected
        ? `Delete all ${selectedCount} equipment items matching the current filters? If any selected item has borrowing history, nothing will be deleted and the item names will be shown.`
        : `Delete ${selectedCount} selected equipment item(s)? If any selected item has borrowing history, nothing will be deleted and the item names will be shown.`,
      confirmLabel: 'Delete selected',
      cancelLabel: 'Cancel',
      danger: true,
    });
    if (!ok) return;
    setBulkDeleting(true);
    try {
      const payload = allMatchingSelected
        ? { all_matching: true, exclude_equipment_ids: [...excludedIds], filters: { q: values.q, category_id: values.category_id, brand: values.brand, condition: values.condition,
          tracking: values.tracking, status: values.status, stock: inv ? values.stock : '', availability: values.availability } }
        : { equipment_ids: [...selectedIds] };
      const r = await post('/equipment/bulk-delete', payload);
      ui.success(r.message);
      setSelectedIds(new Set());
      setAllMatchingSelected(false);
      setExcludedIds(new Set());
      list.reload();
    } catch (err) {
      ui.error(err.message);
    } finally {
      setBulkDeleting(false);
    }
  };

  const fields = [
    { key: 'category_id', label: 'Category', all: 'All categories', options: categories.filter((c) => c.is_active).map((c) => ({ value: c.category_id, label: c.category_name })) },
    { key: 'brand', label: 'Brand', all: 'All brands', options: brands.map((b) => ({ value: b, label: b })) },
    { key: 'condition', label: 'Condition', all: 'Any condition', options: condOptions },
    { key: 'tracking', label: 'Tracking', all: 'Any tracking', options: [{ value: 'quantity', label: 'By quantity' }, { value: 'individual', label: 'Individual units' }] },
    ...(inv ? [{ key: 'stock', label: 'Stock level', all: 'All levels', options: [{ value: 'out', label: 'Out of stock' }, { value: 'low', label: 'Low stock' }, { value: 'in_stock', label: 'In stock' }] }]
      : [{ key: 'status', label: 'Status', all: 'Active and inactive', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] }]),
    { key: 'availability', label: 'Availability', all: 'Any', options: [{ value: 'available', label: 'Available' }, { value: 'unavailable', label: 'Unavailable' }] },
  ];

  const toggle = async (e, eq) => {
    e.stopPropagation();
    const ok = await ui.confirm({ title: eq.is_active ? 'Deactivate equipment' : 'Activate equipment', danger: eq.is_active, confirmLabel: eq.is_active ? 'Deactivate' : 'Activate',
      message: eq.is_active ? `“${eq.equipment_name}” will be hidden from the borrower catalog. Existing borrowings are not affected.` : `“${eq.equipment_name}” will appear in the catalog again.` });
    if (!ok) return;
    try { const r = await post(`/equipment/${eq.equipment_id}/${eq.is_active ? 'deactivate' : 'activate'}`); ui.success(r.message); list.reload(); } catch (err) { ui.error(err.message); }
  };

  const remove = async (e, eq) => {
    e.stopPropagation();
    const ok = await ui.confirm({ title: `Delete ${eq.equipment_name}?`, message: "This permanently removes the equipment and can't be undone.",
      confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true });
    if (!ok) return;
    setDeletingId(eq.equipment_id);
    try {
      const r = await del(`/equipment/${eq.equipment_id}`);
      ui.success(r.message || 'Equipment deleted.');
      list.reload();
    } catch (err) {
      ui.error(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const stockCol = { key: 'stock', label: 'Available / Total', nowrap: true, render: (e) => (
    <div><strong>{e.available_quantity}</strong> / {e.total_quantity}
      <div className="cell-sub">{e.borrowed_quantity} borrowed{e.unavailable_quantity ? ` · ${e.unavailable_quantity} unavailable` : ''}</div></div>) };
  const cols = [
    { key: 'select', label: 'Select', render: (e) => (
      <input type="checkbox" checked={isSelected(e)} disabled={bulkDeleting || deletingId === e.equipment_id}
        aria-label={`Select ${e.equipment_name}`} onClick={(event) => event.stopPropagation()}
        onChange={() => toggleItem(e)} />) },
    { key: 'name', label: 'Equipment', render: (e) => (<div className="cell-flex"><Thumb p={e.image_path} name={e.equipment_name} />
      <div><div className="cell-main">{e.equipment_name}</div><div className="cell-sub">{e.equipment_code}{e.brand ? ` · ${e.brand}` : ''}{e.model ? ` ${e.model}` : ''}</div>
        {e.is_archived && <Badge>Archived test/demo</Badge>}</div></div>) },
    { key: 'category', label: 'Category', render: (e) => e.category_name },
    { key: 'tracking', label: 'Tracking', render: (e) => (e.tracking_method === 'individual' ? 'Individual units' : 'By quantity') },
    { key: 'condition', label: 'Condition', render: (e) => <StatusBadge status={e.condition_status} /> },
    stockCol,
    { key: 'status', label: 'Status', render: (e) => <StatusBadge status={e.availability} /> },
    ...(!inv ? [{ key: 'actions', label: 'Actions', hideLabel: true, render: (e) => e.is_archived ? null : (
      <div className="row nowrap" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-secondary btn-sm" onClick={(ev) => { ev.stopPropagation(); onEdit(e); }}><Pencil size={14} /> Edit</button>
        <button className="btn btn-ghost btn-sm" onClick={(ev) => toggle(ev, e)} aria-label={e.is_active ? 'Deactivate' : 'Activate'}><Power size={14} /> {e.is_active ? 'Deactivate' : 'Activate'}</button>
        <button className="btn btn-danger-outline btn-sm" onClick={(ev) => remove(ev, e)} disabled={deletingId === e.equipment_id}><Trash2 size={14} /> Delete</button>
      </div>) }] : []),
  ];

  return (
    <div className="card">
      <FilterBar filters={filters} fields={fields} sorts={SORTS} searchPlaceholder="Search name, code, brand, model, category, asset tag…" total={list.total} loading={list.loading} />
      <div className="row-between" style={{ padding: '8px 18px', minHeight: 48, flexWrap: 'wrap' }}>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={pageSelected} disabled={!list.rows.length || bulkDeleting} onChange={togglePage} />
          Select this page
        </label>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {!allMatchingSelected && list.total > 0 && <button type="button" className="btn btn-ghost btn-sm" disabled={bulkDeleting}
            onClick={() => { setAllMatchingSelected(true); setSelectedIds(new Set()); setExcludedIds(new Set()); }}>
            Select all {list.total} matching
          </button>}
          {allMatchingSelected && <span className="small">{selectedCount} matching item(s) selected</span>}
          {selectedCount > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={bulkDeleting}
            onClick={() => { setSelectedIds(new Set()); setAllMatchingSelected(false); setExcludedIds(new Set()); }}>Clear selection</button>}
          <button type="button" className="btn btn-danger-outline btn-sm" disabled={!selectedCount || bulkDeleting}
            onClick={deleteSelected}>{bulkDeleting ? <Spinner /> : <Trash2 size={14} />} Delete selected ({selectedCount})</button>
        </div>
      </div>
      <DataTable columns={cols} rows={list.rows} loading={list.loading} error={list.error} onRetry={list.reload} rowKey={(e) => e.equipment_id} filtered={filters.active.length > 0}
        onRowClick={(e) => filters.set({ equipment: e.equipment_id }, { resetPage: false, replace: false, state: { detailBack: true } })}
        empty={<EmptyState title="No equipment yet" message="Add equipment to start building the catalog." />} />
      <Pagination page={page} totalPages={list.totalPages} total={list.total} limit={10} onPage={filters.setPage} />
    </div>
  );
}

function EquipmentForm({ equipment, focusFirstField, categories, onCategoryCreated, onClose, onSaved }) {
  const ui = useUi();
  const firstFieldRef = useRef(null);
  const editing = !!equipment;
  const [f, setF] = useState({ equipment_name: equipment?.equipment_name || '', equipment_code: equipment?.equipment_code || '', category_id: equipment?.category_id || '',
    brand: equipment?.brand || '', model: equipment?.model || '', description: equipment?.description || '', condition_status: equipment?.condition_status || 'good',
    pickup_location_override: equipment?.pickup_location_override || '', return_location_override: equipment?.return_location_override || '',
    tracking_method: equipment?.tracking_method || 'quantity', total_quantity: equipment ? equipment.total_quantity : 1 });
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryLocation, setNewCategoryLocation] = useState({ pickup_location: '', return_location: '', office_hours: '', location_notes: '' });
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [showLocationOverride, setShowLocationOverride] = useState(Boolean(equipment?.pickup_location_override || equipment?.return_location_override));
  useEffect(() => {
    if (!focusFirstField) return undefined;
    const frame = window.requestAnimationFrame(() => firstFieldRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [focusFirstField]);
  const preview = file ? URL.createObjectURL(file) : imageUrl(equipment?.image_path);
  useEffect(() => () => { if (file) URL.revokeObjectURL(preview); }, [file]); // eslint-disable-line
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const selectCategory = (e) => {
    if (e.target.value === ADD_CATEGORY_OPTION) {
      setAddingCategory(true);
      setNewCategoryName('');
      setCategoryError('');
      return;
    }
    setF({ ...f, category_id: e.target.value });
  };
  const cancelNewCategory = () => {
    setAddingCategory(false);
    setNewCategoryName('');
    setCategoryError('');
  };
  const saveNewCategory = async () => {
    if (categorySaving) return;
    setCategorySaving(true);
    setCategoryError('');
    try {
      const r = await post('/categories', { category_name: newCategoryName, ...newCategoryLocation });
      onCategoryCreated(r.data);
      setF((current) => ({ ...current, category_id: r.data.category_id }));
      setAddingCategory(false);
      setNewCategoryName('');
      ui.success(r.message);
    } catch (err) {
      setCategoryError(err.fields?.category_name || err.message);
    } finally {
      setCategorySaving(false);
    }
  };
  const onCategoryKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveNewCategory(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelNewCategory(); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (addingCategory) { ui.error('Save or cancel the new category before adding equipment.'); return; }
    setBusy(true); setErrors({});
    const fd = new FormData();
    const keys = ['equipment_name', 'category_id', 'brand', 'model', 'description', 'condition_status',
      'pickup_location_override', 'return_location_override',
      ...(editing ? [] : ['equipment_code', 'tracking_method', ...(f.tracking_method === 'quantity' ? ['total_quantity'] : [])])];
    keys.forEach((k) => fd.append(k, f[k]));
    if (file) fd.append('image', file);
    try {
      const r = editing ? await putForm(`/equipment/${equipment.equipment_id}`, fd) : await postForm('/equipment', fd);
      ui.success(r.message); onSaved();
    } catch (err) { setErrors(err.fields || {}); ui.error(err.message); setBusy(false); }
  };

  return (
    <Modal title={editing ? 'Edit equipment' : 'Add equipment'} size="wide" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="eq-form" disabled={busy}>{busy && <Spinner />} {editing ? 'Save changes' : 'Add equipment'}</button></>}>
      <form id="eq-form" onSubmit={submit} noValidate className="form-grid">
        <Field label="Equipment name" required error={errors.equipment_name} htmlFor="eq-name"><input ref={firstFieldRef} id="eq-name" className="input" value={f.equipment_name} onChange={on('equipment_name')} /></Field>
        <Field label="Equipment code" required error={errors.equipment_code} hint={editing ? 'The code cannot be changed.' : 'Letters, numbers, dot, dash or underscore.'} htmlFor="eq-code">
          <input id="eq-code" className="input" value={f.equipment_code} onChange={on('equipment_code')} disabled={editing} /></Field>
        <Field label="Category" required error={errors.category_id} htmlFor="eq-cat">
          <select id="eq-cat" className="select" value={f.category_id} onChange={selectCategory}><option value="">Select category</option>
            {categories.map((c) => <option key={c.category_id} value={c.category_id}>{c.category_name}</option>)}
            <option value={ADD_CATEGORY_OPTION}>+ Add new category</option></select>
          {addingCategory && <div className="stack-sm" style={{ marginTop: 8 }}>
            <input id="eq-new-category" className="input" value={newCategoryName} onChange={(e) => { setNewCategoryName(e.target.value); setCategoryError(''); }}
              onKeyDown={onCategoryKeyDown} placeholder="New category name" aria-label="New category name" />
            <input className="input" value={newCategoryLocation.pickup_location} onChange={(e) => setNewCategoryLocation((c) => ({ ...c, pickup_location: e.target.value, return_location: c.return_location }))} placeholder="Pickup location" aria-label="Pickup location" />
            <input className="input" value={newCategoryLocation.return_location} onChange={(e) => setNewCategoryLocation((c) => ({ ...c, return_location: e.target.value }))} placeholder="Return location" aria-label="Return location" />
            <input className="input" value={newCategoryLocation.office_hours} onChange={(e) => setNewCategoryLocation((c) => ({ ...c, office_hours: e.target.value }))} placeholder="Office hours" aria-label="Office hours" />
            {categoryError && <span className="field-error" role="alert">{categoryError}</span>}
            <div className="row">
              <button type="button" className="btn btn-primary btn-sm" onClick={saveNewCategory} disabled={categorySaving}>{categorySaving && <Spinner />} Save</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={cancelNewCategory} disabled={categorySaving}>Cancel</button>
            </div>
          </div>}
        </Field>
        {f.category_id && (() => {
          const selectedCategory = categories.find((c) => String(c.category_id) === String(f.category_id));
          return <Field className="full" label="Pickup and return (from category)">
            <div className="stack-sm">
              <div className="muted small">
                {selectedCategory ? `Pickup: ${selectedCategory.pickup_location || 'Location to be announced'} · Return: ${selectedCategory.return_location || 'Location to be announced'}`
                  : 'Select a category to view its location.'}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowLocationOverride((shown) => !shown)}>
                {showLocationOverride ? 'Hide item location override' : 'Use a different location for this item'}
              </button>
              {showLocationOverride && <div className="form-grid">
                <Field label="Pickup location override" htmlFor="eq-pickup"><input id="eq-pickup" className="input" maxLength={150} value={f.pickup_location_override} onChange={on('pickup_location_override')} /></Field>
                <Field label="Return location override" htmlFor="eq-return"><input id="eq-return" className="input" maxLength={150} value={f.return_location_override} onChange={on('return_location_override')} /></Field>
                <div className="full"><button type="button" className="btn btn-secondary btn-sm" onClick={() => setF((current) => ({ ...current, pickup_location_override: '', return_location_override: '' }))}>Reset to category default</button></div>
              </div>}
            </div>
          </Field>;
        })()}
        <Field label="Condition" required error={errors.condition_status} htmlFor="eq-cond">
          <select id="eq-cond" className="select" value={f.condition_status} onChange={on('condition_status')}>{condOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field label="Brand" error={errors.brand} htmlFor="eq-brand"><input id="eq-brand" className="input" value={f.brand} onChange={on('brand')} /></Field>
        <Field label="Model" error={errors.model} htmlFor="eq-model"><input id="eq-model" className="input" value={f.model} onChange={on('model')} /></Field>
        <Field label="Tracking method" required error={errors.tracking_method} hint={editing ? 'Cannot be changed after creation.' : 'Individual units get their own asset tag and serial number.'} htmlFor="eq-track">
          <select id="eq-track" className="select" value={f.tracking_method} onChange={on('tracking_method')} disabled={editing}>
            <option value="quantity">By quantity</option><option value="individual">Individual units</option></select></Field>
        {f.tracking_method === 'quantity' && !editing
          ? <Field label="Total quantity" required error={errors.total_quantity} htmlFor="eq-qty"><input id="eq-qty" type="number" min="0" className="input" value={f.total_quantity} onChange={on('total_quantity')} /></Field>
          : <div className="muted small" style={{ alignSelf: 'end' }}>{editing ? 'Adjust stock from the equipment details panel.' : 'Add units after saving.'}</div>}
        <Field className="full" label="Description" error={errors.description} htmlFor="eq-desc"><textarea id="eq-desc" className="textarea" value={f.description} onChange={on('description')} /></Field>
        <Field className="full" label="Image" error={errors.image} hint="JPG, PNG or WEBP, up to 5 MB." htmlFor="eq-img">
          <div className="row">{preview && <img className="thumb" style={{ width: 72, height: 72 }} src={preview} alt="Preview" />}
            <input id="eq-img" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files[0] || null)} /></div></Field>
      </form>
    </Modal>
  );
}

function EquipmentDrawer({ id, onClose, onEdit }) {
  const { data: e, loading, error, reload } = useRecord(`/equipment/${id}`);
  const [unitForm, setUnitForm] = useState(null);
  const [adjust, setAdjust] = useState(false);
  const [historyView, setHistoryView] = useState(false);
  const conditionLabel = CONDITIONS.find((condition) => condition.value === e?.condition_status)?.label;
  const stockTotal = e?.total_quantity;
  const available = e?.available_quantity;
  const borrowed = e?.borrowed_quantity;
  const unavailable = e?.unavailable_quantity;
  const hasDescription = Boolean(e?.description?.trim());
  const historyUrl = e ? `/admin/borrowing?tab=requests&equipment_id=${e.equipment_id}` : '';
  const detailFooter = e && !loading && !error ? (
    <div className="equipment-detail-footer">
      <button type="button" className="btn btn-ghost equipment-detail-history-trigger" onClick={() => setHistoryView(true)}>
        <History size={15} /> View borrowing history
      </button>
      {!e.is_archived && <div className="equipment-detail-footer-actions">
        {e.tracking_method === 'individual' && <button className="btn btn-secondary" onClick={() => setUnitForm({})}><Plus size={15} /> Add unit</button>}
        {e.tracking_method === 'quantity' && <button className="btn btn-secondary" onClick={() => setAdjust(true)}>Adjust stock</button>}
        <button className="btn btn-primary" onClick={() => onEdit(e)}><Pencil size={15} /> Edit details</button>
      </div>}
    </div>
  ) : null;
  const historyFooter = e ? (
    <div className="equipment-detail-history-footer">
      <Link className="equipment-detail-history-open-link" to={historyUrl}>Open in Borrowing Management</Link>
    </div>
  ) : null;
  return (
    <>
      {!adjust && <Modal variant="centered" size="xl"
        title={historyView ? 'Borrowing history' : e ? <span className="equipment-detail-title">
          <span>{e.equipment_name}</span>
          <StatusBadge status={e.availability} />
          {conditionLabel && <StatusBadge status={e.condition_status} label={`${conditionLabel} condition`} />}
        </span> : 'Equipment details'}
        subtitle={historyView && e ? `${e.equipment_name} · ${e.equipment_code}` : e && <span className="equipment-detail-subtitle">{e.equipment_code} · {e.category_name}</span>}
        onClose={onClose} onBack={historyView ? () => setHistoryView(false) : onClose} footer={historyView ? historyFooter : detailFooter}>
        {historyView && e
          ? <EquipmentBorrowingHistory equipmentId={e.equipment_id} borrowedQuantity={e.borrowed_quantity} />
          : loading ? <div className="row"><Spinner /> Loading…</div> : error ? <Alert tone="error">{error}</Alert> : (
          <div className="equipment-detail-layout">
            {e.image_path
              ? <img className="equipment-detail-photo" src={imageUrl(e.image_path)} alt={e.equipment_name} />
              : <div className="equipment-detail-photo equipment-detail-photo-empty" aria-hidden="true" />}
            <div className="equipment-detail-content">
              {e.is_archived && <Alert tone="warning">Archived test/demo equipment. It is hidden from the catalog; existing borrowing history is retained.</Alert>}
              <section>
                <h3 className="section-title">Stock</h3>
                <div className="equipment-detail-stats">
                  <div className="equipment-detail-stat"><span>Total</span><strong>{stockTotal}</strong></div>
                  <div className="equipment-detail-stat"><span>Available</span><strong className="equipment-detail-available">{available}</strong></div>
                  <div className="equipment-detail-stat"><span>Borrowed</span><strong>{borrowed}</strong></div>
                  <div className="equipment-detail-stat"><span>Unavailable</span><strong className={unavailable > 0 ? 'equipment-detail-unavailable' : ''}>{unavailable}</strong></div>
                </div>
                <div className="equipment-detail-stockbar" role="img" aria-label={`Stock split: ${available} available, ${borrowed} borrowed, ${unavailable} unavailable`}>
                  <span className="available" style={{ flex: available }} />
                  <span className="borrowed" style={{ flex: borrowed }} />
                  <span className="unavailable" style={{ flex: unavailable }} />
                </div>
              </section>
              <section>
                <h3 className="section-title">Details</h3>
                <DetailList items={[
                  ['Brand', e.brand || '—'],
                  ['Model', e.model || '—'],
                  ['Tracking', e.tracking_method ? (e.tracking_method === 'individual' ? 'Individual units' : 'By quantity') : '—'],
                ]} />
              </section>
              {hasDescription && <section>
                <h3 className="section-title">Description</h3>
                <p className="small">{e.description}</p>
              </section>}
              <section>
                <h3 className="section-title">Record</h3>
                <DetailList items={[
                  ['Added', e.created_by_name ? `${fmtDateTime(e.created_at)} · ${e.created_by_name}` : fmtDateTime(e.created_at)],
                  ['Updated', e.updated_by_name ? `${fmtDateTime(e.updated_at)} · ${e.updated_by_name}` : fmtDateTime(e.updated_at)],
                ]} />
              </section>
            </div>
            {e.tracking_method === 'individual' && (
              <div className="card equipment-detail-units"><div className="card-head"><h2>Units ({e.units?.length || 0})</h2></div>
                {e.units?.length ? (
                  <div className="table-wrap"><table className="data stack-mobile"><thead><tr><th>Asset tag</th><th>Serial no.</th><th>Condition</th><th>Status</th><th /></tr></thead>
                    <tbody>{e.units.map((u) => (
                      <tr key={u.unit_id}><td data-label="Asset tag" className="mono">{u.asset_tag}</td><td data-label="Serial no.">{u.serial_number || '—'}</td>
                        <td data-label="Condition"><StatusBadge status={u.unit_condition} /></td>
                        <td data-label="Status"><StatusBadge status={u.unit_status} />{u.borrowed_by && <div className="cell-sub">{u.borrowed_by}</div>}</td>
                        <td className="right"><button className="btn btn-ghost btn-sm" disabled={u.unit_status === 'borrowed'} onClick={() => setUnitForm({ unit: u })}>Edit</button></td></tr>))}</tbody></table></div>
                ) : <EmptyState title="No units yet" message="Add units so this equipment can be borrowed." />}
              </div>)}
            {unitForm && <UnitForm equipmentId={id} unit={unitForm.unit} onClose={() => setUnitForm(null)} onSaved={() => { setUnitForm(null); reload(); }} />}
          </div>)}
      </Modal>}
      {adjust && <AdjustForm equipment={e} onClose={() => setAdjust(false)} onSaved={() => { setAdjust(false); reload(); }} />}
    </>
  );
}

function EquipmentBorrowingHistory({ equipmentId, borrowedQuantity }) {
  const [page, setPage] = useState(1);
  const history = useList('/requests', { equipment_id: equipmentId, sort: 'newest', page, limit: 10 });

  if (history.loading) return <div className="row" role="status"><Spinner /> Loading borrowing history…</div>;
  if (history.error) return (
    <div className="equipment-detail-history-error">
      <Alert tone="error">Couldn't load borrowing history: {history.error}</Alert>
      <button type="button" className="btn btn-secondary" onClick={history.refresh}>Try again</button>
    </div>
  );
  if (!history.total) return <EmptyState title="This equipment hasn't been borrowed yet." />;

  return (
    <div className="stack">
      <p className="equipment-detail-history-summary">Borrowed {history.total} times · Currently borrowed: {borrowedQuantity}</p>
      <div className="equipment-detail-history-wrap">
        <table className="data equipment-detail-history-table">
          <thead><tr><th>Request no.</th><th>Borrower</th><th>Qty</th><th>Borrow → Return</th><th>Status</th></tr></thead>
          <tbody>{history.rows.map((request) => {
            const item = request.items?.find((row) => Number(row.equipment_id) === Number(equipmentId));
            return (
              <tr key={request.request_id}>
                <td><Link className="cell-link" to={`/admin/borrowing?tab=requests&equipment_id=${equipmentId}&request=${request.request_id}`}>{request.request_code}</Link></td>
                <td><div className="cell-main">{request.borrower_name}</div><div className="cell-sub">{request.borrower_role}</div></td>
                <td>{item?.quantity ?? '—'}</td>
                <td className="nowrap">{fmtDate(request.intended_borrow_date)} → {fmtDate(request.requested_due_date)}</td>
                <td><StatusBadge status={request.display_status} label={BORROWING_STATUS_LABELS[request.display_status]} /></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <Pagination page={page} totalPages={history.totalPages} total={history.total} limit={10} onPage={setPage} />
    </div>
  );
}

function UnitForm({ equipmentId, unit, onClose, onSaved }) {
  const ui = useUi();
  const [f, setF] = useState({ asset_tag: unit?.asset_tag || '', serial_number: unit?.serial_number || '', unit_condition: unit?.unit_condition || 'good', unit_status: unit?.unit_status || 'available', notes: unit?.notes || '' });
  const [errors, setErrors] = useState({}); const [busy, setBusy] = useState(false);
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErrors({});
    try { const r = unit ? await put(`/equipment/units/${unit.unit_id}`, f) : await post(`/equipment/${equipmentId}/units`, f); ui.success(r.message); onSaved(); }
    catch (err) { setErrors(err.fields || {}); ui.error(err.message); setBusy(false); }
  };
  return (
    <Modal title={unit ? `Edit unit ${unit.asset_tag}` : 'Add unit'} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="unit-form" disabled={busy}>{busy && <Spinner />} Save</button></>}>
      <form id="unit-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Asset tag" required error={errors.asset_tag} htmlFor="u-tag"><input id="u-tag" className="input" value={f.asset_tag} onChange={on('asset_tag')} disabled={!!unit} /></Field>
        <Field label="Serial number" error={errors.serial_number} htmlFor="u-sn"><input id="u-sn" className="input" value={f.serial_number} onChange={on('serial_number')} /></Field>
        <Field label="Condition" required error={errors.unit_condition} htmlFor="u-c"><select id="u-c" className="select" value={f.unit_condition} onChange={on('unit_condition')}>{condOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        {unit && <Field label="Status" required error={errors.unit_status} htmlFor="u-s"><select id="u-s" className="select" value={f.unit_status} onChange={on('unit_status')}>
          <option value="available">Available</option><option value="unavailable">Unavailable (maintenance / repair)</option><option value="retired">Retired</option></select></Field>}
        <Field className="full" label="Notes" error={errors.notes} htmlFor="u-n"><textarea id="u-n" className="textarea" value={f.notes} onChange={on('notes')} /></Field>
      </form>
    </Modal>
  );
}

function AdjustForm({ equipment, onClose, onSaved }) {
  const ui = useUi();
  const [f, setF] = useState({ total_quantity: equipment.total_quantity, available_quantity: equipment.available_quantity, reason: '' });
  const [errors, setErrors] = useState({}); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErrors({});
    try { const r = await post(`/equipment/${equipment.equipment_id}/adjust`, f); ui.success(r.message); onSaved(); }
    catch (err) { setErrors(err.fields || {}); ui.error(err.message); setBusy(false); }
  };
  return (
    <Modal title="Adjust stock" subtitle={equipment.equipment_name} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="adj-form" disabled={busy}>{busy && <Spinner />} Save adjustment</button></>}>
      <form id="adj-form" className="stack" onSubmit={submit} noValidate>
        <Alert tone="info">{equipment.borrowed_quantity} item(s) are currently borrowed. Total = available + borrowed + unavailable (damaged / in repair).</Alert>
        <div className="form-grid">
          <Field label="Total quantity" required error={errors.total_quantity} htmlFor="a-t"><input id="a-t" type="number" min="0" className="input" value={f.total_quantity} onChange={(e) => setF({ ...f, total_quantity: e.target.value })} /></Field>
          <Field label="Available quantity" required error={errors.available_quantity} htmlFor="a-a"><input id="a-a" type="number" min="0" className="input" value={f.available_quantity} onChange={(e) => setF({ ...f, available_quantity: e.target.value })} /></Field>
        </div>
        <Field label="Reason for adjustment" required error={errors.reason} htmlFor="a-r"><textarea id="a-r" className="textarea" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Stock count correction, new purchase, item sent for repair" /></Field>
      </form>
    </Modal>
  );
}

function Categories({ categories, reload }) {
  const ui = useUi();
  const [edit, setEdit] = useState(null);
  const toggle = async (c) => {
    const ok = await ui.confirm({ title: c.is_active ? 'Deactivate category' : 'Activate category', confirmLabel: c.is_active ? 'Deactivate' : 'Activate', danger: c.is_active,
      message: c.is_active ? `Deactivate “${c.category_name}”? It can only be deactivated when it has no active equipment.` : `Activate “${c.category_name}”?` });
    if (!ok) return;
    try { const r = await post(`/categories/${c.category_id}/toggle`); ui.success(r.message); reload(); } catch (e) { ui.error(e.message); }
  };
  return (
    <div className="card">
      <div className="card-head"><h2>Categories ({categories.length})</h2><button className="btn btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={14} /> Add category</button></div>
      <DataTable rows={categories} columns={[
        { key: 'n', label: 'Category', render: (c) => <div><div className="cell-main">{c.category_name}</div><div className="cell-sub">{c.description}</div></div> },
        { key: 'e', label: 'Active equipment', render: (c) => c.equipment_count }, { key: 'a', label: 'Available units', render: (c) => c.available_quantity },
        { key: 's', label: 'Status', render: (c) => <Badge tone={c.is_active ? 'success' : 'neutral'}>{c.is_active ? 'Active' : 'Inactive'}</Badge> },
        { key: 'x', label: 'Actions', hideLabel: true, render: (c) => (<div className="row nowrap" style={{ justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setEdit(c)}><Pencil size={14} /> Edit</button>
          <button className="btn btn-ghost btn-sm" onClick={() => toggle(c)}><Power size={14} /> {c.is_active ? 'Deactivate' : 'Activate'}</button></div>) }]}
      rowKey={(c) => c.category_id} empty={<EmptyState title="No categories" />} />
      {edit && <CategoryForm category={edit.category_id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function CategoryForm({ category, onClose, onSaved }) {
  const ui = useUi();
  const [f, setF] = useState({
    category_name: category?.category_name || '',
    description: category?.description || '',
    pickup_location: category?.pickup_location || '',
    return_location: category?.return_location || '',
    office_hours: category?.office_hours || '',
    location_notes: category?.location_notes || '',
  });
  const [sameLocation, setSameLocation] = useState(Boolean(category?.return_location && category?.pickup_location === category?.return_location) || !category);
  const [errors, setErrors] = useState({}); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErrors({});
    const payload = sameLocation ? { ...f, return_location: f.pickup_location } : f;
    try { const r = category ? await put(`/categories/${category.category_id}`, payload) : await post('/categories', payload); ui.success(r.message); onSaved(); }
    catch (err) { setErrors(err.fields || {}); ui.error(err.message); setBusy(false); }
  };
  return (
    <Modal title={category ? 'Edit category' : 'Add category'} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="cat-form" disabled={busy}>{busy && <Spinner />} Save</button></>}>
      <form id="cat-form" className="stack" onSubmit={submit} noValidate>
        <Field label="Category name" required error={errors.category_name} htmlFor="c-n"><input id="c-n" className="input" value={f.category_name} onChange={(e) => setF({ ...f, category_name: e.target.value })} /></Field>
        <Field label="Description" error={errors.description} htmlFor="c-d"><textarea id="c-d" className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Pickup location" required error={errors.pickup_location} htmlFor="c-p"><input id="c-p" className="input" maxLength={150} value={f.pickup_location} onChange={(e) => setF((current) => ({ ...current, pickup_location: e.target.value, return_location: sameLocation ? e.target.value : current.return_location }))} /></Field>
          <Field label="Return location" required error={errors.return_location} htmlFor="c-r"><input id="c-r" className="input" maxLength={150} value={sameLocation ? f.pickup_location : f.return_location} disabled={sameLocation} onChange={(e) => setF({ ...f, return_location: e.target.value })} /></Field>
          <label className="full check"><input type="checkbox" checked={sameLocation} onChange={(e) => { setSameLocation(e.target.checked); if (e.target.checked) setF((current) => ({ ...current, return_location: current.pickup_location })); }} /> Return location is the same as pickup</label>
          <Field label="Office hours" error={errors.office_hours} htmlFor="c-h"><input id="c-h" className="input" maxLength={100} value={f.office_hours} onChange={(e) => setF({ ...f, office_hours: e.target.value })} /></Field>
          <Field className="full" label="Location notes" error={errors.location_notes} htmlFor="c-note"><textarea id="c-note" className="textarea" value={f.location_notes} onChange={(e) => setF({ ...f, location_notes: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}
