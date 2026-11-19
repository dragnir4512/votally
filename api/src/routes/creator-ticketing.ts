import { Router, type Request } from 'express';
import { z } from 'zod';
import { ah, HttpError, toCamel } from '../http.js';
import { q } from '../db.js';
import { requireAuth } from '../security.js';

export const creatorTicketingRouter = Router();
creatorTicketingRouter.use(requireAuth);

type Role = 'owner' | 'manager' | 'viewer';

async function requireContestRole(req: Request, contestId: string, allowed: Role[]) {
  const result = await q(
    `SELECT role FROM contest_members
      WHERE contest_id = $1 AND user_id = $2 AND status = 'active'`,
    [contestId, req.user!.id],
  );
  const role = result.rows[0]?.role as Role | undefined;
  if (!role) throw new HttpError(404, 'Concours introuvable', 'not_found');
  if (!allowed.includes(role)) throw new HttpError(403, 'Droits insuffisants', 'forbidden');
  return role;
}

const ticketTypeShape = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).nullish(),
  priceXaf: z.number().int().min(1).max(100_000_000),
  capacity: z.number().int().min(1).max(1_000_000).nullish(),
  salesStartAt: z.coerce.date().nullish(),
  salesEndAt: z.coerce.date().nullish(),
};
const createSchema = z.object(ticketTypeShape).refine(
  (v) => !v.salesStartAt || !v.salesEndAt || v.salesEndAt > v.salesStartAt,
  { message: 'La fin des ventes doit être postérieure au début.', path: ['salesEndAt'] },
);
const patchSchema = z.object({
  name: ticketTypeShape.name.optional(),
  description: ticketTypeShape.description.optional(),
  priceXaf: ticketTypeShape.priceXaf.optional(),
  capacity: ticketTypeShape.capacity.optional(),
  salesStartAt: ticketTypeShape.salesStartAt.optional(),
  salesEndAt: ticketTypeShape.salesEndAt.optional(),
  isActive: z.boolean().optional(),
}).refine(
  (v) => !v.salesStartAt || !v.salesEndAt || v.salesEndAt > v.salesStartAt,
  { message: 'La fin des ventes doit être postérieure au début.', path: ['salesEndAt'] },
);

creatorTicketingRouter.get('/:contestId/ticket-types', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager', 'viewer']);
  const result = await q(
    `SELECT t.*,
      COALESCE((SELECT sum(i.quantity) FROM ticket_order_items i
        JOIN ticket_orders o ON o.id = i.order_id
        WHERE i.ticket_type_id = t.id
          AND (o.status IN ('pending','confirmed') OR (o.status = 'expired' AND o.expires_at > now() - interval '15 minutes'))
          AND (o.status = 'confirmed' OR o.expires_at > now() - interval '15 minutes')), 0)::bigint AS reserved_or_sold
      FROM ticket_types t WHERE t.contest_id = $1 ORDER BY t.created_at DESC`,
    [contestId],
  );
  res.json({ ticketTypes: result.rows.map((row) => toCamel(row)) });
}));

creatorTicketingRouter.post('/:contestId/ticket-types', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = createSchema.parse(req.body);
  const result = await q(
    `INSERT INTO ticket_types
      (contest_id, name, description, price_xaf, capacity, sales_start_at, sales_end_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [contestId, body.name, body.description ?? null, body.priceXaf, body.capacity ?? null,
      body.salesStartAt ?? null, body.salesEndAt ?? null],
  );
  res.status(201).json({ ticketType: toCamel(result.rows[0]) });
}));

creatorTicketingRouter.patch('/:contestId/ticket-types/:ticketTypeId', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  const ticketTypeId = req.params.ticketTypeId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = patchSchema.parse(req.body);
  if (Object.keys(body).length === 0) throw new HttpError(400, 'Aucune modification fournie', 'empty_patch');
  const columns: Record<string, string> = {
    name: 'name', description: 'description', priceXaf: 'price_xaf', capacity: 'capacity',
    salesStartAt: 'sales_start_at', salesEndAt: 'sales_end_at', isActive: 'is_active',
  };
  const values: unknown[] = [ticketTypeId, contestId];
  const assignments = Object.entries(body).map(([key, value]) => {
    values.push(value === undefined ? null : value);
    return `${columns[key]} = $${values.length}`;
  });
  const result = await q(
    `UPDATE ticket_types SET ${assignments.join(', ')}
      WHERE id = $1 AND contest_id = $2 RETURNING *`,
    values,
  );
  if (!result.rows[0]) throw new HttpError(404, 'Type de billet introuvable', 'not_found');
  res.json({ ticketType: toCamel(result.rows[0]) });
}));

creatorTicketingRouter.get('/:contestId/ticket-orders', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner']);
  const result = await q(
    `SELECT o.reference, o.buyer_name, o.buyer_phone_masked, o.status,
            o.subtotal_xaf, o.fee_xaf, o.total_xaf, o.commission_xaf,
            o.creator_net_xaf, o.created_at, o.confirmed_at,
            EXISTS (SELECT 1 FROM ticket_payments p WHERE p.order_id = o.id AND p.needs_refund) AS needs_refund,
            COALESCE(jsonb_agg(jsonb_build_object(
              'ticketType', tt.name, 'quantity', i.quantity, 'unitPriceXaf', i.unit_price_xaf
            )) FILTER (WHERE i.id IS NOT NULL), '[]'::jsonb) AS items
       FROM ticket_orders o
       LEFT JOIN ticket_order_items i ON i.order_id = o.id
       LEFT JOIN ticket_types tt ON tt.id = i.ticket_type_id
      WHERE o.contest_id = $1
      GROUP BY o.id ORDER BY o.created_at DESC LIMIT 500`,
    [contestId],
  );
  res.json({ orders: result.rows.map((row) => toCamel(row)) });
}));

creatorTicketingRouter.post('/:contestId/tickets/check-in', ah(async (req, res) => {
  const contestId = req.params.contestId as string;
  await requireContestRole(req, contestId, ['owner', 'manager']);
  const body = z.object({ qrToken: z.string().min(32).max(256) }).parse(req.body);
  // Vérifier l'appartenance AVANT de consommer le billet : un membre d'un concours
  // ne doit jamais pouvoir invalider le billet d'un autre organisateur.
  const belongs = (await q(
    `SELECT 1 FROM tickets t JOIN ticket_orders o ON o.id = t.order_id
      WHERE t.qr_token_hash = digest($1, 'sha256') AND o.contest_id = $2`,
    [body.qrToken, contestId],
  )).rows[0];
  if (!belongs) throw new HttpError(404, 'Billet introuvable pour cet événement', 'ticket_not_found');

  const result = await q(
    `SELECT check_in_ticket(digest($1, 'sha256'), $2) AS result`,
    [body.qrToken, req.user!.id],
  );
  const outcome = result.rows[0].result;
  if (outcome.status === 'invalid') throw new HttpError(404, 'Billet invalide', 'ticket_invalid');
  if (outcome.status === 'payment_not_confirmed') throw new HttpError(409, 'Paiement non confirmé', 'ticket_unpaid');
  if (outcome.status === 'already_used') throw new HttpError(409, 'Ce billet a déjà été utilisé', 'ticket_already_checked_in');
  if (outcome.status === 'invalidated') throw new HttpError(409, 'Ce billet est annulé', 'ticket_invalidated');
  res.json({ checkIn: outcome });
}));
