import { Router } from 'express';
import { ah, toCamel } from '../http.js';
import { q } from '../db.js';
import { requireAuth } from '../security.js';

/** Référentiels proposés aux organisateurs (seules les valeurs actives), gérés dans l'administration. */
export const catalogRouter = Router();
catalogRouter.use(requireAuth);

catalogRouter.get('/event-types', ah(async (_req, res) => {
  const r = await q(`SELECT code, label, description, vocabulary, default_modules, allowed_modules, setup
                       FROM event_types WHERE is_active ORDER BY sort_order, code`);
  res.json({ eventTypes: r.rows.map((x) => toCamel(x)) });
}));

catalogRouter.get('/categories', ah(async (_req, res) => {
  const r = await q('SELECT code, label FROM platform_categories WHERE is_active ORDER BY sort_order, label');
  res.json({ categories: r.rows.map((x) => toCamel(x)) });
}));
