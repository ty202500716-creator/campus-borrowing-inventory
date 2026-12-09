import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { adminOnly, authenticate, isAdmin } from '../middleware/auth.js';
import { uploadEquipmentImage } from '../middleware/upload.js';
import { asyncHandler, conflict, HttpError, notFound } from '../utils/httpError.js';
import { CONDITIONS, Validator } from '../utils/validate.js';
import { Where, likeTerm, orderBy, pageResult, parsePaging } from '../utils/query.js';
import { audit } from '../utils/audit.js';
import { removeFiles, saveImage } from '../utils/images.js';
import { fullName } from '../utils/sql.js';

const router = Router();
router.use(authenticate);

// Quantity currently out with borrowers (released minus returned) for an equipment row aliased "e".
const BORROWED = `COALESCE((SELECT sum(d.quantity_outstanding) FROM v_transaction_item_details d
                              WHERE d.equipment_id = e.equipment_id), 0)::int`;

const COLUMNS = `
  e.equipment_id, e.equipment_code, e.equipment_name, e.brand, e.model, e.description,
  e.tracking_method, e.condition_status, e.total_quantity, e.available_quantity, e.image_path,
  e.is_active, e.is_archived, e.created_at, e.updated_at, e.category_id, c.category_name,
  e.pickup_location_override, e.return_location_override,
  c.pickup_location AS category_pickup_location, c.return_location AS category_return_location,
  c.office_hours AS category_office_hours, c.location_notes AS category_location_notes,
  ${BORROWED} AS borrowed_quantity,
  GREATEST(e.total_quantity - e.available_quantity - ${BORROWED}, 0) AS unavailable_quantity,
  CASE WHEN NOT e.is_active THEN 'inactive'
       WHEN e.available_quantity = 0 THEN 'unavailable'
       WHEN e.available_quantity * 4 <= e.total_quantity THEN 'limited'
       ELSE 'available' END AS availability,
  ${fullName('cb')} AS created_by_name`;

const FROM = `FROM equipment e
  JOIN equipment_categories c ON c.category_id = e.category_id
  LEFT JOIN users cb ON cb.user_id = e.created_by`;

const SORTS = {
  name: 'lower(e.equipment_name)',
  name_desc: 'lower(e.equipment_name) DESC',
  newest: 'e.created_at DESC',
  oldest: 'e.created_at ASC',
  availability: 'e.available_quantity DESC, lower(e.equipment_name)',
};

function equipmentWhere(q, { admin }) {
  const w = new Where();
  if (!admin) w.add('e.is_active AND c.is_active AND NOT e.is_archived');
  else if (q.include_archived !== 'true') w.add('e.is_archived = false');

  if (q.q && String(q.q).trim()) {
    const t = likeTerm(q.q);
    w.add(`(e.equipment_name ILIKE ? OR e.equipment_code ILIKE ? OR c.category_name ILIKE ? OR e.brand ILIKE ?
            OR e.model ILIKE ? OR e.description ILIKE ?
            OR EXISTS (SELECT 1 FROM equipment_units u WHERE u.equipment_id = e.equipment_id AND (u.asset_tag ILIKE ? OR u.serial_number ILIKE ?)))`,
    t, t, t, t, t, t, t, t);
  }
  if (Number(q.category_id)) w.add('e.category_id = ?', Number(q.category_id));
  if (q.brand) w.add('lower(e.brand) = lower(?)', String(q.brand));
  if (CONDITIONS.includes(q.condition)) w.add('e.condition_status = ?', q.condition);
  if (['quantity', 'individual'].includes(q.tracking)) w.add('e.tracking_method = ?', q.tracking);
  if (admin && q.status === 'active') w.add('e.is_active');
  else if (admin && q.status === 'inactive') w.add('NOT e.is_active');
  if (q.availability === 'available') w.add('e.is_active AND e.available_quantity > 0');
  else if (q.availability === 'unavailable') w.add('(NOT e.is_active OR e.available_quantity = 0)');
  if (q.stock === 'out') w.add('e.available_quantity = 0');
  else if (q.stock === 'low') w.add('e.available_quantity > 0 AND e.available_quantity * 4 <= e.total_quantity');
  else if (q.stock === 'in_stock') w.add('e.available_quantity * 4 > e.total_quantity');
  return w;
}

