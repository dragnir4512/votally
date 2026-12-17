#!/usr/bin/env node
// Parcours « billetterie seule » dans un vrai navigateur, uniquement par l'interface :
// inscription → création (format billetterie seule, date, lieu) → offres de billets → ouverture de la billetterie →
// publication → page publique (aucun vote) → achat (paiement simulé) → billets QR → contrôle à l'entrée →
// découverte (filtre « Billetterie ») → indicateurs de l'organisatrice.
//   API (NODE_ENV=development, PAYMENT_PROVIDER=mock) + site (NEXT_PUBLIC_DEV_MOCK=1) lancés.
//   node scripts/e2e/billetterie-seule.mjs [dossier-captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i -g playwright'); process.exit(2); }

const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const API = process.env.API_URL ?? 'http://localhost:3000';
const OUT = process.argv[2] ?? 'captures-billetterie-seule';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const rnd = Math.random().toString(36).slice(2, 7);
const eventName = `Concert Live ${rnd}`;
const day = new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10);
const phoneNo = () => `6${String(Math.floor(70000000 + Math.random() * 9999999))}`;
let n = 0;
const browser = await chromium.launch();
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url()} ${e}`)); p.on('console', (m) => { if (m.type() === 'error' && !/401|404|Failed to load resource/.test(m.text())) errors.push(`${p.url()} ${m.text()}`); }); };
const shot = async (p, name, full = false) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full });
const text = (p) => p.evaluate(() => document.body.innerText);
let broken = false;
const step = async (label, p, fn) => {
  if (broken) { check(label, false, 'non exécuté (étape précédente en échec)'); return; }
  try { await fn(); } catch (e) {
    broken = true;
    check(label, false, String(e).split('\n')[0]);
    console.log(`   ↳ ${p.url()} ${(await p.locator('p.error').allInnerTexts().catch(() => [])).join(' | ')}`);
    await shot(p, 'echec').catch(() => {});
  }
};

const org = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const p = await org.newPage(); watch(p);
let contestId = ''; let slug = ''; let ticketRef = '';

await step('Inscription', p, async () => {
  await p.goto(`${WEB}/inscription`, { waitUntil: 'load' });
  await p.getByLabel('Nom complet').fill('Dorcas Billetterie');
  await p.getByLabel('Email').fill(`billetterie.${rnd}@votally.test`);
  await p.getByLabel('Mot de passe', { exact: true }).fill('Motdepasse2026');
  await p.locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Recevoir mon code' }).click();
  await p.locator('.devhint').waitFor();
  const code = (await p.locator('.devhint').last().innerText()).match(/\d{6}/)[0];
  await p.getByLabel('Code de vérification').fill(code);
  await p.getByRole('button', { name: 'Valider' }).click();
  await p.waitForURL(/\/espace\/bienvenue/, { timeout: 15000 });
  check('Inscription', true);
});

await step('Création : format et type', p, async () => {
  await p.goto(`${WEB}/espace/nouveau`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Billetterie seule/ }).click();
  await p.getByRole('button', { name: /Spectacle, concert ou soirée/ }).waitFor();
  const t = await text(p);
  check('Création · billetterie seule : types sans vote proposés, « Élection » absente', !/Élection \/ compétition/.test(t) && /Conférence, salon ou formation/.test(t));
  await p.getByRole('button', { name: /Spectacle, concert ou soirée/ }).click();
  await shot(p, 'creation-format');
  await p.getByRole('button', { name: 'Continuer' }).click();
});

await step('Création : date, lieu, présentation', p, async () => {
  await p.getByLabel(/Nom de l’événement/).fill(eventName);
  await p.getByLabel(/^Organisateur/).fill('Live Douala Productions');
  await p.getByLabel(/^Date de l’événement/).fill(day);
  await p.getByLabel(/^Début/).fill('20:00');
  await p.getByLabel(/^Ouverture des portes/).fill('19:00');
  await p.getByLabel(/^Lieu/).fill('Palais polyvalent des sports');
  await p.getByLabel(/^Ville/).fill('Yaoundé');
  await p.getByLabel(/^Infos pratiques/).fill('Parking gratuit. Accès PMR par l’entrée B.');
  await p.getByLabel(/^Slogan/).fill('Une nuit de musique live');
  await p.getByLabel(/^Description/).fill('Trois heures de concert avec orchestre et invités surprises.');
  const t = await text(p);
  check('Création · aucun réglage de vote dans le formulaire', !/Type de vote|Prix d'un vote|Candidats par vote/.test(t));
  await shot(p, 'creation-informations', true);
  await p.getByRole('button', { name: /Enregistrer en brouillon et créer les billets/ }).click();
  await p.getByRole('heading', { name: 'Créez vos billets' }).waitFor({ timeout: 10000 });
});

await step('Création : offres de billets', p, async () => {
  const add = async (name, price, qty) => {
    await p.getByLabel(/Nom de l’offre/).fill(name);
    await p.getByLabel(/Prix \(FCFA\)/).fill(String(price));
    await p.getByLabel(/^Quantité/).fill(String(qty));
    await p.getByRole('button', { name: 'Ajouter cette offre' }).click();
    await p.getByRole('list', { name: 'Offres créées' }).getByText(name).waitFor();
  };
  await add('Standard', 5000, 300);
  await add('VIP', 15000, 40);
  await shot(p, 'creation-billets');
  await p.getByRole('button', { name: 'Garder en brouillon' }).click();
  await p.waitForURL(/\/espace\/[0-9a-f-]{36}$/, { timeout: 10000 });
  contestId = p.url().split('/').pop();
  check('Création · billetterie ouverte, arrivée sur la gestion de l’événement', !!contestId);
});

await step('Gestion : rubriques et publication', p, async () => {
  await p.getByRole('button', { name: /Publier l’événement/ }).waitFor();
  const nav = await p.locator('.contest-sidebar').innerText();
  check('Gestion · aucune rubrique Votes / Résultats / Candidats', !/Votes|Résultats|Candidats|Participants/.test(nav), nav.replace(/\s+/g, ' ').slice(0, 160));
  const t = await text(p);
  check('Gestion · conditions de publication remplies (offre active, billetterie ouverte)', /Au moins une offre de billet active \(2 actuellement\)/.test(t) && /Billetterie ouverte/.test(t));
  await shot(p, 'gestion-brouillon');
  await p.getByRole('button', { name: /Publier l’événement/ }).click();
  await p.getByText('Adresse publique').waitFor({ timeout: 10000 });
  slug = (await p.locator('.contest-linkrow input').last().inputValue()).split('/').pop();
  await shot(p, 'gestion-publie');
  check('Gestion · événement publié', !!slug, slug);
});

const buyer = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const b = await buyer.newPage(); watch(b);
await step('Page publique', b, async () => {
  await b.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await b.getByRole('button', { name: 'Choisir' }).first().waitFor();
  const t = await text(b);
  check('Public · billets, date et lieu affichés', /Standard/.test(t) && /VIP/.test(t) && /Palais polyvalent des sports/.test(t) && /20h00/.test(t));
  check('Public · aucun vote, candidat ni classement', !/Voter|Classement|Candidat|Prix du vote/.test(t));
  await shot(b, 'public-ordinateur');
  await b.locator('#billets').scrollIntoViewIfNeeded();
  await shot(b, 'public-offres');
  const r = await b.goto(`${WEB}/${slug}/classement`);
  check('Public · /classement répond 404 (pas de page morte)', r?.status() === 404, String(r?.status()));
  await b.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
});

await step('Achat', b, async () => {
  await b.getByRole('button', { name: 'Choisir' }).first().click();
  await b.locator('[role=dialog]').waitFor();
  await b.getByPlaceholder('Nom complet').fill('Awa Fan');
  await b.getByPlaceholder('6XX XXX XXX').fill(phoneNo());
  await b.waitForTimeout(600);
  const dlg = await b.locator('[role=dialog]').innerText();
  check('Achat · offre choisie déjà ajoutée au panier', /Standard/.test(dlg) && /5\s?000/.test(dlg));
  await shot(b, 'achat');
  await b.getByRole('button', { name: /Payer|Acheter|Continuer/ }).last().click();
  await b.getByRole('button', { name: /Simuler le paiement/ }).click();
  await b.getByText('Paiement confirmé').waitFor({ timeout: 15000 });
  await shot(b, 'achat-confirme');
  await b.getByRole('link', { name: /Afficher mes billets/ }).or(b.getByRole('button', { name: /Afficher mes billets/ })).first().click();
  await b.waitForURL(/paiement\/billets\//);
  await b.waitForLoadState('networkidle');
  ticketRef = b.url().split('/').pop();
  await shot(b, 'billet-qr', true);
  check('Achat · billet numérique émis', !!ticketRef, ticketRef);
});

await step('Contrôle à l’entrée', p, async () => {
  const order = await (await fetch(`${API}/public/ticket-orders/${ticketRef}`)).json();
  await p.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'networkidle' });
  await p.locator('.contest-sidebar').getByRole('button', { name: /Billetterie/ }).click();
  const input = p.getByLabel('Jeton QR du billet');
  await input.waitFor();
  await input.fill(order.tickets[0].qrPayload); await input.press('Enter'); await p.waitForTimeout(1500);
  const ok = /Awa Fan/.test(await text(p));
  await input.scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, 250));
  await shot(p, 'controle-entree');
  await input.fill(order.tickets[0].qrPayload); await input.press('Enter'); await p.waitForTimeout(1500);
  check('Entrée · 1er passage accepté, 2e refusé « déjà utilisé »', ok && /déjà utilisé/i.test(await text(p)));
});

await step('Indicateurs', p, async () => {
  await p.locator('.contest-sidebar').getByRole('button', { name: /Vue d’ensemble/ }).click();
  await p.getByText('Recettes des billets').waitFor({ timeout: 10000 });
  const t = await text(p);
  check('Gestion · indicateurs billetterie (1 vendu, 1 entrée) et recettes nettes 4 750 FCFA', /Billets vendus\s*1/.test(t) && /Entrées contrôlées\s*1/.test(t) && /4[\s  ]?750/.test(t));
  await shot(p, 'gestion-indicateurs', true);
  await p.goto(`${WEB}/espace`, { waitUntil: 'networkidle' });
  await shot(p, 'mes-evenements');
});

await step('Découverte', b, async () => {
  await b.goto(`${WEB}/evenements?format=billetterie&q=${encodeURIComponent(eventName)}`, { waitUntil: 'networkidle' });
  const t = await text(b);
  check('Découverte · filtre « Billetterie » : carte avec date, lieu et prix', new RegExp(eventName).test(t) && /Billets en vente/.test(t) && /Dès 5[\s  ]?000/.test(t));
  await shot(b, 'decouverte-billetterie');
  await b.goto(`${WEB}/evenements?format=votes&q=${encodeURIComponent(eventName)}`, { waitUntil: 'networkidle' });
  check('Découverte · absent du filtre « Avec vote »', !new RegExp(eventName).test(await text(b)));
});

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR', deviceScaleFactor: 3 });
const m = await mobile.newPage(); watch(m);
await step('Mobile', m, async () => {
  await m.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await m.getByRole('button', { name: 'Choisir' }).first().waitFor();
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('Mobile · page publique sans débordement horizontal', !overflow);
  await shot(m, 'public-mobile', true);
});

check('Aucune erreur JavaScript dans les pages', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} contrôles réussis`);
process.exit(failed.length ? 1 : 0);
