#!/usr/bin/env node
// Création simplifiée d'un événement de vote (16/12/2026), dans un vrai navigateur, uniquement par l'interface :
// inscription → concours de beauté (Miss et Mister) en 3 étapes, avec affiche, photos et fiches → publication →
// page publique (onglets Miss / Mister, fiches, classement par catégorie) → vote payant simulé → affiche QR du candidat.
// Puis une cérémonie d'awards (présentation par catégorie) et un concours « Mister seulement » (vocabulaire).
//   API (NODE_ENV=development, PAYMENT_PROVIDER=mock) + site (NEXT_PUBLIC_DEV_MOCK=1) lancés.
//   node scripts/e2e/creation-vote.mjs [dossier-captures] [dossier-images]
import { createRequire } from 'node:module';
import { mkdirSync, statSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i -g playwright'); process.exit(2); }

const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-creation-vote';
const IMG = process.argv[3] ?? '/tmp/e2e-img';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const rnd = Math.random().toString(36).slice(2, 7);
const inDays = (n) => { const d = new Date(Date.now() + n * 86400_000); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T20:00`; };
const browser = await chromium.launch();
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url()} ${e}`)); p.on('console', (m) => { if (m.type() === 'error' && !/401|404|Failed to load resource/.test(m.text())) errors.push(`${p.url()} ${m.text()}`); }); };
let n = 0;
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

const org = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2, acceptDownloads: true });
const p = await org.newPage(); watch(p);
let contestId = ''; let slug = '';

