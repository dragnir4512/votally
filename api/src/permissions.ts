import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './http.js';
import { q } from './db.js';

/**
 * Rôles de l'équipe VOTALLY (users.staff_role, migration 029) et permissions associées.
 * La matrice est la seule source de vérité : l'interface la lit via GET /admin/me, mais chaque route
 * la vérifie elle-même (masquer un bouton n'est jamais une protection).
 */
export const STAFF_ROLES = ['super_admin', 'finance', 'moderator', 'support'] as const;
export type StaffRole = typeof STAFF_ROLES[number];

export const PERMISSIONS = [
  'overview.read', 'users.read', 'users.manage', 'staff.manage', 'events.read', 'events.moderate',
  'catalog.manage', 'finance.read', 'finance.manage', 'kyc.review', 'fraud.review',
  'disputes.read', 'disputes.manage', 'settings.read', 'settings.manage',
] as const;
export type Permission = typeof PERMISSIONS[number];

const ALL = new Set<Permission>(PERMISSIONS);
export const ROLE_PERMISSIONS: Record<StaffRole, ReadonlySet<Permission>> = {
  super_admin: ALL,
  finance: new Set<Permission>(['overview.read', 'events.read', 'finance.read', 'finance.manage', 'kyc.review', 'fraud.review',
    'disputes.read', 'disputes.manage', 'settings.read', 'users.read']),
  moderator: new Set<Permission>(['overview.read', 'events.read', 'events.moderate', 'fraud.review', 'users.read', 'settings.read']),
  support: new Set<Permission>(['overview.read', 'events.read', 'users.read', 'users.manage', 'disputes.read', 'disputes.manage', 'settings.read']),
};

export const can = (role: StaffRole | null | undefined, p: Permission) => !!role && ROLE_PERMISSIONS[role].has(p);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { staffRole?: StaffRole } }
}

/** Relit le rôle d'équipe en base (effet immédiat d'un changement) ; à placer après requireAdmin. */
export function requirePermission(p: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    q(`SELECT staff_role FROM users WHERE id = $1 AND role = 'admin' AND deleted_at IS NULL`, [req.user!.id])
      .then((r) => {
        const role = r.rows[0]?.staff_role as StaffRole | undefined;
        if (!can(role, p)) return next(new HttpError(403, 'Votre rôle ne permet pas cette action', 'forbidden'));
        req.staffRole = role;
        next();
      }).catch(next);
  };
}
