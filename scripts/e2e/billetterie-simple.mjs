#!/usr/bin/env node
// Billetterie simplifiée, dans un vrai navigateur et uniquement par l'interface :
// inscription → création (image de l'événement, date, lieu) → billets → « Publier et vendre les billets »
// → l'événement apparaît aussitôt sur l'accueil (« Billets en vente ») et dans la rubrique Billetterie
// → page standard (sans mini-site) → achat sur mobile via la barre « Réserver » (sans compte)
// → gestion : mini-site rangé en option.
//   API (NODE_ENV=development, PAYMENT_PROVIDER=mock) + site (NEXT_PUBLIC_DEV_MOCK=1) lancés.
//   node scripts/e2e/billetterie-simple.mjs [dossier-captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i -g playwright'); process.exit(2); }

const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-billetterie-simple';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const rnd = Math.random().toString(36).slice(2, 7);
const eventName = `Nuit du Makossa ${rnd}`;
const day = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);   // très proche : en tête de « Billets en vente »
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

// Affiche de test fabriquée par le navigateur lui-même (aucun fichier à fournir).
const poster = join(OUT, 'affiche-test.png');
{
  const pg = await browser.newPage({ viewport: { width: 1600, height: 600 } });
  await pg.setContent(`<body style="margin:0;width:1600px;height:600px;background:linear-gradient(120deg,#2b0a3d,#d71920);font-family:sans-serif;color:#fff;display:flex;align-items:center;padding-left:90px;box-sizing:border-box">
    <div><div style="font-size:120px;font-weight:800">NUIT DU MAKOSSA</div><div style="font-size:52px;color:#ffe9b0">Live · Yaoundé</div></div>
    <div style="position:absolute;right:160px;top:90px;width:420px;height:420px;border-radius:50%;background:#ffb300;opacity:.85"></div></body>`);
  await pg.screenshot({ path: poster });
  await pg.close();
}

const org = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const p = await org.newPage(); watch(p);
let contestId = ''; let slug = '';

await step('Inscription', p, async () => {
  await p.goto(`${WEB}/inscription`, { waitUntil: 'load' });
  await p.getByLabel('Nom complet').fill('Organisatrice Makossa');
  await p.getByLabel('Email').fill(`simple.${rnd}@votally.test`);
  await p.getByLabel('Mot de passe', { exact: true }).fill('Motdepasse2026');
  await p.locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Recevoir mon code' }).click();
  await p.locator('.devhint').waitFor();
  const code = (await p.locator('.devhint').last().innerText()).match(/\d{6}/)[0];
  await p.getByLabel('Code de vérification').fill(code);
  await p.getByRole('button', { name: 'Valider' }).click();
  await p.waitForURL(/\/espace\/bienvenue/, { timeout: 15000 });
});

await step('Création : image, date et lieu', p, async () => {
  await p.goto(`${WEB}/espace/nouveau`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Billetterie seule/ }).click();
  await p.getByRole('button', { name: /Spectacle, concert ou soirée/ }).click();
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByLabel(/Nom de l’événement/).fill(eventName);
  await p.getByLabel(/^Organisateur/).fill('Makossa Productions');
  await p.locator('input[type=file]').setInputFiles(poster);
  await p.getByAltText('Aperçu de l’image de l’événement').waitFor();
  check('Création · aperçu de l’image avant l’enregistrement', true);
  await p.getByLabel(/^Date de l’événement/).fill(day);
  await p.getByLabel(/^Début/).fill('21:00');
  await p.getByLabel(/^Lieu/).fill('Cabaret Le Bunker');
  await p.getByLabel(/^Ville/).fill('Yaoundé');
  await p.getByLabel(/^Description/).fill('Une nuit de makossa live avec les plus grandes voix.');
  await p.getByRole('heading', { name: 'Image de l’événement' }).scrollIntoViewIfNeeded();
  await shot(p, 'creation-image');
  await p.getByRole('button', { name: /Enregistrer en brouillon et créer les billets/ }).click();
  await p.getByRole('heading', { name: 'Créez vos billets' }).waitFor({ timeout: 15000 });
});

await step('Création : billets et publication directe', p, async () => {
  await p.getByLabel(/Nom de l’offre/).fill('Standard');
  await p.getByLabel(/Prix \(FCFA\)/).fill('3000');
  await p.getByRole('button', { name: 'Ajouter cette offre' }).click();
  await p.getByRole('list', { name: 'Offres créées' }).getByText('Standard').waitFor();
  await shot(p, 'creation-publier');
  await p.getByRole('button', { name: 'Publier et vendre les billets' }).click();
  await p.waitForURL(/\/espace\/[0-9a-f-]{36}$/, { timeout: 15000 });
  contestId = p.url().split('/').pop();
  await p.getByText('Adresse publique').waitFor({ timeout: 10000 });
  slug = (await p.locator('.contest-linkrow input').last().inputValue()).split('/').pop();
  check('Création · publié dès la fin de la création (sans passer par la gestion)', !!slug, slug);
  const hero = await p.locator('.contest-hero').innerText();
  check('Gestion · plus de bouton « Éditer le mini-site » en tête (aucun mini-site publié)', !/Éditer le mini-site/.test(hero));
  const nav = await p.locator('.contest-sidebar').innerText();
  check('Gestion · rubrique « Mini-site (option) » en fin de liste', /Mini-site \(option\)\s*Page personnalisée, facultative\s*›?\s*Paramètres/.test(nav.replace(/\s+/g, ' ')) || /Mini-site \(option\)[\s\S]*Paramètres/.test(nav));
  await shot(p, 'gestion-publie');
  await p.locator('.contest-sidebar').getByRole('button', { name: /Mini-site/ }).click();
  await p.getByText(/Tu n’as rien à faire ici/).waitFor();
  await shot(p, 'gestion-mini-site-option');
});

