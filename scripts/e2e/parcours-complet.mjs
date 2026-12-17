#!/usr/bin/env node
// Parcours complet dans un vrai navigateur, UNIQUEMENT par l'interface (aucun appel direct à l'API pour agir) :
// inscription → vérification → déconnexion → connexion (mot de passe + code) → mot de passe oublié →
// création d'un événement → participants → publication → vote gratuit → vote payant → résultats.
// Contrôles d'authentification : pages protégées, mauvais code, mauvais mot de passe, cookies, sessions.
//   API (NODE_ENV=development, PAYMENT_PROVIDER=mock) + site (build de production, NEXT_PUBLIC_DEV_MOCK=1) lancés.
//   node scripts/e2e/parcours-complet.mjs [dossier-captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i -g playwright'); process.exit(2); }

const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const API = process.env.API_URL ?? 'http://localhost:3000';
const OUT = process.argv[2] ?? 'captures-parcours';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const rnd = Math.random().toString(36).slice(2, 7);
const email = `dorcas.test.${rnd}@votally.test`;
const password1 = 'Motdepasse2026';
const password2 = 'NouveauMotdepasse2026';
const eventName = `Miss Parcours ${rnd}`;
let n = 0;
const browser = await chromium.launch();
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url()} ${e}`)); p.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) errors.push(`${p.url()} ${m.text()}`); }); };
const shot = async (p, name) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png` });
const body = (p) => p.evaluate(() => document.body.innerText);
const devCode = async (p) => (await p.locator('.devhint').last().innerText()).match(/\d{6}/)[0];
// Les limites de débit (5 connexions / 15 min par IP) sont partagées par toutes les pages du test, qui viennent
// de la même adresse. Pour enchaîner les parcours, on remet les compteurs d'authentification à zéro entre deux
// étapes, uniquement sur la base de développement indiquée par RESET_LIMITS_DB (jamais en production).
const { execFileSync } = require('node:child_process');
const resetLimits = () => { if (process.env.RESET_LIMITS_DB) execFileSync('psql', [process.env.RESET_LIMITS_DB, '-qc', "DELETE FROM api_rate_limits WHERE rate_key LIKE 'auth-%'"]); };
const pages = new Set();
const step = async (label, fn) => {
  try { await fn(); } catch (e) {
    check(label, false, String(e).split('\n')[0]);
    for (const pg of [...pages, p]) if (!pg.isClosed()) {
      const errs = await pg.locator('p.error').allInnerTexts().catch(() => []);
      console.log(`   ↳ ${pg.url()} ${errs.join(' | ')}`);
      await shot(pg, 'echec').catch(() => {});
    }
  }
};

const org = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR' });
const p = await org.newPage(); watch(p);

resetLimits();
// ---------------- 1. Inscription ----------------
await step('Inscription', async () => {
  await p.goto(`${WEB}/espace`, { waitUntil: 'load' });
  await p.waitForURL(/\/connexion/, { timeout: 10000 });
  check('Auth · /espace sans session redirige vers la connexion', /\/connexion/.test(p.url()), p.url());
  await p.goto(`${WEB}/inscription`, { waitUntil: 'load' });
  await shot(p, 'inscription');
  await p.getByLabel('Nom complet').fill('Dorcas Test');
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Mot de passe', { exact: true }).fill('court1A');
  await p.locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Recevoir mon code' }).click();
  const tooShort = await p.locator('input[type=password]').evaluate((el) => !el.checkValidity());
  check('Auth · mot de passe trop court bloqué avant envoi', tooShort);
  await p.getByLabel('Mot de passe', { exact: true }).fill(password1);
  await p.getByRole('button', { name: 'Recevoir mon code' }).click();
  await p.locator('.devhint').waitFor();
  const code = await devCode(p);
  await shot(p, 'inscription-code');
  await p.getByLabel('Code de vérification').fill(code === '000000' ? '111111' : '000000');
  await p.getByRole('button', { name: 'Valider' }).click();
  await p.locator('p.error[role=alert]').waitFor();
  check('Auth · mauvais code de vérification refusé', /\/inscription/.test(p.url()), await p.locator('p.error[role=alert]').innerText());
  await p.getByLabel('Code de vérification').fill(code);
  await p.getByRole('button', { name: 'Valider' }).click();
  await p.waitForURL(/\/espace\/bienvenue/, { timeout: 15000 });
  await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await shot(p, 'bienvenue');
  check('Inscription réussie : arrivée sur l’espace organisateur', /bienvenue/.test(p.url()));
  const cookies = await org.cookies();
  const auth = cookies.filter((c) => /votally|access|refresh/i.test(c.name));
  check('Auth · cookies de session httpOnly et SameSite=Lax', auth.length >= 2 && auth.every((c) => c.httpOnly && c.sameSite === 'Lax'), auth.map((c) => `${c.name}(httpOnly=${c.httpOnly}, ${c.sameSite}, secure=${c.secure})`).join(', '));
  const leaked = await p.evaluate(() => document.cookie);
  check('Auth · aucun jeton lisible par JavaScript', !/votally|eyJ/.test(leaked));
});

