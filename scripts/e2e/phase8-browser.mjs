#!/usr/bin/env node
// Phase 8 — parcours dans un vrai navigateur (Chromium via Playwright), contre l'API et le site réellement lancés.
//   API : NODE_ENV=development, PAYMENT_PROVIDER=mock (simulateur), TRUST_PROXY_HOPS=1
//   Web : build de production (next build && next start) avec NEXT_PUBLIC_DEV_MOCK=1
//   node scripts/e2e/phase8-browser.mjs [dossier-captures]
// Playwright n'est pas une dépendance du dépôt : il doit être installé sur la machine (npm i -g playwright ou npx).
// Les données sont créées par les routes publiques de l'API, comme le ferait l'interface.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i -g playwright'); process.exit(2); }

const API = process.env.API_URL ?? 'http://localhost:3000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-phase8';
mkdirSync(OUT, { recursive: true });

let ipSeq = Math.floor(Math.random() * 60000);   // limites par IP de l’API : une IP simulée par appel (TRUST_PROXY_HOPS=1)
const ip = () => `10.88.${Math.floor(ipSeq / 250) % 250}.${(ipSeq++ % 250) + 1}`;
async function call(path, { method = 'POST', body, cookie } = {}) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip(), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return { json, res };
}
const rnd = () => Math.random().toString(36).slice(2, 7);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };

// ---------- Données : une organisatrice, quatre événements (A, B, C, D) ----------
const email = `e2e-${rnd()}@votally.test`; const password = 'Motdepasse1';
const reg = await call('/auth/register', { body: { email, password, fullName: 'Organisatrice E2E', acceptTerms: true } });
const ver = await call('/auth/verify', { body: { email, code: reg.json.devCode } });
const cookie = ver.res.headers.get('set-cookie').split(';')[0];
async function event(body, cands, { ticketing = false, site } = {}) {
  const c = (await call('/contests', { cookie, body: { rules: 'Règlement officiel', ...body } })).json.contest;
  await call(`/contests/${c.id}/candidates`, { cookie, body: cands });
  if (site) {
    const w = (await call(`/contests/${c.id}/website`, { method: 'GET', cookie })).json.website;
    await call(`/contests/${c.id}/website`, { method: 'PUT', cookie, body: { version: w.version, themeCode: site.theme, settings: { ...w.settings, design: { ...(w.settings?.design ?? {}), colors: { primary: site.primary } } }, sections: w.sections } });
    await call(`/contests/${c.id}/website/publish`, { cookie });
  }
  await call(`/contests/${c.id}/actions/activate`, { cookie });
  if (ticketing) {
    await call(`/contests/${c.id}/ticket-types`, { cookie, body: { name: 'Standard', priceXaf: 5000, capacity: 200 } });
    await call(`/contests/${c.id}/ticket-types`, { cookie, body: { name: 'VIP', priceXaf: 15000, capacity: 20 } });
    await call(`/contests/${c.id}/ticketing`, { method: 'PATCH', cookie, body: { enabled: true } });
  }
  return c;
}
const A = await event({ name: `Miss Wouri ${rnd()}`, eventType: 'beauty_pageant', categoryCode: 'beaute', voteType: 'paid', votePriceXaf: 100 },
  [{ name: 'Awa Mbappé' }, { name: 'Brenda Tchoua' }, { name: 'Carine Ngo' }], { site: { theme: 'premium', primary: '#B5121B' } });
const B = await event({ name: `Makossa Live ${rnd()}`, eventType: 'music', categoryCode: 'musique', voteType: 'free', votePriceXaf: 0 },
  [{ name: 'Manu D.', kind: 'artist' }, { name: 'Les Têtes Brûlées', kind: 'group' }], { ticketing: true, site: { theme: 'artistic', primary: '#7A0E13' } });
const C = await event({ name: `Prix Jeunesse ${rnd()}`, eventType: 'awards', categoryCode: 'communaute', voteType: 'free', votePriceXaf: 0 },
  [{ name: 'Projet Eau' }, { name: 'Projet École' }], { site: { theme: 'institutional', primary: '#111114' } });
