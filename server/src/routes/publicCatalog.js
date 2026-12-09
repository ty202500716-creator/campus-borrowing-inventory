import { Router } from 'express';
import { query } from '../config/db.js';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { likeTerm, pageResult, parsePaging, Where } from '../utils/query.js';

const router = Router();
const SORTS = {
  name: 'lower(e.equipment_name), e.equipment_id',
  availability: 'e.available_quantity DESC, lower(e.equipment_name), e.equipment_id',
};

router.get('/catalog', asyncHandler(async (req, res) => {
  const q = req.query;
  if (q.q !== undefined && typeof q.q !== 'string') throw new HttpError(400, 'Search is invalid.');
  const search = String(q.q || '').trim();
  if (q.category_id !== undefined && typeof q.category_id !== 'string') throw new HttpError(400, 'Category is invalid.');
  const categoryId = q.category_id ? Number(q.category_id) : null;
  if (search.length > 100) throw new HttpError(400, 'Search must be 100 characters or fewer.');
  if (q.category_id !== undefined && (!/^\d+$/.test(q.category_id) || !Number.isSafeInteger(categoryId) || categoryId < 1)) {
    throw new HttpError(400, 'Category is invalid.');
  }
  if (q.availability !== undefined && (typeof q.availability !== 'string' || !['available', 'unavailable'].includes(q.availability))) {
    throw new HttpError(400, 'Availability is invalid.');
  }
  if (q.sort !== undefined && (typeof q.sort !== 'string' || !Object.hasOwn(SORTS, q.sort))) throw new HttpError(400, 'Sort order is invalid.');
  for (const key of ['page', 'limit']) {
    const value = Number(q[key]);
    if (q[key] !== undefined && (!/^\d+$/.test(String(q[key])) || !Number.isSafeInteger(value) || value < 1
      || (key === 'page' && value > 1000000) || (key === 'limit' && value > 24))) {
      throw new HttpError(400, `${key === 'page' ? 'Page' : 'Page size'} is invalid.`);
    }
  }

  const paging = parsePaging(q, { defaultLimit: 9, maxLimit: 24 });
  const where = new Where().add('e.is_active AND c.is_active');
  if (search) {
    const term = likeTerm(search);
    where.add('(e.equipment_name ILIKE ? OR e.equipment_code ILIKE ? OR e.brand ILIKE ? OR e.model ILIKE ?)',
      term, term, term, term);
  }
  if (categoryId) where.add('e.category_id = ?', categoryId);
  if (q.availability === 'available') where.add('e.available_quantity > 0');
  else if (q.availability === 'unavailable') where.add('e.available_quantity = 0');

  const [{ rows: count }, { rows: equipment }, { rows: categories }] = await Promise.all([
    query(`SELECT count(*)::int AS n FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id ${where.toSql()}`, where.params),
    query(
      `SELECT e.equipment_id AS id, e.equipment_name AS name, e.equipment_code AS code,
              e.brand, e.model, c.category_name, e.description,
              CASE WHEN e.image_path IS NULL THEN NULL ELSE '/uploads/' || e.image_path END AS image_url,
              e.available_quantity
         FROM equipment e JOIN equipment_categories c ON c.category_id = e.category_id
        ${where.toSql()}
        ORDER BY ${SORTS[q.sort] || SORTS.name}
        LIMIT $${where.params.length + 1} OFFSET $${where.params.length + 2}`,
      [...where.params, paging.limit, paging.offset]),
    query(`SELECT category_id AS id, category_name AS name FROM equipment_categories WHERE is_active ORDER BY category_name`),
  ]);
  res.json({ ...pageResult(equipment, count[0].n, paging), categories });
}));

export default router;