router.get('/brands', asyncHandler(async (_req, res) => {
  const { rows } = await query(`SELECT DISTINCT brand FROM equipment WHERE brand IS NOT NULL AND brand <> '' AND is_active ORDER BY brand`);
  res.json({ data: rows.map((r) => r.brand) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const q = req.query;
  const admin = isAdmin(req);
  const paging = parsePaging(q, { defaultLimit: 12 });
  const w = equipmentWhere(q, { admin });

  const count = await query(`SELECT count(*)::int AS n ${FROM} ${w.toSql()}`, w.params);
  const sort = orderBy(q.sort, SORTS, 'name');
  const { rows } = await query(
    `SELECT ${COLUMNS} ${FROM} ${w.toSql()} ORDER BY ${sort}, e.equipment_id LIMIT ${w.param(paging.limit)} OFFSET ${w.param(paging.offset)}`, w.params);
  res.json(pageResult(rows, count.rows[0].n, paging));
}));

// ---- individually tracked units ------------------------------------------------------------------------------
async function loadUnits(db, equipmentId, { status, q } = {}) {
  const w = new Where().add('u.equipment_id = ?', equipmentId);
  if (['available', 'borrowed', 'unavailable', 'retired'].includes(status)) w.add('u.unit_status = ?', status);
  if (q) { const t = likeTerm(q); w.add('(u.asset_tag ILIKE ? OR u.serial_number ILIKE ?)', t, t); }
  const { rows } = await db.query(
    `SELECT u.unit_id, u.equipment_id, u.asset_tag, u.serial_number, u.unit_condition, u.unit_status, u.notes, u.created_at,
            (SELECT ${fullName('b')} FROM borrowing_transaction_items ti
               JOIN borrowing_transactions t ON t.transaction_id = ti.transaction_id
               JOIN borrowing_requests r ON r.request_id = t.request_id
               JOIN users b ON b.user_id = r.borrower_id
              WHERE ti.unit_id = u.unit_id AND ti.quantity_returned < ti.quantity_released
              ORDER BY t.release_date DESC LIMIT 1) AS borrowed_by
       FROM equipment_units u ${w.toSql()} ORDER BY u.asset_tag`, w.params);
  return rows;
}

router.put('/units/:unitId', adminOnly, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const v = new Validator();
  const serial = v.string(b, 'serial_number', { label: 'Serial number', required: false, max: 120 });
  const condition = v.oneOf(b, 'unit_condition', CONDITIONS, { label: 'Condition' });
  const status = v.oneOf(b, 'unit_status', ['available', 'unavailable', 'retired'], { label: 'Status' });
  const notes = v.string(b, 'notes', { label: 'Notes', required: false, max: 500 });
  v.assert();
  const unit = await withTransaction(async (db) => {
    const cur = await db.query(`SELECT * FROM equipment_units WHERE unit_id = $1 FOR UPDATE`, [Number(req.params.unitId) || 0]);
    if (!cur.rows[0]) throw notFound('Unit not found.');
    if (cur.rows[0].unit_status === 'borrowed') throw conflict('This unit is currently borrowed. Record its return before changing it.');
    await db.query(`SELECT 1 FROM equipment WHERE equipment_id = $1 FOR UPDATE`, [cur.rows[0].equipment_id]);
    const { rows } = await db.query(
      `UPDATE equipment_units SET serial_number=$1, unit_condition=$2, unit_status=$3, notes=$4 WHERE unit_id=$5 RETURNING *`,
      [serial, condition, status, notes, cur.rows[0].unit_id]);
    await db.query(`SELECT sync_equipment_quantities($1)`, [cur.rows[0].equipment_id]);
    await audit(db, req, 'inventory.unit_update', 'equipment_unit', rows[0].unit_id,
      { asset_tag: rows[0].asset_tag, before: { status: cur.rows[0].unit_status, condition: cur.rows[0].unit_condition }, after: { status, condition } });
    return rows[0];
  });
  res.json({ message: 'Unit updated.', data: unit });
}));

