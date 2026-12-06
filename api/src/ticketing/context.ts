import { q } from '../db.js';
import { storage, isValidKey } from '../storage.js';
import type { TicketPdfBrand } from '../ticket-pdf.js';
import { readTicketSettings, resolveEventInfo, resolveTicketLook, type TicketSettings } from './look.js';

/**
 * Tout ce qu'il faut pour habiller les billets d'un événement : identité du mini-site (publiée, sinon brouillon),
 * logo du concours, lieu saisi à la création et réglages de billetterie. Lecture seule.
 */
export async function loadTicketContext(contestId: string, override?: TicketSettings) {
  const row = (await q(
    `SELECT c.name, c.slug, c.event_type, c.category_code, c.site_content, c.theme->>'logoKey' AS contest_logo, c.ticket_settings,
            COALESCE(w.published_theme_code, w.theme_code) AS theme_code,
            COALESCE(w.published_settings, w.settings) AS site_settings
       FROM contests c LEFT JOIN event_websites w ON w.contest_id = c.id
      WHERE c.id = $1`, [contestId])).rows[0];
  if (!row) return null;
  const settings = override ?? readTicketSettings(row.ticket_settings);
  const site = (row.site_settings ?? {}) as { design?: { colors?: Record<string, unknown>; fonts?: { heading?: string; body?: string } }; identity?: { logoKey?: string | null } };
  const look = resolveTicketLook({
    themeCode: row.theme_code, ownDesign: site.design ?? null,
    siteLogoKey: site.identity?.logoKey ?? null, contestLogoKey: row.contest_logo ?? null,
    eventType: row.event_type, category: row.category_code,
  }, settings);
  const event = resolveEventInfo(row.site_content, settings);
  return {
    contest: { name: row.name as string, slug: row.slug as string },
    settings, look, event,
    /** Valeurs reprises automatiquement (affichées comme suggestions dans les réglages). */
    inherited: { venue: (row.site_content?.location as string | undefined) ?? null, siteLogoKey: site.identity?.logoKey ?? row.contest_logo ?? null },
  };
}

/** Lit les images publiques du billet ; une image absente ou illisible est simplement ignorée. */
async function readImage(key: string | null): Promise<Buffer | null> {
  if (!key || !isValidKey(key)) return null;
  const meta = (await q(`SELECT 1 FROM uploads WHERE key = $1 AND visibility = 'public'`, [key])).rows[0];
  if (!meta) return null;
  try { return await storage.get(key); } catch { return null; }
}

export async function ticketBrand(ctx: NonNullable<Awaited<ReturnType<typeof loadTicketContext>>>, specimen = false): Promise<TicketPdfBrand> {
  const [logo, background, art] = await Promise.all([readImage(ctx.look.logoKey), readImage(ctx.look.backgroundImageKey), readImage(ctx.look.artImageKey)]);
  return { look: ctx.look, event: ctx.event, images: { logo, background, art }, specimen };
}
