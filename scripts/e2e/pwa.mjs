#!/usr/bin/env node
// Application installable (PWA) dans un vrai navigateur, contre l'API et le site réellement lancés (mêmes réglages que
// phase8-browser.mjs : API en développement avec simulateur, site construit avec next build puis next start).
//   node scripts/e2e/pwa.mjs [dossier-captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const API = process.env.API_URL ?? 'http://localhost:3000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-pwa';
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
let seq = Math.floor(Math.random() * 60000);
async function call(path, { method = 'POST', body, cookie } = {}) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.99.${Math.floor(seq / 250) % 250}.${(seq++ % 250) + 1}`, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return { json, res };
}
const phone = () => `67${Math.floor(1000000 + Math.random() * 8999999)}`;
const rnd = Math.random().toString(36).slice(2, 7);

// ---------- Données : un vote gratuit avec billetterie, une commande de billets payée ----------
const email = `pwa-${rnd}@votally.test`;
const reg = await call('/auth/register', { body: { email, password: 'Motdepasse1', fullName: 'Organisatrice PWA', acceptTerms: true } });
const cookie = (await call('/auth/verify', { body: { email, code: reg.json.devCode } })).res.headers.get('set-cookie').split(';')[0];
const ev = (await call('/contests', { cookie, body: { name: `Miss PWA ${rnd}`, rules: 'Règlement', eventType: 'beauty_pageant', categoryCode: 'beaute', voteType: 'free', votePriceXaf: 0 } })).json.contest;
await call(`/contests/${ev.id}/candidates`, { cookie, body: [{ name: 'Awa Mbappé' }, { name: 'Brenda Tchoua' }] });
await call(`/contests/${ev.id}/actions/activate`, { cookie });
await call(`/contests/${ev.id}/ticket-types`, { cookie, body: { name: 'Standard', priceXaf: 5000, capacity: 50 } });
await call(`/contests/${ev.id}/ticketing`, { method: 'PATCH', cookie, body: { enabled: true } });
const type = (await call(`/public/contests/${ev.slug}/ticket-types`, { method: 'GET' })).json.ticketTypes[0];
const order = (await call(`/public/contests/${ev.slug}/ticket-orders`, { body: { buyerName: 'Jean Fan', phone: phone(), method: 'mtn_momo', items: [{ ticketTypeId: type.id, quantity: 1 }] } })).json;
await call(`/dev/mock-pay/ticket-orders/${order.reference}`, { body: {} });

const browser = await chromium.launch();
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url()} ${e}`)); return p; };
const text = (p) => p.evaluate(() => document.body.innerText);
const OFFLINE = /Vous êtes hors connexion/;

const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'fr-FR' });
await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: WEB }]);
const p = watch(await ctx.newPage());

// ---------- Installation ----------
await p.goto(WEB, { waitUntil: 'networkidle' });
await p.evaluate(() => navigator.serviceWorker.ready);
const cdp = await ctx.newCDPSession(p);
const { errors: manifestErrors, data } = await cdp.send('Page.getAppManifest');
check('Manifeste lu par Chrome sans erreur', manifestErrors.length === 0 && JSON.parse(data).short_name === 'VOTALLY', JSON.stringify(manifestErrors));
const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
const blocking = installabilityErrors.filter((e) => e.errorId !== 'in-incognito');   // Playwright navigue toujours en privé
check('Chrome juge le site installable', blocking.length === 0, JSON.stringify(blocking));
await p.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.__asked = true; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); dispatchEvent(e); });
await p.locator('.vt-header-mobile summary').click();
await p.screenshot({ path: `${OUT}/01-menu-installer.png` });
await p.locator('.vt-header-mobile .pwa-install').click();
check('Le bouton « Installer l’application » ouvre la demande du navigateur', await p.evaluate(() => window.__asked === true));

// ---------- Vote avec le service worker actif, puis rien de gardé sur le téléphone ----------
await p.goto(`${WEB}/${ev.slug}`, { waitUntil: 'networkidle' });
check('Les pages passent bien par le service worker', await p.evaluate(() => !!navigator.serviceWorker.controller));
await p.getByRole('button', { name: /^(Choisir|Voter)/ }).first().click();
const go = p.getByRole('button', { name: /Voter pour 1/ });
if (await go.count()) await go.click();
await p.locator('input[type=tel]').fill(phone());
await p.getByRole('button', { name: 'Confirmer mon vote' }).click();
await p.waitForTimeout(1500);
const votes = async () => (await call(`/public/contests/${ev.slug}/results`, { method: 'GET' })).json.totalVotes;
check('Un vote est enregistré normalement', (await votes()) === 1);
for (const path of [`/${ev.slug}/classement`, `/paiement/billets/${order.reference}`, `/espace/${ev.id}`, '/espace/finances']) await p.goto(WEB + path, { waitUntil: 'networkidle' });
const cached = await p.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname); return out; });
check('Seule la page hors connexion est gardée sur le téléphone', cached.join() === '/offline.html', cached.join(', '));