// ---- single equipment --------------------------------------------------------------------------------------------
router.get('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const admin = isAdmin(req);
  const updaterColumn = admin ? `, ${fullName('ub')} AS updated_by_name` : '';
  const updaterJoin = admin ? 'LEFT JOIN users ub ON ub.user_id = e.updated_by' : '';
  const { rows } = await query(
    `SELECT ${COLUMNS}${updaterColumn} ${FROM} ${updaterJoin} WHERE e.equipment_id = $1 ${admin ? '' : 'AND e.is_active AND c.is_active AND NOT e.is_archived'}`, [id]);
  if (!rows[0]) throw notFound('Equipment not found.');
  const data = rows[0];
  if (admin && data.tracking_method === 'individual') data.units = await loadUnits({ query }, id, req.query);
  res.json({ data });
}));

function parseEquipmentBody(v, b, { creating }) {
  const f = {
    equipment_name: v.string(b, 'equipment_name', { label: 'Equipment name', max: 150 }),
    category_id: v.int(b, 'category_id', { label: 'Category' }),
    brand: v.string(b, 'brand', { label: 'Brand', required: false, max: 100 }),
    model: v.string(b, 'model', { label: 'Model', required: false, max: 100 }),
    description: v.string(b, 'description', { label: 'Description', required: false, max: 2000 }),
    pickup_location_override: v.string(b, 'pickup_location_override', { label: 'Pickup location override', required: false, max: 150 }),
    return_location_override: v.string(b, 'return_location_override', { label: 'Return location override', required: false, max: 150 }),
    condition_status: v.oneOf(b, 'condition_status', CONDITIONS, { label: 'Condition' }),
  };
  if (creating) {
    f.equipment_code = v.string(b, 'equipment_code', { label: 'Equipment code', max: 50, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/, patternMessage: 'Use letters, numbers, dot, dash or underscore only.' });
    if (f.equipment_code) f.equipment_code = f.equipment_code.toUpperCase();
    f.tracking_method = v.oneOf(b, 'tracking_method', ['quantity', 'individual'], { label: 'Tracking method' });
    f.total_quantity = f.tracking_method === 'quantity' ? v.int(b, 'total_quantity', { label: 'Total quantity', min: 0, max: 100000 }) : 0;
  }
  return f;
}

async function assertActiveCategory(db, v, categoryId) {
  const { rows } = await db.query(`SELECT 1 FROM equipment_categories WHERE category_id = $1 AND is_active`, [categoryId]);
  if (!rows[0]) v.fail('category_id', 'Select an active category.');
  v.assert();
}

router.post('/', adminOnly, uploadEquipmentImage, asyncHandler(async (req, res) => {
  const v = new Validator();
  const f = parseEquipmentBody(v, req.body || {}, { creating: true });
  v.assert();
  let image;
  try {
    const created = await withTransaction(async (db) => {
      await assertActiveCategory(db, v, f.category_id);
      image = req.file ? await saveImage(req.file, 'equipment') : null;
      const { rows } = await db.query(
        `INSERT INTO equipment (category_id, equipment_code, equipment_name, brand, model, description,
                                pickup_location_override, return_location_override, tracking_method,
                                condition_status, total_quantity, available_quantity, image_path, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13,$13) RETURNING equipment_id`,
        [f.category_id, f.equipment_code, f.equipment_name, f.brand, f.model, f.description,
          f.pickup_location_override, f.return_location_override, f.tracking_method, f.condition_status,
          f.total_quantity, image?.file_path ?? null, req.user.id]);
      await audit(db, req, 'equipment.create', 'equipment', rows[0].equipment_id, { code: f.equipment_code, name: f.equipment_name, tracking: f.tracking_method, quantity: f.total_quantity });
      return rows[0].equipment_id;
    });
    const { rows } = await query(`SELECT ${COLUMNS} ${FROM} WHERE e.equipment_id = $1`, [created]);
    res.status(201).json({ message: 'Equipment added.', data: rows[0] });
  } catch (err) {
    await removeFiles([image?.file_path]);
    throw err;
  }
}));

