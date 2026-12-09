import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { adminOnly, authenticate, isAdmin } from '../middleware/auth.js';
import { asyncHandler, conflict, HttpError, notFound } from '../utils/httpError.js';
import { Validator, toBool } from '../utils/validate.js';
import { audit } from '../utils/audit.js';

/** Public reference data for registration: colleges and their programs. */
export const referenceRouter = Router();

referenceRouter.get('/colleges', asyncHandler(async (_req, res) => {
  const { rows } = await query(`SELECT college_id, college_code, college_name FROM colleges WHERE is_active ORDER BY college_name`);
  res.json({ data: rows });
}));

referenceRouter.get('/colleges/:id/programs', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT program_id, college_id, program_code, program_name FROM programs
      WHERE college_id = $1 AND is_active ORDER BY program_name`, [Number(req.params.id) || 0]);
  res.json({ data: rows });
}));

referenceRouter.get('/programs', asyncHandler(async (req, res) => {
  const collegeId = Number(req.query.college_id) || null;
  const { rows } = await query(
    `SELECT program_id, college_id, program_code, program_name FROM programs
      WHERE is_active AND ($1::int IS NULL OR college_id = $1) ORDER BY program_name`, [collegeId]);
  res.json({ data: rows });
}));

/** Equipment categories. */
export const categoryRouter = Router();
categoryRouter.use(authenticate);

categoryRouter.get('/', asyncHandler(async (req, res) => {
  const includeInactive = isAdmin(req) && toBool(req.query.include_inactive);
  const { rows } = await query(
    `SELECT c.category_id, c.category_name, c.description, c.is_active,
            c.pickup_location, c.return_location, c.office_hours, c.location_notes,
            count(e.equipment_id) FILTER (WHERE e.is_active)::int AS equipment_count,
            COALESCE(sum(e.available_quantity) FILTER (WHERE e.is_active), 0)::int AS available_quantity
       FROM equipment_categories c LEFT JOIN equipment e ON e.category_id = c.category_id
      WHERE ($1 OR c.is_active)
      GROUP BY c.category_id ORDER BY c.category_name`, [includeInactive]);
  res.json({ data: rows });
}));

categoryRouter.post('/', adminOnly, asyncHandler(async (req, res) => {
  const v = new Validator();
  const rawName = req.body?.category_name;
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new HttpError(400, 'Category name is required.', { category_name: 'Category name is required.' });
  if (name.length < 2) throw new HttpError(400, 'Category name must be at least 2 characters.', { category_name: 'Category name must be at least 2 characters.' });
  if (name.length > 50) throw new HttpError(400, 'Category name must be 50 characters or fewer.', { category_name: 'Category name must be 50 characters or fewer.' });
  const description = v.string(req.body || {}, 'description', { label: 'Description', required: false, max: 500 });
  const pickupLocation = v.string(req.body || {}, 'pickup_location', { label: 'Pickup location', max: 150 });
  const returnLocation = v.string(req.body || {}, 'return_location', { label: 'Return location', max: 150 });
  const officeHours = v.string(req.body || {}, 'office_hours', { label: 'Office hours', required: false, max: 100 });
  const locationNotes = v.string(req.body || {}, 'location_notes', { label: 'Location notes', required: false, max: 4000 });
  v.assert();
  const row = await withTransaction(async (db) => {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('equipment_categories:create')::bigint)`);
    const duplicate = await db.query(
      `SELECT 1 FROM equipment_categories
        WHERE lower(btrim(regexp_replace(category_name, '[[:space:]]+', ' ', 'g'))) = lower($1)
        LIMIT 1`, [name]);
    if (duplicate.rows.length) throw conflict('This category already exists.');
    const { rows } = await db.query(
      `INSERT INTO equipment_categories
         (category_name, description, pickup_location, return_location, office_hours, location_notes)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING category_id, category_name, description, is_active, pickup_location, return_location, office_hours, location_notes`,
      [name, description, pickupLocation, returnLocation, officeHours, locationNotes]);
    const category = { ...rows[0], equipment_count: 0, available_quantity: 0 };
    await audit(db, req, 'category.create', 'equipment_category', rows[0].category_id, { name });
    return category;
  });
  res.status(201).json({ message: 'Category created.', data: row });
}));

categoryRouter.put('/:id', adminOnly, asyncHandler(async (req, res) => {
  const v = new Validator();
  const name = v.string(req.body || {}, 'category_name', { label: 'Category name', max: 100 });
  const description = v.string(req.body || {}, 'description', { label: 'Description', required: false, max: 500 });
  const pickupLocation = v.string(req.body || {}, 'pickup_location', { label: 'Pickup location', max: 150 });
  const returnLocation = v.string(req.body || {}, 'return_location', { label: 'Return location', max: 150 });
  const officeHours = v.string(req.body || {}, 'office_hours', { label: 'Office hours', required: false, max: 100 });
  const locationNotes = v.string(req.body || {}, 'location_notes', { label: 'Location notes', required: false, max: 4000 });
  v.assert();
  const row = await withTransaction(async (db) => {
    const current = await db.query(`SELECT * FROM equipment_categories WHERE category_id=$1 FOR UPDATE`, [Number(req.params.id) || 0]);
    if (!current.rows[0]) throw notFound('Category not found.');
    const { rows } = await db.query(
      `UPDATE equipment_categories
          SET category_name=$1, description=$2, pickup_location=$3, return_location=$4, office_hours=$5, location_notes=$6
        WHERE category_id=$7 RETURNING *`,
      [name, description, pickupLocation, returnLocation, officeHours, locationNotes, Number(req.params.id) || 0]);
    await audit(db, req, 'category.update', 'equipment_category', rows[0].category_id, {
      name,
      location_before: { pickup: current.rows[0].pickup_location, return: current.rows[0].return_location,
        hours: current.rows[0].office_hours, notes: current.rows[0].location_notes },
      location_after: { pickup: pickupLocation, return: returnLocation, hours: officeHours, notes: locationNotes },
    });
    return rows[0];
  });
  res.json({ message: 'Category updated.', data: row });
}));

// Deactivate / reactivate (categories are never deleted so history stays intact)
categoryRouter.post('/:id/toggle', adminOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const row = await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT * FROM equipment_categories WHERE category_id=$1 FOR UPDATE`, [id]);
    if (!rows[0]) throw notFound('Category not found.');
    if (rows[0].is_active) {
      const active = await db.query(`SELECT count(*)::int AS n FROM equipment WHERE category_id=$1 AND is_active`, [id]);
      if (active.rows[0].n > 0) throw conflict('This category still has active equipment. Move or deactivate that equipment first.');
    }
    const upd = await db.query(`UPDATE equipment_categories SET is_active = NOT is_active WHERE category_id=$1 RETURNING *`, [id]);
    await audit(db, req, upd.rows[0].is_active ? 'category.activate' : 'category.deactivate', 'equipment_category', id, { name: upd.rows[0].category_name });
    return upd.rows[0];
  });
  res.json({ message: row.is_active ? 'Category activated.' : 'Category deactivated.', data: row });
}));