const visitor = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const v = await visitor.newPage(); watch(v);
await step('Accueil', v, async () => {
  // L'accueil est mis en cache 30 s (revalidate) : on attend que l'événement publié y apparaisse.
  let found = false;
  for (let i = 0; i < 10 && !found; i++) {
    await v.goto(`${WEB}/`, { waitUntil: 'load' });
    found = await v.locator('#billets').getByText(eventName).isVisible().catch(() => false);
    if (!found) await v.waitForTimeout(4000);
  }
  check('Accueil · l’événement publié apparaît dans « Billets en vente »', found);
  const card = v.locator('#billets article', { hasText: eventName });
  const bg = await card.locator('.vt-event-media').evaluate((el) => getComputedStyle(el).backgroundImage);
  check('Accueil · la carte montre l’image de l’événement', /url\(/.test(bg), bg.slice(0, 60));
  check('Accueil · lien « Billetterie » dans l’en-tête', await v.locator('.vt-header-nav').getByRole('link', { name: 'Billetterie' }).isVisible());
  await shot(v, 'accueil');
  await v.locator('#billets').scrollIntoViewIfNeeded();
  await shot(v, 'accueil-billets');
  await v.locator('.vt-header-nav').getByRole('link', { name: 'Billetterie' }).click();
  await v.waitForURL(/format=billetterie/);
  await v.waitForLoadState('networkidle');
  const sort = await v.locator('select[name=sort]').inputValue();
  check('Billetterie · titre « Billets en vente », tri par date la plus proche', /Billets en vente/.test(await v.locator('h1').innerText()) && sort === 'ending', sort);
  await shot(v, 'rubrique-billetterie');
  // La liste est mise en cache 30 s : on attend que l'événement publié y figure.
  for (let i = 0; i < 10 && !(await v.getByRole('link', { name: new RegExp(eventName) }).count()); i++) { await v.waitForTimeout(4000); await v.reload({ waitUntil: 'load' }); }
  await v.getByRole('link', { name: new RegExp(eventName) }).first().click();
  await v.waitForURL(new RegExp(`/${slug}$`));
  await v.getByRole('button', { name: 'Choisir' }).first().waitFor();
  const page = await text(v);
  check('Page standard · date, lieu et billet affichés, aucun mini-site', /Cabaret Le Bunker/.test(page) && /21h00/.test(page) && /Standard/.test(page) && (await v.locator('.vs-site').count()) === 0);
  const hero = await v.locator('.ev-hero').evaluate((el) => getComputedStyle(el).getPropertyValue('--ev-banner'));
  check('Page standard · l’image de l’événement en tête de page', /url\(/.test(hero));
  check('Page standard · barre « Réserver » masquée sur ordinateur', !(await v.locator('.tk-buybar').isVisible()));
  await shot(v, 'page-evenement');
});

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR', deviceScaleFactor: 3 });
const m = await mobile.newPage(); watch(m);
await step('Achat sur mobile, sans compte', m, async () => {
  await m.goto(`${WEB}/${slug}`, { waitUntil: 'load' });
  const bar = m.locator('.tk-buybar');
  await bar.waitFor();
  const barText = await bar.innerText();
  check('Mobile · barre « Réserver » visible avec le prix', /Dès 3[\s  ]?000/.test(barText));
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('Mobile · aucun débordement horizontal', !overflow);
  await shot(m, 'mobile-page');
  await bar.getByRole('button', { name: /Réserver/ }).click();
  await m.locator('[role=dialog]').waitFor();
  await m.locator('[role=dialog]').getByRole('button', { name: '+' }).first().click();
  await m.getByPlaceholder('Nom complet').fill('Awa Fan');
  await m.getByPlaceholder('6XX XXX XXX').fill(phoneNo());
  await m.waitForTimeout(700);
  await shot(m, 'mobile-achat');
  await m.getByRole('button', { name: /Payer|Acheter|Continuer/ }).last().click();
  await m.getByRole('button', { name: /Simuler le paiement/ }).click();
  await m.getByText('Paiement confirmé').waitFor({ timeout: 15000 });
  await shot(m, 'mobile-confirme');
  check('Mobile · billet acheté sans créer de compte', true);
});

await step('Accueil · recherche', v, async () => {
  await v.goto(`${WEB}/`, { waitUntil: 'load' });
  await v.locator('.vh-search input[name=q]').fill(eventName);
  await v.locator('.vh-search').getByRole('button', { name: 'Rechercher' }).click();
  await v.waitForURL(/\/evenements\?q=/);
  // Les résultats arrivent après le changement d'adresse : on les attend au lieu de lire la page aussitôt.
  check('Accueil · la recherche trouve l’événement', await v.getByRole('link', { name: new RegExp(eventName) }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
});

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR', deviceScaleFactor: 3 });
const h = await phone.newPage(); watch(h);
await step('Accueil mobile', h, async () => {
  await h.goto(`${WEB}/`, { waitUntil: 'load' });
  check('Accueil mobile · aucun débordement horizontal', !(await h.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await shot(h, 'accueil-mobile');
});

check('Aucune erreur JavaScript dans les pages', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`contestId=${contestId}`);
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} contrôles réussis`);
process.exit(failed.length ? 1 : 0);