await step('Inscription', p, async () => {
  await p.goto(`${WEB}/inscription`, { waitUntil: 'load' });
  await p.getByLabel('Nom complet').fill('Dorcas Création');
  await p.getByLabel('Email').fill(`creation.${rnd}@votally.test`);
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

async function startCreation(typeName) {
  await p.goto(`${WEB}/espace/nouveau`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Événement avec vote/ }).click();
  await p.getByRole('button', { name: typeName }).click();
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByLabel(/Nom de l’événement/).waitFor();
}

// ---------------- Concours de beauté, Miss et Mister ----------------
const missName = `Miss & Mister Campus ${rnd}`;
await step('Étape 1 · l’essentiel', p, async () => {
  await startCreation(/Concours de beauté/);
  await p.getByLabel(/Nom de l’événement/).fill(missName);
  await p.getByLabel(/^Organisateur/).fill('Comité Campus Douala');
  await p.getByLabel(/^Début des votes/).fill(inDays(0).replace('T20:00', 'T00:01'));
  await p.getByLabel(/^Fin des votes/).fill(inDays(20));
  await p.getByLabel(/^Lieu/).fill('Douala, Hôtel Akwa Palace');
  await p.getByLabel(/^Présentation courte/).fill('L’élection de la Miss et du Mister du campus. Finale le 20 janvier, 2 000 000 FCFA de prix.');
  await p.locator('.vc-banner input[type=file]').setInputFiles(`${IMG}/banner.jpg`);
  await p.locator('.vc-banner.has-image').waitFor();
  await shot(p, 'etape1-essentiel');
  const fields = await p.locator('.vc-card .field').count();
  check('Étape 1 : 6 champs seulement (au lieu d’une trentaine)', fields <= 6, `${fields} champs`);
  await p.getByRole('button', { name: /Continuer : les/ }).click();
  await p.getByText('Qui participe ?').waitFor({ timeout: 15000 });
  check('Étape 1 enregistrée en brouillon, affiche envoyée', true);
});

await step('Étape 2 · Miss et Mister, candidats', p, async () => {
  const t0 = await text(p);
  check('Étape 2 : choix Miss seulement / Mister seulement / Miss et Mister', /Miss seulement/.test(t0) && /Mister seulement/.test(t0) && /Miss et Mister/.test(t0));
  // Miss seulement : les catégories Mister disparaissent ; on revient ensuite aux deux.
  await p.getByRole('radio', { name: /Miss seulement/ }).click();
  const chipsMiss = await p.locator('.vc-cat-tiles button').allInnerTexts();
  check('Miss seulement : aucune catégorie Mister proposée', !chipsMiss.some((x) => /Mister/.test(x)), chipsMiss.join(' | '));
  await p.getByRole('radio', { name: /Miss et Mister/ }).click();
  await p.getByRole('button', { name: /Miss Photogénie/ }).click();
  const on = await p.locator('.vc-cat-tiles button.on').allInnerTexts();
  check('Miss et Mister : Miss et Mister cochées par défaut', on.some((x) => /^Miss$/.test(x.trim())) && on.some((x) => /^Mister$/.test(x.trim())), on.join(' | '));
  const people = [['Aïcha Mbarga', 'Miss', 0, { Âge: '22', Ville: 'Douala', 'Études ou métier': 'Étudiante en droit', Taille: '1,76 m' }],
    ['Brenda Tchoua', 'Miss', 2, { Âge: '21', Ville: 'Bertoua' }], ['Paul Ndi', 'Mister', 1, { Âge: '23', Ville: 'Yaoundé' }],
    ['Eric Mba', 'Mister', 3, {}], ['Chantal Eyenga', 'Miss Photogénie', 4, {}], ['Diane Fotso', 'Miss Photogénie', 5, {}]];
  for (const [i, [name, cat, img, details]] of people.entries()) {
    if (i >= 2) await p.getByRole('button', { name: /\+ Ajouter un/ }).click();
    const row = p.locator('.vc-row').nth(i);
    await row.locator('input[type=text], input:not([type])').first().fill(name);
    await row.locator('select').selectOption(cat);
    await row.locator('.vc-photo input[type=file]').setInputFiles(`${IMG}/p${img}.jpg`);
    if (Object.keys(details).length) {
      await row.getByRole('button', { name: 'Détails' }).click();
      for (const [label, value] of Object.entries(details)) await row.getByLabel(label, { exact: true }).fill(value);
    }
  }
  await shot(p, 'etape2-candidats', true);
  await p.getByRole('button', { name: /Continuer : la thématique/ }).click();
  await p.locator('.vc-th-card').first().waitFor({ timeout: 20000 });
  await p.getByRole('button', { name: /Continuer : la publication/ }).click();
  await p.getByText('Comment vote-t-on ?').waitFor({ timeout: 20000 });
  const cur = p.url();
  contestId = (await (await p.request.get(`${WEB}/api/contests`)).json()).contests.find((c) => c.name === missName).id;
  const cands = (await (await p.request.get(`${WEB}/api/contests/${contestId}/candidates`)).json()).candidates;
  const cats = (await (await p.request.get(`${WEB}/api/contests/${contestId}/categories`)).json()).categories;
  const aicha = cands.find((c) => c.name === 'Aïcha Mbarga');
  check('6 candidats enregistrés avec photo', cands.length === 6 && cands.every((c) => c.imageKey), `${cands.length} candidats, ${cands.filter((c) => c.imageKey).length} photos`);
  check('3 catégories créées (Miss, Mister, Miss Photogénie)', cats.filter((c) => c.isActive).map((c) => c.name).sort().join(',') === 'Miss,Miss Photogénie,Mister', cats.map((c) => c.name).join(','));
  check('Fiche d’Aïcha : âge, ville, études, taille', aicha.profile.age === 22 && aicha.profile.city === 'Douala' && aicha.profile.height === '1,76 m', JSON.stringify(aicha.profile));
  void cur;
});

await step('Étape 3 · votes et publication', p, async () => {
  const rules = await p.getByLabel(/^Règlement/).inputValue();
  check('Règlement pré-rempli avec le nom de l’événement', rules.includes(missName));
  await p.getByRole('radio', { name: /Payant/ }).click();
  await p.getByRole('button', { name: '200 FCFA' }).click();
  await p.locator('.check-line input[type=checkbox]').first().waitFor();
  await shot(p, 'etape3-publication', true);
  await p.getByRole('button', { name: 'Publier maintenant' }).click();
  await p.waitForURL(/\/espace\/[0-9a-f-]+\?publie=1/, { timeout: 20000 });
  await p.locator('.published-banner').waitFor({ timeout: 15000 });
  await shot(p, 'gestion-publie');
  const c = (await (await p.request.get(`${WEB}/api/contests/${contestId}`)).json()).contest;
  slug = c.slug;
  check('Publié en 3 étapes : vote payant à 200 FCFA', c.status === 'active' && c.voteType === 'paid' && c.votePriceXaf === 200, `${c.status} ${c.voteType} ${c.votePriceXaf}`);
});

await step('Gestion : catégories et affiche avec QR code', p, async () => {
  await p.locator('.published-banner').getByRole('button', { name: /Affiches des/ }).click();
  await p.locator('.cands-cats').waitFor();
  await shot(p, 'gestion-candidats', true);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.getByRole('button', { name: 'Affiche', exact: true }).first().click()]);
  const file = `${OUT}/${String(++n).padStart(2, '0')}-affiche-candidat.png`;
  await dl.saveAs(file);
  check('Affiche PNG générée (statut WhatsApp)', statSync(file).size > 50_000, `${Math.round(statSync(file).size / 1024)} Ko`);
});