router.put('/:id', adminOnly, uploadEquipmentImage, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const v = new Validator();
  const f = parseEquipmentBody(v, req.body || {}, { creating: false });
  v.assert();
  let image; let oldImage;
  try {
    await withTransaction(async (db) => {
      const cur = await db.query(`SELECT * FROM equipment WHERE equipment_id = $1 FOR UPDATE`, [id]);
      if (!cur.rows[0]) throw notFound('Equipment not found.');
      await assertActiveCategory(db, v, f.category_id);
      image = req.file ? await saveImage(req.file, 'equipment') : null;
      oldImage = image ? cur.rows[0].image_path : null;
      await db.query(
        `UPDATE equipment SET category_id=$1, equipment_name=$2, brand=$3, model=$4, description=$5,
                pickup_location_override=$6, return_location_override=$7, condition_status=$8,
                image_path = COALESCE($9, image_path), updated_by=$10 WHERE equipment_id=$11`,
        [f.category_id, f.equipment_name, f.brand, f.model, f.description, f.pickup_location_override,
          f.return_location_override, f.condition_status, image?.file_path ?? null, req.user.id, id]);
      if (cur.rows[0].pickup_location_override !== f.pickup_location_override
        || cur.rows[0].return_location_override !== f.return_location_override) {
        await audit(db, req, 'equipment.location_update', 'equipment', id, {
          code: cur.rows[0].equipment_code,
          before: { pickup: cur.rows[0].pickup_location_override, return: cur.rows[0].return_location_override },
          after: { pickup: f.pickup_location_override, return: f.return_location_override },
        });
      }
      await audit(db, req, image ? 'equipment.update_with_image' : 'equipment.update', 'equipment', id,
        { code: cur.rows[0].equipment_code, name: f.equipment_name, condition: f.condition_status });
    });
    if (oldImage && oldImage.startsWith('equipment/')) await removeFiles([oldImage]); // keep bundled sample images
    const { rows } = await query(`SELECT ${COLUMNS} ${FROM} WHERE e.equipment_id = $1`, [id]);
    res.json({ message: 'Equipment updated.', data: rows[0] });
  } catch (err) {
    await removeFiles([image?.file_path]);
    throw err;
  }
}));

router.post('/bulk-delete', adminOnly, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const allMatching = b.all_matching === true;
  const suppliedIds = Array.isArray(b.equipment_ids) ? [...new Set(b.equipment_ids.map(Number))] : [];
  const excludedIds = Array.isArray(b.exclude_equipment_ids) ? [...new Set(b.exclude_equipment_ids.map(Number))] : [];
  if (!allMatching && (!suppliedIds.length || suppliedIds.some((id) => !Number.isSafeInteger(id) || id < 1))) {
    throw new HttpError(400, 'Select equipment to delete.');
  }
  if (!allMatching && suppliedIds.length > 1000) throw new HttpError(400, 'Select no more than 1000 equipment items at a time.');
  if (excludedIds.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new HttpError(400, 'The equipment selection is invalid.');

  const filters = b.filters && typeof b.filters === 'object' && !Array.isArray(b.filters) ? b.filters : {};
  const filterQuery = {
    q: typeof filters.q === 'string' ? filters.q : '',
    category_id: filters.category_id,
    brand: typeof filters.brand === 'string' ? filters.brand : '',
    condition: filters.condition,
    tracking: filters.tracking,
    status: filters.status,
    stock: filters.stock,
    availability: filters.availability,
    include_archived: 'false',
  };
  const w = allMatching
    ? equipmentWhere(filterQuery, { admin: true }).add('e.is_archived = false')
      .add('NOT (e.equipment_id = ANY(?::bigint[]))', excludedIds)
    : new Where().add('e.equipment_id = ANY(?::bigint[])', suppliedIds).add('e.is_archived = false');

  const result = await withTransaction(async (db) => {
    const { rows: equipment } = await db.query(
      `SELECT e.equipment_id, e.equipment_code, e.equipment_name, e.image_path
         FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id
         ${w.toSql()}
        ORDER BY e.equipment_id FOR UPDATE OF e`,
      w.params,
    );
    if (!equipment.length) throw conflict('No eligible equipment was found to delete.');
    if (!allMatching && equipment.length !== suppliedIds.length) {
      throw conflict('Some selected equipment is archived or no longer available for bulk deletion.');
    }

    const ids = equipment.map((item) => item.equipment_id);
    const history = await db.query(
      `SELECT e.equipment_id, e.equipment_name
         FROM equipment e
        WHERE e.equipment_id = ANY($1::bigint[])
          AND (EXISTS (SELECT 1 FROM borrowing_request_items ri WHERE ri.equipment_id = e.equipment_id)
               OR EXISTS (SELECT 1 FROM borrowing_transaction_items ti
                           JOIN equipment_units un ON un.unit_id = ti.unit_id
                          WHERE un.equipment_id = e.equipment_id))
        ORDER BY e.equipment_name`,
      [ids],
    );
    if (history.rows.length) {
      throw conflict(`Nothing was deleted. Equipment with borrowing history must be deactivated instead: ${history.rows.map((item) => item.equipment_name).join(', ')}.`);
    }

    await db.query(`DELETE FROM equipment_units WHERE equipment_id = ANY($1::bigint[])`, [ids]);
    await db.query(`DELETE FROM equipment WHERE equipment_id = ANY($1::bigint[])`, [ids]);
    for (const item of equipment) {
      await audit(db, req, 'equipment.delete', 'equipment', item.equipment_id, {
        code: item.equipment_code, name: item.equipment_name, bulk: true,
      });
    }
    return { count: equipment.length, imagePaths: equipment.map((item) => item.image_path).filter(Boolean) };
  });

  const imagePaths = [...new Set(result.imagePaths.filter((path) => path.startsWith('equipment/')))];
  if (imagePaths.length) {
    const remaining = await query(`SELECT image_path FROM equipment WHERE image_path = ANY($1::varchar[])`, [imagePaths]);
    const stillUsed = new Set(remaining.rows.map((row) => row.image_path));
    await removeFiles(imagePaths.filter((path) => !stillUsed.has(path)));
  }
  res.json({ message: `Deleted ${result.count} equipment item(s).`, data: { deleted: result.count } });
}));