// ---------- Hors connexion ----------
await p.goto(`${WEB}/${ev.slug}/classement`, { waitUntil: 'networkidle' });
await ctx.setOffline(true);
await p.locator('.pwa-offline').waitFor({ timeout: 5000 });
await p.screenshot({ path: `${OUT}/02-bandeau-hors-connexion.png` });
check('Page déjà ouverte : un bandeau prévient que les résultats peuvent dater', /plus être à jour/.test(await text(p)));
const leaks = [];
for (const path of ['/', '/evenements', `/${ev.slug}`, `/${ev.slug}/classement`, `/paiement/billets/${order.reference}`, `/espace/${ev.id}`, '/espace/finances']) {
  await p.goto(WEB + path).catch(() => undefined);
  const t = await text(p);
  if (!OFFLINE.test(t) || /Awa|Jean Fan|FCFA/.test(t)) leaks.push(path);
}
check('Hors connexion : page claire partout, aucun ancien vote, billet ou montant affiché', leaks.length === 0, leaks.join(', '));
check('API injoignable hors connexion (aucune réponse gardée)', await p.evaluate((s) => fetch(`/api/public/contests/${s}/results`).then(() => false, () => true), ev.slug));

// Un autre votant vote pendant la coupure : au retour du réseau, le résultat doit être le nouveau.
await p.goto(`${WEB}/${ev.slug}/classement`).catch(() => undefined);
await p.screenshot({ path: `${OUT}/03-page-hors-connexion.png` });
const cands = (await call(`/public/contests/${ev.slug}`, { method: 'GET' })).json.candidates;
await call(`/public/contests/${ev.slug}/votes/free`, { body: { phone: phone(), choices: [{ candidateId: cands[1].id, quantity: 1 }] } });
await ctx.setOffline(false);
await p.getByText(/^votes validés$/i).first().waitFor({ timeout: 15000 });
await p.waitForLoadState('networkidle');
check('Au retour du réseau, la page se recharge seule avec les résultats à jour', (await votes()) === 2 && /\n2\nvotes validés/i.test(await text(p)));
await ctx.close();

// ---------- iPhone (moteur Chromium, identité iPhone) ----------
const ios = await browser.newContext({ ...devices['iPhone 14'], locale: 'fr-FR' });
const q = watch(await ios.newPage());
await q.goto(WEB, { waitUntil: 'networkidle' });
await q.locator('.vt-footer .pwa-install').click();
await q.screenshot({ path: `${OUT}/04-aide-iphone.png` });
check('iPhone : le bouton explique l’installation à la main', /Sur l’écran d’accueil/.test(await q.locator('dialog[open]').innerText()));
check('iPhone : icône d’écran d’accueil déclarée', (await q.locator('link[rel="apple-touch-icon"]').getAttribute('href')) === '/icons/apple-touch-icon.png');
await ios.close();

// ---------- Mini-site sur son sous-domaine ----------
if (process.env.NEXT_PUBLIC_SUBDOMAINS !== '0') {
  const sub = await browser.newContext({ ...devices['Pixel 7'], locale: 'fr-FR' });
  const m = watch(await sub.newPage());
  const { host } = new URL(WEB);
  await m.goto(`http://${ev.slug}.${host}/`, { waitUntil: 'networkidle' });
  const regs = await m.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
  check('Mini-site sur son sous-domaine : s’affiche, sans installer l’application', (await text(m)).includes(ev.name) && regs === 0);
  await sub.close();
}
const small = await browser.newPage({ viewport: { width: 360, height: 740 } });
await small.goto(WEB, { waitUntil: 'networkidle' });
check('Écran de démarrage : rien n’est coupé sur un petit téléphone', await small.evaluate(() => ['.vh-hero-copy', '.vh-search', '.vh-search button', '.vh-visual'].every((s) => document.querySelector(s).getBoundingClientRect().right <= innerWidth)));
check('Aucune erreur JavaScript', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications réussies`);
process.exit(ok === results.length ? 0 : 1);