// ---------------- Page publique ----------------
const visitor = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const v = await visitor.newPage(); watch(v);
await step('Page publique : onglets Miss / Mister et fiches', v, async () => {
  await v.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await shot(v, 'public-accueil');
  await shot(v, 'public-accueil-complet', true);
  const t = await text(v);
  check('Vocabulaire « Candidat(e)s » (Miss et Mister)', /Candidat\(e\)s/i.test(t));
  check('Bloc « Comment voter » avec le prix', /Paie ton vote/.test(t) && /200/.test(t));
  check('Détails sur les cartes (âge, ville)', /22 ans · Douala/.test(t));
  await v.getByRole('tab', { name: /^Mister/ }).first().click();
  const names = await v.locator('.vs-people .vs-person h3').allInnerTexts();
  check('Onglet Mister : uniquement les Mister', names.length === 2 && names.every((x) => ['Paul Ndi', 'Eric Mba'].includes(x)), names.join(', '));
  await shot(v, 'public-onglet-mister');
});

await step('Vote payant et classement par catégorie', v, async () => {
  await v.goto(`${WEB}/${slug}/candidats`, { waitUntil: 'networkidle' });
  await v.getByRole('button', { name: 'Choisir' }).first().click();
  await v.getByRole('button', { name: /Voter pour 1/ }).click();
  const paidTab = v.getByRole('tab', { name: /Payant/ });
  if (await paidTab.count()) await paidTab.click();
  await v.locator('input[type=tel]').fill(`67${String(Math.floor(1000000 + Math.random() * 8999999))}`);
  const mail = v.locator('input[type=email]'); if (await mail.count()) await mail.fill('votant@exemple.cm');
  await v.getByRole('button', { name: /^Payer/ }).click();
  await v.getByRole('button', { name: /Simuler le paiement/ }).click();
  await v.getByText(/Merci|enregistr/i).first().waitFor({ timeout: 15000 });
  await v.goto(`${WEB}/${slug}/classement`, { waitUntil: 'networkidle' });
  await v.locator('.results-tabs').waitFor({ timeout: 20000 });
  await v.locator('.results-tabs').getByRole('tab', { name: 'Mister' }).click();
  await shot(v, 'public-classement-mister');
  const t = await text(v);
  check('Classement par catégorie : onglets Miss / Mister / Miss Photogénie, sans classement unique « Général »', !/Général/.test(t) && /Miss Photogénie/.test(t));
});

await step('Fiche candidate : détails et affiche', v, async () => {
  await v.goto(`${WEB}/${slug}/c/1`, { waitUntil: 'networkidle' });
  const t = await text(v);
  check('Fiche : catégorie, âge, ville, études, taille', /Miss/.test(t) && /22 ans/.test(t) && /Douala/.test(t) && /Étudiante en droit/.test(t) && /1,76 m/.test(t));
  check('Fiche : bouton « Télécharger l’affiche avec QR code »', /Télécharger l’affiche avec QR code/.test(t));
  await shot(v, 'public-fiche', true);
});

const mobile = await browser.newContext({ ...require('playwright').devices['iPhone 13'], locale: 'fr-FR' });
const m = await mobile.newPage(); watch(m);
await step('Mobile', m, async () => {
  await m.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await shot(m, 'mobile-accueil', true);
  await m.goto(`${WEB}/${slug}/c/1`, { waitUntil: 'networkidle' });
  await shot(m, 'mobile-fiche', true);
  check('Pages publiques sur téléphone', true);
});