router.delete('/:id', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const { imageToRemove } = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT equipment_id, equipment_code, equipment_name, image_path
         FROM equipment WHERE equipment_id = $1 FOR UPDATE`, [id]);
    const equipment = rows[0];
    if (!equipment) throw notFound('Equipment not found.');

    const history = await db.query(
      `SELECT EXISTS (SELECT 1 FROM borrowing_request_items WHERE equipment_id = $1)
           OR EXISTS (
             SELECT 1 FROM borrowing_transaction_items ti
             JOIN equipment_units u ON u.unit_id = ti.unit_id
             WHERE u.equipment_id = $1
           ) AS has_history`, [id]);
    if (history.rows[0].has_history) {
      throw conflict("This equipment can't be deleted because it has borrowing history. Deactivate it instead.");
    }

    let imageToRemove = null;
    if (equipment.image_path?.startsWith('equipment/')) {
      const shared = await db.query(
        `SELECT 1 FROM equipment WHERE image_path = $1 AND equipment_id <> $2 LIMIT 1`,
        [equipment.image_path, id]);
      if (!shared.rows.length) imageToRemove = equipment.image_path;
    }

    await db.query(`DELETE FROM equipment_units WHERE equipment_id = $1`, [id]);
    await db.query(`DELETE FROM equipment WHERE equipment_id = $1`, [id]);
    await audit(db, req, 'equipment.delete', 'equipment', id, { code: equipment.equipment_code, name: equipment.equipment_name });
    return { imageToRemove };
  });
  if (imageToRemove) await removeFiles([imageToRemove]);
  res.json({ message: 'Equipment deleted.' });
}));

router.post('/:id/deactivate', adminOnly, asyncHandler(async (req, res) => {
  await setActive(req, res, false);
}));
router.post('/:id/activate', adminOnly, asyncHandler(async (req, res) => {
  await setActive(req, res, true);
}));

async function setActive(req, res, active) {
  const id = Number(req.params.id) || 0;
  await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT equipment_code, is_active, is_archived FROM equipment WHERE equipment_id=$1 FOR UPDATE`, [id]);
    if (!rows[0]) throw notFound('Equipment not found.');
    if (rows[0].is_archived) throw conflict('Archived test/demo equipment cannot be activated or deactivated.');
    if (rows[0].is_active === active) throw conflict(`This equipment is already ${active ? 'active' : 'deactivated'}.`);
    await db.query(`UPDATE equipment SET is_active=$1, updated_by=$2 WHERE equipment_id=$3`, [active, req.user.id, id]);
    await audit(db, req, active ? 'equipment.activate' : 'equipment.deactivate', 'equipment', id, { code: rows[0].equipment_code });
  });
  res.json({ message: active ? 'Equipment activated.' : 'Equipment deactivated. It is hidden from the catalog; existing borrowings are unaffected.' });
}