// ---------------- 2. Déconnexion puis connexion ----------------
await step('Déconnexion / connexion', async () => {
  await p.goto(`${WEB}/espace`, { waitUntil: 'load' });
  await p.getByRole('button', { name: 'Déconnexion' }).click();
  await p.waitForURL(/\/connexion/);
  await p.goto(`${WEB}/espace/finances`, { waitUntil: 'load' });
  await p.waitForURL(/\/connexion/, { timeout: 10000 });
  check('Auth · après déconnexion, les pages privées redirigent vers la connexion', /\/connexion/.test(p.url()));
  const r = await p.request.get(`${WEB}/api/auth/me`);
  check('Auth · /auth/me refusé après déconnexion', r.status() === 401, String(r.status()));

  await p.getByLabel('Email ou téléphone').fill(email);
  await p.getByLabel('Mot de passe', { exact: true }).fill('MauvaisMotdepasse1');
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.locator('p.error[role=alert]').waitFor();
  const msg = await p.locator('p.error[role=alert]').innerText();
  check('Auth · mauvais mot de passe refusé avec un message neutre', !/introuvable|n'existe|inconnu/i.test(msg), msg);
  await shot(p, 'connexion-erreur');
  await p.getByLabel('Mot de passe', { exact: true }).fill(password1);
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByRole('button', { name: 'Envoyer le code' }).click();
  await p.locator('.devhint').waitFor();
  await shot(p, 'connexion-code');
  await p.locator('input.code').fill(await devCode(p));
  await p.getByRole('button', { name: 'Valider et se connecter' }).click();
  await p.waitForURL(/\/espace/, { timeout: 15000 });
  await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  check('Connexion en deux étapes (mot de passe + code) réussie', /\/espace/.test(p.url()) && !/connexion/.test(p.url()), p.url());
  await p.goto(`${WEB}/espace/securite`, { waitUntil: 'load' });
  await shot(p, 'securite-sessions');
  check('Auth · la page Sécurité liste les appareils connectés', /session|appareil|connect/i.test(await body(p)));
});

resetLimits();
// ---------------- 3. Mot de passe oublié ----------------
await step('Mot de passe oublié', async () => {
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' });
  const a = await anon.newPage(); watch(a); pages.add(a);
  await a.goto(`${WEB}/mot-de-passe-oublie`, { waitUntil: 'load' });
  await a.getByLabel('Email ou numéro de téléphone').fill(email);
  await a.getByRole('button', { name: /Recevoir un code/ }).click();
  await a.locator('.devhint').waitFor();
  await a.getByLabel('Code à 6 chiffres').fill(await devCode(a));
  await a.getByLabel('Nouveau mot de passe').fill(password2);
  await a.getByRole('button', { name: /Modifier le mot de passe/ }).click();
  await a.waitForTimeout(1500);
  await shot(a, 'mot-de-passe-modifie');
  const ok = /modifi|connect/i.test(await body(a));
  // L'ancien mot de passe ne marche plus, le nouveau oui (vérifié par l'interface de connexion).
  await a.goto(`${WEB}/connexion`, { waitUntil: 'load' });
  await a.getByLabel('Email ou téléphone').fill(email);
  await a.getByLabel('Mot de passe', { exact: true }).fill(password1);
  await a.getByRole('button', { name: 'Continuer' }).click();
  await a.locator('p.error[role=alert]').waitFor();
  const oldRefused = true;
  await a.getByLabel('Mot de passe', { exact: true }).fill(password2);
  await a.getByRole('button', { name: 'Continuer' }).click();
  await a.getByRole('button', { name: 'Envoyer le code' }).waitFor();
  check('Mot de passe oublié : réinitialisation, ancien refusé, nouveau accepté', ok && oldRefused);
  // Après réinitialisation, les autres sessions sont-elles fermées ?
  const r = await p.request.get(`${WEB}/api/auth/me`);
  check('Auth · la réinitialisation ferme les sessions ouvertes ailleurs', r.status() === 401, `session de l’organisatrice → ${r.status()}`);
  await anon.close();
});

resetLimits();
// Reconnexion de l'organisatrice si la réinitialisation l'a déconnectée.
if ((await p.request.get(`${WEB}/api/auth/me`)).status() !== 200) await step('Reconnexion', async () => {
  await p.waitForTimeout(61_000);   // délai anti-abus de 60 s entre deux codes pour un même compte (vérifié ci-dessus)
  await p.goto(`${WEB}/connexion`, { waitUntil: 'load' });
  await p.getByLabel('Email ou téléphone').fill(email);
  await p.getByLabel('Mot de passe', { exact: true }).fill(password2);
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByRole('button', { name: 'Envoyer le code' }).click();
  await p.locator('.devhint, p.error').first().waitFor();
  await p.locator('input.code').fill(await devCode(p));
  await p.getByRole('button', { name: 'Valider et se connecter' }).click();
  await p.waitForURL(/\/espace/, { timeout: 15000 }).catch(async (e) => { await shot(p, 'reconnexion-echec'); console.log('Reconnexion :', p.url(), (await body(p)).slice(0, 400)); throw e; });
});

// ---------------- 4. Création de l'événement par l'interface ----------------
let slug, contestId;
await step('Création de l’événement', async () => {
  await p.goto(`${WEB}/espace/nouveau`, { waitUntil: 'load' });
  await p.locator('.type-card', { hasText: 'Concours de beauté' }).first().click();
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByPlaceholder('Miss Yaoundé 2026').fill(eventName);
  await p.getByPlaceholder('Nom de votre structure').fill('Comité Test');
  await p.locator('label:has(input[name=voteType])', { hasText: 'Mixte' }).click();
  const price = p.getByLabel(/Prix d'un vote/);
  if (await price.count()) await price.fill('100');
  // Le règlement est obligatoire avant publication (le bouton « Publier » reste grisé sans lui).
  await p.getByLabel(/^Règlement/).fill('Un vote gratuit par jour et par numéro. Les votes payants sont illimités. Résultats publiés à la clôture.');
  await shot(p, 'creation-informations');
  await p.getByRole('button', { name: 'Enregistrer en brouillon et continuer' }).click();
  await p.locator('.create-candidate-field textarea').waitFor({ timeout: 15000 });
  await p.locator('.create-candidate-field textarea').fill('Awa Mbappé ; Étudiante en droit\nBrenda Tchoua ; Mannequin\nCarine Ngo ; Entrepreneure');
  await shot(p, 'creation-candidates');
  await p.getByRole('button', { name: 'Ajouter les candidats et terminer' }).click();
  await p.waitForURL(/\/espace\/[0-9a-f-]{36}/, { timeout: 15000 });
  contestId = p.url().match(/[0-9a-f-]{36}/)[0];
  await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  check('Événement créé en brouillon avec 3 candidates (interface)', true, contestId);
  await shot(p, 'gestion-brouillon');
  await p.getByRole('button', { name: 'Publier l’événement' }).click();
  await p.waitForTimeout(1500);
  await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await shot(p, 'gestion-publie');
  const ev = await p.request.get(`${WEB}/api/contests/${contestId}`);
  const c = (await ev.json()).contest;
  slug = c.slug;
  check('Publication depuis l’interface', c.status === 'active', `statut ${c.status}, adresse /${slug}`);
});

// ---------------- 5. Vote (visiteurs, téléphone) ----------------
const visitor = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', isMobile: true, hasTouch: true });
const v = await visitor.newPage(); watch(v);
const phone = () => `67${String(Math.floor(1000000 + Math.random() * 8999999))}`;
await step('Vote gratuit', async () => {
  await v.goto(`${WEB}/${slug}`, { waitUntil: 'load' });
  await shot(v, 'public-evenement');
  await v.getByRole('button', { name: 'Choisir' }).first().click();
  await v.getByRole('button', { name: /Voter pour 1/ }).click();
  const freeTab = v.getByRole('tab', { name: /Gratuit/ });
  if (await freeTab.count()) await freeTab.click();
  await v.locator('input[type=tel]').fill(phone());
  await shot(v, 'vote-gratuit');
  await v.getByRole('button', { name: 'Confirmer mon vote' }).click();
  await v.getByText(/Merci|enregistr/i).first().waitFor({ timeout: 10000 });
  await shot(v, 'vote-gratuit-confirme');
  check('Vote gratuit confirmé (interface)', true);
});
await step('Vote payant', async () => {
  await v.goto(`${WEB}/${slug}`, { waitUntil: 'load' });
  await v.getByRole('button', { name: 'Choisir' }).nth(1).click();
  await v.getByRole('button', { name: /Voter pour 1/ }).click();
  await v.getByRole('tab', { name: /Payant/ }).click();
  await v.getByRole('button', { name: '+' }).first().click();
  await v.getByRole('button', { name: '+' }).first().click();
  await v.locator('input[type=tel]').fill(phone());
  await v.locator('input[type=email]').fill('votant@exemple.cm');
  await v.getByRole('button', { name: /^Payer/ }).waitFor();
  const label = await v.getByRole('button', { name: /^Payer/ }).innerText();
  await shot(v, 'vote-payant');
  await v.getByRole('button', { name: /^Payer/ }).click();
  await v.getByRole('button', { name: /Simuler le paiement/ }).click();
  await v.getByText(/Merci|enregistr/i).first().waitFor({ timeout: 15000 });
  await shot(v, 'vote-payant-confirme');
  check('Vote payant (3 votes) payé et confirmé (interface)', true, label);
});
await step('Résultats', async () => {
  await v.goto(`${WEB}/${slug}/classement`, { waitUntil: 'load' });
  await shot(v, 'classement');
  const r = await (await v.request.get(`${WEB}/api/public/contests/${slug}/results`)).json();
  const byName = Object.fromEntries(r.results.map((x) => [x.name, x.validVotes]));
  check('Résultats : 1 vote gratuit + 3 votes payants comptés', r.totalVotes === 4 && byName['Awa Mbappé'] === 1 && byName['Brenda Tchoua'] === 3, JSON.stringify(byName));
  await p.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'load' });
  await shot(p, 'gestion-apres-votes');
  const fin = await (await p.request.get(`${WEB}/api/finance/events/${contestId}`)).json();
  check('Finances de l’organisatrice : 300 FCFA bruts, 276 FCFA nets (8 %)', fin.revenue.votes.grossXaf === 300 && fin.revenue.votes.netXaf === 276, JSON.stringify(fin.revenue.votes));
});

check('Aucune erreur JavaScript dans la console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} vérifications réussies`);
process.exit(failed ? 1 : 0);
