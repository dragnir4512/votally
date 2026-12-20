/**
 * Parcours navigateur — audit du 20/12 (points 5 et 8, migration 041) :
 *  - événement avec vote : votes en pause, la billetterie reste ouverte sur la page publique ;
 *  - l'organisatrice annule l'événement depuis son espace (raison obligatoire, confirmation) ;
 *  - page publique « Événement annulé », vente fermée ; page du billet : remboursement annoncé.
 * Usage : node scripts/e2e/audit-annulation.mjs <dossier de captures>
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const API = process.env.API_URL ?? 'http://localhost:3000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-audit-annulation';
mkdirSync(OUT, { recursive: true });

let ipSeq = Math.floor(Math.random() * 60000);
const ip = () => `10.77.${Math.floor(ipSeq / 250) % 250}.${(ipSeq++ % 250) + 1}`;
async function call(path, { method = 'POST', body, cookie } = {}) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip(), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return { json, res };
}
const rnd = Math.random().toString(36).slice(2, 7);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const phoneNo = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;

const email = `annulation.${rnd}@votally.test`;
const reg = await call('/auth/register', { body: { email, password: 'Motdepasse2026', fullName: 'Organisatrice Annulation', acceptTerms: true } });
const ver = await call('/auth/verify', { body: { email, code: reg.json.devCode } });
const cookie = ver.res.headers.get('set-cookie').split(';')[0];

const c = (await call('/contests', { cookie, body: { name: `Gala des Étoiles ${rnd}`, rules: 'Règlement officiel', voteType: 'free', votePriceXaf: 0 } })).json.contest;
await call(`/contests/${c.id}/candidates`, { cookie, body: [{ name: 'Aïcha' }, { name: 'Brenda' }] });
const type = (await call(`/contests/${c.id}/ticket-types`, { cookie, body: { name: 'Standard', priceXaf: 5000 } })).json.ticketType;
await call(`/contests/${c.id}/ticketing`, { method: 'PATCH', cookie, body: { enabled: true } });
await call(`/contests/${c.id}/actions/activate`, { cookie });
const order = (await call(`/public/contests/${c.slug}/ticket-orders`, { body: { buyerName: 'Awa Acheteuse', phone: phoneNo(), method: 'mtn_momo', items: [{ ticketTypeId: type.id, quantity: 1 }] } })).json;
await call(`/dev/mock-pay/ticket-orders/${order.reference}`, { body: {} });

const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: WEB }]);
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`${p.url()} ${e}`));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|401|404|409|Failed to load resource/.test(m.text())) errors.push(`${p.url()} ${m.text()}`); });
let n = 0;
const shot = (name, full = false) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full });
const text = () => p.evaluate(() => document.body.innerText);

try {
  // Point 5 : votes en pause, billets toujours en vente.
  await p.goto(`${WEB}/espace/${c.id}`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Mettre les votes en pause' }).click();
  const dlg = p.getByRole('alertdialog');
  check('Pause · la confirmation précise que la vente de billets continue', /La vente de billets continue/.test(await dlg.innerText()));
  await dlg.getByRole('button', { name: 'Suspendre' }).click();
  await p.getByRole('button', { name: 'Reprendre' }).waitFor();
  await p.goto(`${WEB}/${c.slug}`, { waitUntil: 'networkidle' });
  check('Pause · bouton « Réserver des billets » toujours présent sur la page publique', await p.getByRole('button', { name: 'Réserver des billets' }).count() > 0);
  await shot('public-votes-en-pause');

  // Point 8 : annulation depuis l'espace organisateur.
  await p.goto(`${WEB}/espace/${c.id}`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Annuler l’événement' }).click();
  await p.getByLabel(/Raison de l’annulation/).fill('Salle indisponible');
  await p.getByRole('heading', { name: 'Cycle de vie de l’événement' }).scrollIntoViewIfNeeded();
  await shot('annulation-formulaire');
  await p.getByRole('button', { name: 'Confirmer l’annulation' }).click();
  const dlg2 = p.getByRole('alertdialog');
  check('Annulation · confirmation qui annonce les remboursements', /remboursé/.test(await dlg2.innerText()));
  await dlg2.getByRole('button', { name: 'Annuler l’événement' }).click();
  await p.locator('.vk-banner.is-danger').waitFor({ timeout: 10000 });
  const banner = await p.locator('.vk-banner.is-danger').innerText();
  check('Annulation · bandeau « Événement annulé » avec la raison', /Événement annulé/.test(banner) && /Salle indisponible/.test(banner), banner.replace(/\s+/g, ' ').slice(0, 160));
  check('Annulation · 1 commande à rembourser annoncée', /1 commande\(s\) de billets seront remboursées/.test(banner));
  await shot('annulation-faite');

  await p.goto(`${WEB}/${c.slug}`, { waitUntil: 'networkidle' });
  check('Public · plus de bouton « Réserver des billets »', await p.getByRole('button', { name: 'Réserver des billets' }).count() === 0);
  await shot('public-annule');

  await p.goto(`${WEB}/paiement/billets/${order.reference}`, { waitUntil: 'networkidle' });
  const t = await text();
  check('Billet · « Événement annulé » et remboursement annoncé', /Événement annulé/.test(t) && /remboursée/.test(t));
  await shot('billet-annule');
} catch (e) {
  check('Parcours sans erreur', false, String(e).slice(0, 300));
  await shot('erreur', true).catch(() => {});
}
check('Aucune erreur JavaScript dans les pages', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const ok = results.filter((r) => r.ok).length;
console.log(`\n${ok}/${results.length} contrôles réussis`);
process.exit(ok === results.length ? 0 : 1);