// ---- units of an individually tracked item --------------------------------------------------------------------
router.get('/:id/units', adminOnly, asyncHandler(async (req, res) => {
  res.json({ data: await loadUnits({ query }, Number(req.params.id) || 0, req.query) });
}));

router.post('/:id/units', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const b = req.body || {};
  const v = new Validator();
  const tag = v.string(b, 'asset_tag', { label: 'Asset tag', max: 80, pattern: /^[A-Za-z0-9][A-Za-z0-9._/-]*$/, patternMessage: 'Use letters, numbers, dot, dash, slash or underscore only.' });
  const serial = v.string(b, 'serial_number', { label: 'Serial number', required: false, max: 120 });
  const condition = v.oneOf(b, 'unit_condition', CONDITIONS, { label: 'Condition' });
  const notes = v.string(b, 'notes', { label: 'Notes', required: false, max: 500 });
  v.assert();
  const unit = await withTransaction(async (db) => {
    const eq = await db.query(`SELECT equipment_code, tracking_method FROM equipment WHERE equipment_id=$1 FOR UPDATE`, [id]);
    if (!eq.rows[0]) throw notFound('Equipment not found.');
    if (eq.rows[0].tracking_method !== 'individual') throw conflict('Only individually tracked equipment has units.');
    const { rows } = await db.query(
      `INSERT INTO equipment_units (equipment_id, asset_tag, serial_number, unit_condition, notes) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, tag.toUpperCase(), serial, condition, notes]);
    await db.query(`SELECT sync_equipment_quantities($1)`, [id]);
    await audit(db, req, 'inventory.unit_add', 'equipment_unit', rows[0].unit_id, { equipment: eq.rows[0].equipment_code, asset_tag: rows[0].asset_tag });
    return rows[0];
  });
  res.status(201).json({ message: 'Unit added.', data: unit });
}));

// ---- quantity adjustment (quantity-tracked equipment) ---------------------------------------------------------------
router.post('/:id/adjust', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const b = req.body || {};
  const v = new Validator();
  const total = v.int(b, 'total_quantity', { label: 'Total quantity', min: 0, max: 100000 });
  const available = v.int(b, 'available_quantity', { label: 'Available quantity', min: 0, max: 100000 });
  const reason = v.string(b, 'reason', { label: 'Reason', max: 500 });
  v.assert();
  await withTransaction(async (db) => {
    const cur = await db.query(`SELECT * FROM equipment WHERE equipment_id=$1 FOR UPDATE`, [id]);
    const e = cur.rows[0];
    if (!e) throw notFound('Equipment not found.');
    if (e.tracking_method !== 'quantity') throw conflict('Individually tracked equipment is adjusted by adding or editing its units.');
    const out = await db.query(`SELECT COALESCE(sum(quantity_outstanding),0)::int AS n FROM v_transaction_item_details WHERE equipment_id=$1`, [id]);
    const borrowed = out.rows[0].n;
    if (available > total) v.fail('available_quantity', 'Available quantity cannot exceed the total quantity.');
    else if (available + borrowed > total) v.fail('total_quantity', `${borrowed} item(s) are currently borrowed, so the total must be at least ${available + borrowed}.`);
    v.assert();
    await db.query(`UPDATE equipment SET total_quantity=$1, available_quantity=$2, updated_by=$3 WHERE equipment_id=$4`, [total, available, req.user.id, id]);
    await audit(db, req, 'inventory.adjust', 'equipment', id, {
      code: e.equipment_code, reason, borrowed_outstanding: borrowed,
      before: { total: e.total_quantity, available: e.available_quantity }, after: { total, available },
    });
  });
  res.json({ message: 'Inventory adjusted.' });
}));

export default router;