// ---------------- Awards : présentation par catégorie ----------------
await step('Awards : création et page par catégorie', p, async () => {
  await startCreation(/Cérémonie de récompenses/);
  const name = `Trophées Musique ${rnd}`;
  await p.getByLabel(/Nom de l’événement/).fill(name);
  await p.getByLabel(/^Fin des votes/).fill(inDays(15));
  await p.getByRole('button', { name: /Continuer : les/ }).click();
  await p.getByText('Catégories et nommés').waitFor({ timeout: 15000 });
  const on = await p.locator('.vc-cat-tiles button.on').allInnerTexts();
  check('Awards : catégories proposées et cochées', on.length === 3, on.join(' | '));
  const nominees = [['Locko', 'Meilleur artiste'], ['Tenor', 'Meilleur artiste'], ['Charlotte Dipanda', 'Meilleur artiste'], ['Blanche Bailly', 'Révélation de l\'année'], ['Mink\'s', 'Révélation de l\'année'], ['Coco Argentée', 'Meilleur clip'], ['Salatiel', 'Meilleur clip']];
  for (const [i, [nm, cat]] of nominees.entries()) {
    if (i >= 2) await p.getByRole('button', { name: /\+ Ajouter un/ }).click();
    const row = p.locator('.vc-row').nth(i);
    await row.locator('input[type=text], input:not([type])').first().fill(nm);
    await row.locator('select').selectOption(cat);
    if (i < 4) await row.locator('.vc-photo input[type=file]').setInputFiles(`${IMG}/p${i + 1}.jpg`);
    if (i === 0) { await row.getByRole('button', { name: 'Détails' }).click(); await row.getByLabel(/Lien vidéo ou audio/).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); }
  }
  await p.getByRole('button', { name: /Continuer : la thématique/ }).click();
  await p.locator('.vc-th-card').first().waitFor({ timeout: 20000 });
  await p.getByRole('button', { name: /Continuer : la publication/ }).click();
  await p.getByRole('button', { name: 'Publier maintenant' }).click();
  await p.waitForURL(/publie=1/, { timeout: 20000 });
  const c = (await (await p.request.get(`${WEB}/api/contests`)).json()).contests.find((x) => x.name === name);
  await v.goto(`${WEB}/${c.slug}`, { waitUntil: 'networkidle' });
  await shot(v, 'awards-accueil', true);
  const blocks = await v.locator('.vs-cats h3').allInnerTexts();
  check('Awards : un bloc par catégorie sur la page', blocks.length === 3, blocks.join(' | '));
  check('Awards : lien « Voir la vidéo » du nommé', await v.locator('.vs-person-media-link').count() >= 1);
});

// ---------------- Mister seulement ----------------
await step('Mister seulement : vocabulaire', p, async () => {
  await startCreation(/Concours de beauté/);
  const name = `Mister Élégance ${rnd}`;
  await p.getByLabel(/Nom de l’événement/).fill(name);
  await p.getByRole('button', { name: /Continuer : les/ }).click();
  await p.getByRole('radio', { name: /Mister seulement/ }).click();
  await p.getByText(/Catégories et candidats$/).waitFor();
  await p.locator('.vc-row').nth(0).locator('input').nth(1).fill('Junior Kamga');
  await p.locator('.vc-row').nth(1).locator('input').nth(1).fill('Steve Owona');
  await shot(p, 'mister-seulement');
  await p.getByRole('button', { name: /Continuer : la thématique/ }).click();
  await p.locator('.vc-th-card').first().waitFor({ timeout: 20000 });
  await p.getByRole('button', { name: /Continuer : la publication/ }).click();
  await p.getByRole('radio', { name: /Gratuit/ }).click();
  await p.getByRole('button', { name: 'Publier maintenant' }).click();
  await p.waitForURL(/publie=1/, { timeout: 20000 });
  const c = (await (await p.request.get(`${WEB}/api/contests`)).json()).contests.find((x) => x.name === name);
  await v.goto(`${WEB}/${c.slug}`, { waitUntil: 'networkidle' });
  const t = await text(v);
  check('Mister seulement : la page parle de « Candidats »', /Candidats/i.test(t) && !/Candidates/i.test(t));
  check('Vote gratuit : « Vote avec ton numéro »', /Vote avec ton numéro/.test(t));
});

check('Aucune erreur JavaScript dans les pages', errors.length === 0, errors.slice(0, 3).join(' || '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} vérifications réussies.`);
process.exit(failed ? 1 : 0);