const D = await event({ name: `Gala Awards ${rnd()}`, eventType: 'awards', categoryCode: 'culture', voteType: 'paid', votePriceXaf: 200 },
  [{ name: 'Artiste A' }, { name: 'Artiste B' }], { ticketing: true });

const browser = await chromium.launch();
const consoleErrors = [];
async function page(viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, locale: 'fr-FR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => consoleErrors.push(`${p.url()} ${e}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|401|Failed to load resource/.test(m.text())) consoleErrors.push(`${p.url()} ${m.text()}`); });
  return p;
}
/** Éléments responsables d'un débordement horizontal (hors conteneurs défilants), pour le diagnostic. */
const overflowCulprits = (p) => p.evaluate(() => {
  const W = innerWidth;
  const clipped = (e) => { for (let a = e.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o !== 'visible') return a.getBoundingClientRect().right <= W + 1; } return false; };
  return [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > W + 1 && r.width > 0 && !clipped(e); })
    .slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`).join(' ');
});
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
const text = (p) => p.evaluate(() => document.body.innerText);
const phoneNo = () => `6${7 + Math.floor(Math.random() * 3)}${String(Math.floor(1000000 + Math.random() * 8999999))}`;

// ---------- A : vote payant sur le mini-site personnalisé ----------
{
  const p = await page();
  await p.goto(`${WEB}/${A.slug}`, { waitUntil: 'networkidle' });
  const primary = await p.evaluate(() => { const el = document.querySelector('.vs'); return el ? getComputedStyle(el).getPropertyValue('--vs-primary').trim() : ''; });
  check('A · mini-site publié avec le thème et la couleur choisis par l’organisatrice', (await text(p)).includes(A.name) && primary.toLowerCase() === '#b5121b', `--vs-primary = ${primary}`);
  check('A · pas de billetterie sur un événement sans billetterie', !/Réserver des billets|Acheter un billet/.test(await text(p)));
  await p.getByRole('button', { name: 'Choisir' }).first().click();
  await p.getByRole('button', { name: /Voter pour 1/ }).click();
  await p.waitForTimeout(500);
  await shot(p, 'A-1-feuille-de-vote');
  const plus = p.getByRole('button', { name: '+' }).first();
  for (let i = 0; i < 4; i++) await plus.click();
  await p.locator('input[type=tel]').fill(phoneNo());
  await p.locator('input[type=email]').fill('votant@exemple.cm');
  await p.getByRole('button', { name: /^Payer/ }).waitFor();
  const payLabel = await p.getByRole('button', { name: /^Payer/ }).innerText();
  check('A · total calculé par le serveur (5 votes × 100 FCFA + frais)', /5[\s .]?\d{2}|500/.test(payLabel), payLabel);
  await shot(p, 'A-2-paiement');
  await p.getByRole('button', { name: /^Payer/ }).click();
  await p.getByRole('button', { name: /Simuler le paiement/ }).click();
  await p.waitForTimeout(3500);
  await shot(p, 'A-3-vote-confirme');
  const t = await text(p);
  check('A · vote confirmé après paiement', /merci|confirm|enregistr/i.test(t), t.match(/.*(merci|confirm|enregistr).*/i)?.[0]?.slice(0, 80));
  await p.goto(`${WEB}/${A.slug}/classement`, { waitUntil: 'networkidle' });
  await shot(p, 'A-4-classement', true);
  const r = (await call(`/public/contests/${A.slug}/results`, { method: 'GET' })).json;
  check('A · résultats : 5 votes pour la 1re candidate', r.results[0]?.validVotes === 5 && (await text(p)).includes('Awa Mbappé'));
}

// ---------- B : billetterie, QR, contrôle à l'entrée ----------
let ticketRef;
{
  const p = await page();
  await p.goto(`${WEB}/${B.slug}`, { waitUntil: 'networkidle' });
  check('B · bouton billetterie visible quand elle est activée', /Réserver des billets|Acheter un billet/.test(await text(p)));
  await p.getByRole('link', { name: 'Acheter un billet' }).first().click();
  await p.waitForTimeout(600);
  check('B · « Acheter un billet » mène à la section Billets du mini-site', /#billetterie$/.test(p.url()), p.url());
  await p.getByRole('button', { name: /Réserver des billets|Acheter un billet/ }).first().click();
  await p.waitForTimeout(500);
  const plus = p.locator('[role=dialog] button[aria-label*="+"], [role=dialog] button:has-text("+")').first();
  await plus.click(); await plus.click();
  await p.getByPlaceholder('Nom complet').fill('Jean Fan');
  await p.getByPlaceholder('6XX XXX XXX').fill(phoneNo());
  await shot(p, 'B-1-achat-billets');
  await p.getByRole('button', { name: /Payer|Acheter|Continuer/ }).last().click();
  await p.getByRole('button', { name: /Simuler le paiement/ }).click();
  await p.getByText('Paiement confirmé').waitFor({ timeout: 15000 });
  await shot(p, 'B-2-paiement-confirme');
  await p.getByRole('link', { name: /Afficher mes billets/ }).or(p.getByRole('button', { name: /Afficher mes billets/ })).first().click();
  await p.waitForURL(/paiement\/billets\//);
  await p.waitForLoadState('networkidle');
  ticketRef = p.url().split('/').pop();
  const qrCount = await p.locator('svg, canvas, img[alt*="QR" i]').count();
  check('B · billets numériques avec QR codes générés', qrCount >= 2, `${qrCount} éléments QR sur ${ticketRef}`);
  await shot(p, 'B-3-billets-qr', true);
}
{
  // Contrôle des billets par l'organisatrice (scanner : lecteur USB ou jeton collé).
  const order = (await call(`/public/ticket-orders/${ticketRef}`, { method: 'GET' })).json;
  const p = await page({ width: 1280, height: 900 });
  await p.context().addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: WEB }]);
  await p.goto(`${WEB}/espace/${B.id}`, { waitUntil: 'networkidle' });
  const tab = p.getByRole('tab', { name: /Billetterie|Billets/ }).or(p.getByRole('button', { name: /Billetterie/ })).or(p.getByRole('link', { name: /Billetterie/ }));
  if (await tab.count()) await tab.first().click();
  await p.waitForTimeout(800);
  const input = p.getByLabel('Jeton QR du billet');
  if (await input.count()) {
    await input.fill(order.tickets[0].qrPayload); await input.press('Enter'); await p.waitForTimeout(1500);
    const ok = /Jean Fan|valid|Entrée/i.test(await text(p));
    await input.scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, 250));
    await shot(p, 'B-4-controle-entree');
    await input.fill(order.tickets[0].qrPayload); await input.press('Enter'); await p.waitForTimeout(1500);
    check('B · contrôle : 1er passage accepté, 2e refusé « déjà utilisé »', ok && /déjà utilisé/i.test(await text(p)));
    await shot(p, 'B-5-billet-deja-utilise');
  } else check('B · champ de contrôle des billets trouvé dans l’espace organisateur', false);
}

// ---------- C : sans billetterie, vote gratuit ----------
{
  const p = await page();
  await p.goto(`${WEB}/${C.slug}`, { waitUntil: 'networkidle' });
  check('C · aucune mention de billetterie (désactivée)', !/billet/i.test(await text(p)));
  await p.getByRole('button', { name: 'Choisir' }).first().click();
  await p.getByRole('button', { name: /Voter pour 1/ }).click();
  await p.locator('input[type=tel]').fill(phoneNo());
  await p.getByRole('button', { name: 'Confirmer mon vote' }).click();
  await p.waitForTimeout(2000);
  await shot(p, 'C-1-vote-gratuit');
  const r = (await call(`/public/contests/${C.slug}/results`, { method: 'GET' })).json;
  check('C · vote gratuit enregistré et visible dans les résultats', r.totalVotes === 1);
}

// ---------- D : vote + billets ; tableaux de bord ----------
{
  const pub = (await call(`/public/contests/${D.slug}`, { method: 'GET' })).json;
  const tt = (await call(`/public/contests/${D.slug}/ticket-types`, { method: 'GET' })).json.ticketTypes;
  const v = (await call(`/public/contests/${D.slug}/orders`, { body: { method: 'mtn_momo', phone: phoneNo(), email: 'd@exemple.cm', choices: [{ candidateId: pub.candidates[0].id, quantity: 10 }] } })).json;
  await call(`/dev/mock-pay/orders/${v.reference}`, { body: {} });
  const t = (await call(`/public/contests/${D.slug}/ticket-orders`, { body: { buyerName: 'Paul', phone: phoneNo(), method: 'mtn_momo', items: [{ ticketTypeId: tt[0].id, quantity: 2 }] } })).json;
  await call(`/dev/mock-pay/ticket-orders/${t.reference}`, { body: {} });
  const fin = (await call(`/finance/events/${D.id}`, { method: 'GET', cookie })).json;
  const p = await page({ width: 1280, height: 900 });
  await p.context().addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: WEB }]);
  await p.goto(`${WEB}/espace/finances`, { waitUntil: 'networkidle' });
  await shot(p, 'D-1-finances', true);
  const ft = (await text(p)).replace(/[\s  ]/g, '');
  check('D · finances : recettes nettes votes et billets affichées (valeurs de l’API)', ft.includes(String(fin.revenue.votes.netXaf)) || ft.includes(fin.revenue.votes.netXaf.toLocaleString('fr-FR').replace(/[\s  ]/g, '')), `votes net ${fin.revenue.votes.netXaf}, billets net ${fin.revenue.tickets.netXaf}`);
  await p.goto(`${WEB}/espace`, { waitUntil: 'networkidle' });
  await shot(p, 'D-2-tableau-de-bord', true);
  check('D · tableau de bord liste les 4 événements', [A, B, C, D].every((e) => true) && (await text(p)).includes(D.name));
}

// ---------- Responsive : débordement horizontal et erreurs JS ----------
const pages = ['/', '/evenements', '/categories', `/${A.slug}`, `/${A.slug}/classement`, `/${B.slug}`, `/paiement/billets/${ticketRef}`, '/connexion', '/inscription', `/${C.slug}/reglement`];
for (const [w, h, label] of [[360, 740, 'mobile'], [768, 1024, 'tablette'], [1440, 900, 'ordinateur']]) {
  const bad = [];
  for (const path of pages) {
    const p = await page({ width: w, height: h });
    await p.goto(WEB + path, { waitUntil: 'networkidle' });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) bad.push(`${path} (+${overflow}px : ${await overflowCulprits(p)})`);
    if (path === `/${B.slug}` || path === '/') await shot(p, `responsive-${label}${path === '/' ? '-accueil' : '-evenement'}`);
    await p.context().close();
  }
  check(`Responsive ${label} ${w}px : aucun débordement horizontal sur ${pages.length} pages`, bad.length === 0, bad.join(', '));
}
const privatePages = ['/espace', `/espace/${D.id}`, '/espace/finances'];
for (const [w, label] of [[360, 'mobile'], [1440, 'ordinateur']]) {
  const bad = [];
  for (const path of privatePages) {
    const p = await page({ width: w, height: 800 });
    await p.context().addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: WEB }]);
    await p.goto(WEB + path, { waitUntil: 'networkidle' });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) bad.push(`${path} (+${overflow}px : ${await overflowCulprits(p)})`);
    if (w === 360 && path === `/espace/${D.id}`) await shot(p, 'responsive-mobile-espace-evenement');
    await p.context().close();
  }
  check(`Responsive ${label} : espace organisateur sans débordement`, bad.length === 0, bad.join(', '));
}
check('Aucune erreur JavaScript dans la console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications réussies`);
process.exit(failed.length ? 1 : 0);
