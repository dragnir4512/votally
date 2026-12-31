#!/usr/bin/env node
// Refonte UX/UI d'après les 21 captures (17/12/2026), dans un vrai navigateur, uniquement par l'interface :
// inscription (mot de passe 8 caractères, compte à rebours), création (cartes à icônes), informations générales
// partagées avec l'éditeur (logo), éditeur en 3 étapes (vrais aperçus, aperçu plein écran), publication (couleur
// recopiée), site public (À propos en bas, catégories cliquables, vote aux couleurs du concours, confirmation,
// lien de partage du profil), profil candidat au style du site, offre de billet, achat (repères MTN / Orange),
// Mes événements, tableau de bord. Captures ordinateur et mobile.
//   API (NODE_ENV=development, PAYMENT_PROVIDER=mock) + site (NEXT_PUBLIC_DEV_MOCK=1) lancés.
//   node scripts/e2e/refonte-ux.mjs [dossier-captures] [dossier-images]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
const OUT = process.argv[2] ?? 'captures-refonte-ux';
const IMG = process.argv[3] ?? '/tmp/e2e-img';
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`); };
const rnd = Math.random().toString(36).slice(2, 7);
const inDays = (n) => { const d = new Date(Date.now() + n * 86400_000); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T20:00`; };
const browser = await chromium.launch();
const errors = [];
const watch = (pg) => { pg.on('pageerror', (e) => errors.push(`${pg.url()} ${e}`)); pg.on('console', (m) => { if (m.type() === 'error' && !/401|404|429|Failed to load resource/.test(m.text())) errors.push(`${pg.url()} ${m.text()}`); }); };
let n = 0;
const shot = async (pg, name, full = false) => pg.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: full });
const text = (pg) => pg.evaluate(() => document.body.innerText);
let broken = false;
const step = async (label, pg, fn) => {
  if (broken) { check(label, false, 'non exécuté (étape précédente en échec)'); return; }
  try { await fn(); } catch (e) {
    broken = true;
    check(label, false, String(e).split('\n')[0]);
    await shot(pg, `echec-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`).catch(() => {});
  }
};
const json = async (pg, path) => (await pg.request.get(`${WEB}/api${path}`)).json();

const org = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR', deviceScaleFactor: 2 });
const p = await org.newPage(); watch(p);
let contestId = ''; let slug = '';
const eventName = `Gala des Talents ${rnd}`;

let pickedName = '';
await step('Inscription : 8 caractères et compte à rebours', p, async () => {
  await p.goto(`${WEB}/inscription`, { waitUntil: 'load' });
  await p.getByLabel('Nom complet').fill('Dorcas Refonte');
  await p.getByLabel('Email').fill(`refonte.${rnd}@votally.test`);
  await p.getByLabel('Mot de passe', { exact: true }).fill('Abcde1x');
  await shot(p, 'inscription-mot-de-passe-trop-court');
  const t7 = await text(p);
  check('Mot de passe : la règle des 8 caractères est affichée', /8 caractères/.test(t7));
  await p.getByLabel('Mot de passe', { exact: true }).fill('Abcdef12');
  await p.locator('input[type=checkbox]').check();
  await p.getByRole('button', { name: 'Recevoir mon code' }).click();
  await p.locator('.devhint').waitFor();
  const resend = p.getByRole('button', { name: /Renvoyer le code/ });
  const label = await resend.innerText();
  check('Code envoyé : bouton « Renvoyer » désactivé avec compte à rebours', await resend.isDisabled() && /\((\d+ s|\d+ min \d+)\)/.test(label), label);
  await shot(p, 'inscription-compte-a-rebours');
  const code = (await p.locator('.devhint').last().innerText()).match(/\d{6}/)[0];
  await p.getByLabel('Code de vérification').fill(code);
  await p.getByRole('button', { name: 'Valider' }).click();
  await p.waitForURL(/\/espace\/bienvenue/, { timeout: 15000 });
  check('Compte créé avec un mot de passe de 8 caractères', true);
});

await step('Création : cartes à icônes', p, async () => {
  await p.goto(`${WEB}/espace/nouveau`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Événement avec vote/ }).click();
  await p.locator('.type-grid:not(.format-grid) .type-card').first().waitFor();
  const icons = await p.locator('.type-card-visual .tc-visual svg').count();
  check('Types d’événement en cartes avec icône', icons >= 10, `${icons} icônes`);
  await p.getByRole('button', { name: /Cérémonie de récompenses/ }).click();
  check('Carte choisie : coche visible', await p.locator('.type-card[aria-pressed="true"] .type-card-check').count() === 2);
  await shot(p, 'creation-types');
  await p.getByRole('button', { name: 'Continuer' }).click();
  await p.getByLabel(/Nom de l’événement/).fill(eventName);
  await p.getByLabel(/^Organisateur/).fill('Comité des Talents');
  await p.getByLabel(/^Début des votes/).fill(inDays(0).replace('T20:00', 'T00:01'));
  await p.getByLabel(/^Fin des votes/).fill(inDays(20));
  await p.getByLabel(/^Lieu/).fill('Yaoundé, Palais des Congrès');
  await p.getByLabel(/^Présentation courte/).fill('La cérémonie qui récompense les talents de l’année. Le public vote pour ses favoris.');
  await p.locator('.vc-banner input[type=file]').setInputFiles(`${IMG}/banner.jpg`);
  await p.locator('.vc-banner.has-image').waitFor();
  await p.locator('.vc-logo input[type=file]').setInputFiles(`${IMG}/logo.png`);
  await p.locator('.vc-logo-thumb img').waitFor();
  await shot(p, 'creation-etape1-logo');
  await p.getByRole('button', { name: /Continuer : les/ }).click();
  await p.locator('.vc-cat-tiles').waitFor({ timeout: 15000 });
  await shot(p, 'creation-categories-tuiles');
  const on = await p.locator('.vc-cat-tiles button.on').count();
  check('Catégories proposées en tuiles cochables', on >= 2, `${on} cochées`);
  const people = ['Locko', 'Tenor', 'Charlotte Dipanda', 'Blanche Bailly'];
  const catNames = await p.locator('.vc-cat-tiles button.on').allInnerTexts();
  // Publication : au moins 2 candidats par catégorie (migration 042) ; on garde deux catégories de deux candidats.
  for (const extra of catNames.slice(2)) await p.locator('.vc-cat-tiles button', { hasText: extra.trim() }).first().click();
  for (const [i, nm] of people.entries()) {
    if (i >= 2) await p.getByRole('button', { name: /\+ Ajouter un/ }).click();
    const row = p.locator('.vc-row').nth(i);
    await row.locator('input[type=text], input:not([type])').first().fill(nm);
    await row.locator('select').selectOption(catNames[i < 2 ? 0 : 1].trim());
    await row.locator('.vc-photo input[type=file]').setInputFiles(`${IMG}/p${i + 1}.jpg`);
  }
  await p.getByRole('button', { name: /Continuer : le thème/ }).click();
  await p.locator('.vc-th-card').first().waitFor({ timeout: 20000 });
  const cards = await p.locator('.vc-th-card').count();
  await p.locator('.vc-th-card .se-th-live-canvas').first().waitFor({ timeout: 20000 });
  await p.locator('.vc-th-card .se-th-live-canvas .vs-page').first().waitFor({ timeout: 15000 });
  check('Création : thématiques proposées avec un vrai aperçu', cards >= 2 && (await p.locator('.vc-th-card .se-th-live-canvas').first().innerText()).includes(eventName), `${cards} thématiques`);
  const pick = p.locator('.vc-th-card:not(.is-on)').first();
  pickedName = (await pick.locator('.vc-th-title strong').innerText()).trim();
  await pick.click();
  check('Création : thématique sélectionnée', (await p.locator('.vc-th-card.is-on .vc-th-title strong').innerText()).trim() === pickedName, pickedName);
  await p.getByRole('button', { name: 'Or', exact: true }).click();
  await shot(p, 'creation-thematique', true);
  await p.getByRole('button', { name: /Continuer : la publication/ }).click();
  await p.getByText('Comment vote-t-on ?').waitFor({ timeout: 20000 });
  await p.getByRole('radio', { name: /Payant/ }).click();
  await p.getByRole('button', { name: '200 FCFA' }).click();
  const terms = await p.locator('.vk-terms').count();
  check('Conditions financières présentées à la création', terms === 1);
  await p.getByRole('button', { name: 'Publier maintenant' }).click();
  await p.waitForURL(/\/espace\/[0-9a-f-]+\?publie=1/, { timeout: 20000 });
  contestId = p.url().match(/espace\/([0-9a-f-]+)/)[1];
  slug = (await json(p, `/contests/${contestId}`)).contest.slug;
  check('Événement publié', !!slug, slug);
  const contestRow = (await json(p, `/contests/${contestId}`)).contest;
  check('Logo de l’étape 1 enregistré sur l’événement', typeof contestRow.theme?.logoKey === 'string');
  const site = await json(p, `/contests/${contestId}/website`);
  check('Mini-site publié dès la création', site.website.publishedVersion != null, `${site.website.themeCode} v${site.website.publishedVersion}`);
  check('Couleur choisie à la création reprise par l’événement', String(contestRow.theme?.primaryColor).toLowerCase() === '#e0a32e', contestRow.theme?.primaryColor);
});

await step('Tableau de bord de gestion', p, async () => {
  await p.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'networkidle' });
  await p.locator('.vk-overview .vk-stat').first().waitFor();
  const tiles = await p.locator('.vk-overview .vk-stat').count();
  check('Vue d’ensemble : indicateurs, activité, classement et raccourcis', tiles >= 4 && await p.locator('.vk-activity').count() === 1 && await p.locator('.vk-shortcut').count() >= 4, `${tiles} indicateurs`);
  check('Navigation de gestion : icônes Lucide', await p.locator('.contest-tab-icon svg').count() >= 6);
  await shot(p, 'gestion-vue-ensemble', true);
});

await step('Informations générales : logo partagé avec l’éditeur', p, async () => {
  await p.getByRole('button', { name: /Informations générales/ }).click();
  await p.locator('.vk-identity-grid').waitFor();
  // Le logo de l'étape 1 de création est déjà là : on le remplace et on attend la nouvelle clé.
  const before = (await json(p, `/contests/${contestId}`)).contest.theme.logoKey;
  await p.locator('.vk-identity-grid input[type=file]').first().setInputFiles(`${IMG}/logo.png`);
  let logoKey = before;
  for (let i = 0; i < 30 && logoKey === before; i++) { await p.waitForTimeout(500); logoKey = (await json(p, `/contests/${contestId}`)).contest.theme.logoKey; }
  check('Informations générales : logo remplacé', logoKey !== before);
  check('Logo enregistré sur l’événement', typeof logoKey === 'string');
  await shot(p, 'informations-generales');
  await p.goto(`${WEB}/espace/${contestId}/site`, { waitUntil: 'networkidle' });
  await p.locator('.se-steps').waitFor({ timeout: 20000 });
  await p.getByRole('tab', { name: 'Identité' }).click();
  const src = await p.locator('.se-panel img').first().getAttribute('src');
  check('Éditeur : même logo que dans Informations générales', !!src && src.includes(logoKey), src ?? '');
  const shownName = await p.locator('.se-panel input').first().inputValue();
  check('Éditeur : même nom que l’événement', shownName === eventName, shownName);
});

let sitePrimary = '';
await step('Éditeur en 3 étapes avec vrais aperçus', p, async () => {
  const steps = await p.locator('.se-steps button').allInnerTexts();
  check('Étapes : thématique, personnaliser, prévisualiser', steps.length === 3, steps.join(' | '));
  await p.getByRole('tab', { name: 'Thème' }).click();
  await p.locator('.se-th-live').first().waitFor();
  const applied = (await p.locator('.se-th-card.is-current .se-th-title b').innerText()).trim();
  check('Éditeur : thématique choisie à la création appliquée', applied === pickedName, applied);
  await p.locator('.se-th-live-canvas .vs-page').first().waitFor({ timeout: 15000 });
  await p.locator('.se-th-live').nth(1).scrollIntoViewIfNeeded();
  await p.waitForTimeout(800);
  const live = await p.locator('.se-th-live-canvas .vs-page').count();
  check('Thématiques : aperçus rendus avec le vrai contenu', live >= 2, `${live} aperçus rendus`);
  const realText = await p.locator('.se-th-live-canvas').first().innerText();
  check('Aperçu : nom réel de l’événement', realText.includes(eventName));
  await shot(p, 'editeur-etape1-thematiques');
  const apply = p.locator('.se-th-card:not(.is-current)').first().getByRole('button', { name: 'Appliquer' });
  await apply.click();
  await p.getByText(/appliquée?\b|appliqué/).first().waitFor();
  await p.getByRole('button', { name: /Étape suivante : personnaliser/ }).click();
  await p.getByRole('tab', { name: 'Identité', selected: true }).waitFor();
  // Palette du thème : vert sapin (pas le rouge VOTALLY), pour vérifier ensuite qu'elle est reprise partout.
  await p.getByRole('tab', { name: 'Couleurs' }).click();
  await p.getByRole('button', { name: /Vert sapin/ }).first().click();
  await p.waitForTimeout(400);
  await shot(p, 'editeur-etape2-personnaliser');
  await p.locator('.se-steps button').nth(2).click();
  await p.waitForFunction(() => document.querySelector('.se-save')?.textContent?.includes('Enregistré'), null, { timeout: 15000 });
  await shot(p, 'editeur-etape3-publier');
  const [preview] = await Promise.all([org.waitForEvent('page'), p.getByRole('link', { name: /aperçu en plein écran/ }).click()]);
  watch(preview);
  await preview.locator('.se-draft-preview .vs-page').waitFor({ timeout: 20000 });
  check('Aperçu plein écran du brouillon : rendu du site', (await preview.locator('.se-draft-preview').innerText()).includes(eventName));
  await preview.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-apercu-plein-ecran.png` });
  await preview.close();
  await p.getByRole('button', { name: /Publier le site/ }).click();
  const dlg = p.getByRole('alertdialog');
  await dlg.waitFor();
  check('Publication : confirmation dans une boîte de dialogue', true);
  await dlg.getByRole('button', { name: 'Publier le site' }).click();
  await p.getByRole('button', { name: /Site publié/ }).waitFor({ timeout: 15000 });
  const site = (await json(p, `/public/contests/${slug}/site`)).site;
  sitePrimary = site.design.colors.primary.toLowerCase();
  const contestColor = String((await json(p, `/contests/${contestId}`)).contest.theme.primaryColor).toLowerCase();
  check('Publication : la couleur du site devient celle de l’événement', contestColor === sitePrimary && sitePrimary === '#23523f', `${contestColor} / ${sitePrimary}`);
});

await step('Informations générales : couleur en lecture seule', p, async () => {
  await p.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Informations générales/ }).click();
  await p.locator('.vk-sitecolor').waitFor();
  check('Couleur gérée par le mini-site, lien vers l’éditeur', await p.getByText('Modifier dans l’éditeur').count() === 1 && await p.getByText('Modèle visuel').count() === 0);
});

// ---------------- Public ----------------
const visitor = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR', deviceScaleFactor: 2 });
await visitor.addInitScript(() => { try { delete Navigator.prototype.share; } catch { /* */ } });
const v = await visitor.newPage(); watch(v);
const rgbToHex = (rgb) => { const m = rgb.match(/\d+/g); return m ? '#' + m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('') : rgb; };

await step('Site public : À propos en bas, catégories cliquables', v, async () => {
  await v.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  const keys = await v.locator('[data-section-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-section-key')));
  const iAbout = keys.indexOf('presentation'); const iPeople = keys.indexOf('participants');
  check('« À propos » placé après les participants', iAbout > iPeople && iPeople >= 0, keys.join(' > '));
  await shot(v, 'public-accueil');
  const catLinks = v.locator('a.vs-cat-link');
  check('Cartes de catégorie cliquables', await catLinks.count() >= 1, `${await catLinks.count()} liens`);
  const cats = (await json(p, `/contests/${contestId}/categories`)).categories;
  const cands = (await json(p, `/contests/${contestId}/candidates`)).candidates;
  const second = cats.find((c) => cands.filter((x) => x.categoryId === c.id).length === 1);
  if (second) {
    await v.locator('a.vs-cat-link', { hasText: second.name }).click();
    await v.waitForTimeout(500);
    const shown = await v.locator('.vs-person').count();
    check('Clic sur une catégorie : participants filtrés', shown === 1, `${shown} affiché(s)`);
    await shot(v, 'public-categorie-filtree');
  }
});

let votedNumber = 0;
await step('Vote aux couleurs du concours, confirmation et partage du profil', v, async () => {
  await v.goto(`${WEB}/${slug}/candidats`, { waitUntil: 'networkidle' });
  const first = v.locator('.vs-person').first();
  votedNumber = Number((await first.locator('.vs-person-media').getAttribute('href')).match(/\/c\/(\d+)/)[1]);
  await first.locator('.vs-person-actions button').click();
  await v.locator('.vs-votebar .vs-btn').click();
  const sheet = v.locator('.payment-sheet');
  await sheet.waitFor();
  const accent = await sheet.evaluate((el) => getComputedStyle(el).getPropertyValue('--payment-accent').trim().toLowerCase());
  check('Formulaire de vote : couleur du concours', accent === sitePrimary, `${accent} / ${sitePrimary}`);
  check('Formulaire de vote : repères MTN et Orange', await sheet.locator('.vk-op-mtn').count() === 1 && await sheet.locator('.vk-op-orange').count() === 1);
  const paidTab = v.getByRole('tab', { name: /Payant/ }); if (await paidTab.count()) await paidTab.click();
  await v.locator('.payment-sheet input[type=tel]').fill(`67${String(Math.floor(1000000 + Math.random() * 8999999))}`);
  await shot(v, 'public-formulaire-vote');
  await v.getByRole('button', { name: /^Payer/ }).click();
  await v.getByRole('button', { name: /Simuler le paiement/ }).click();
  const vc = v.locator('.vc');
  await vc.waitFor({ timeout: 20000 });
  const vcAccent = (await vc.evaluate((el) => el.style.getPropertyValue('--vc-accent'))).toLowerCase();
  check('Confirmation : couleur du concours (plus de vert imposé)', vcAccent === sitePrimary, `${vcAccent}`);
  const checkBg = rgbToHex(await v.locator('.vc-primary').evaluate((el) => getComputedStyle(el).backgroundColor));
  check('Confirmation : bouton à la couleur du concours', checkBg === sitePrimary, checkBg);
  await shot(v, 'public-confirmation-vote');
  await vc.getByRole('button', { name: 'Partager' }).click();
  const fb = decodeURIComponent(await vc.getByText('Facebook').getAttribute('href'));
  check('Lien de partage : profil exact du candidat', fb.includes(`/${slug}/c/${votedNumber}`), fb);
});

await step('Profil candidat : style du mini-site et métadonnées', v, async () => {
  await v.goto(`${WEB}/${slug}/c/${votedNumber}`, { waitUntil: 'networkidle' });
  const page = v.locator('.ev-profile-page');
  check('Profil au style du mini-site', await v.locator('.ev-profile-page.ev-skinned').count() === 1);
  const btn = rgbToHex(await v.locator('.ev-profile-vote').evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => ''));
  check('Bouton de vote à la couleur du concours', btn === sitePrimary, btn);
  const og = await v.locator('meta[property="og:image"]').getAttribute('content');
  const canon = await v.locator('link[rel=canonical]').getAttribute('href');
  check('Métadonnées : photo du candidat et adresse canonique absolue', /^https?:\/\//.test(og ?? '') && (canon ?? '').endsWith(`/${slug}/c/${votedNumber}`), `${og} · ${canon}`);
  void page;
  await shot(v, 'public-profil-candidat', true);
});

await step('Billetterie : nouvelle offre puis achat avec repères opérateurs', p, async () => {
  await p.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Billetterie/ }).first().click();
  await p.getByPlaceholder('Pass VIP').fill('Pass Gala');
  await p.locator('.vk-price-presets').getByRole('button', { name: /10\s000/ }).click();
  check('Aperçu du billet mis à jour', /Pass Gala/.test(await p.locator('.vk-offer-ticket').innerText()));
  await shot(p, 'billets-nouvelle-offre');
  await p.getByRole('button', { name: 'Créer l’offre' }).click();
  await p.waitForFunction(() => document.body.innerText.includes('Pass Gala'), null, { timeout: 10000 });
  const types = (await json(p, `/contests/${contestId}/ticket-types`)).ticketTypes ?? [];
  check('Offre créée à 10 000 FCFA', types.some((t) => t.name === 'Pass Gala' && t.priceXaf === 10000), JSON.stringify(types.map((t) => [t.name, t.priceXaf])));
  await p.getByRole('button', { name: 'Activer la billetterie' }).click();
  await p.getByText('Billetterie activée').first().waitFor();
  // La section Billetterie existe déjà dans le site (masquée au public tant qu'aucune offre n'est en vente) :
  // on vérifie qu'elle y est, sinon on l'ajoute (même effet que « Ajouter une section » dans l'éditeur) et on republie.
  const w = (await json(p, `/contests/${contestId}/website`)).website;
  if (!w.sections.some((x) => x.kind === 'tickets')) {
    const secs = [...w.sections]; secs.splice(secs.length - 1, 0, { key: 'billets-ajout', kind: 'tickets', isVisible: true, layout: 'cards', content: {} });
    const put = await p.request.put(`${WEB}/api/contests/${contestId}/website`, { data: { version: w.version, themeCode: w.themeCode, settings: w.settings, sections: secs } });
    check('Section Billetterie ajoutée au site', put.ok(), String(put.status()));
    await p.request.post(`${WEB}/api/contests/${contestId}/website/publish`, { data: {} });
  }
  await p.waitForTimeout(11000);   // cache de la page publique (10 s)
  // Le site publié n'a pas de section billets : elle est créée automatiquement seulement à la création du site ;
  // l'achat se teste donc sur la page standard (?standard) ou via la section ajoutée. On ouvre la page du profil.
  // Cache « stale-while-revalidate » : la première visite déclenche la mise à jour, la seconde la montre.
  await v.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await v.waitForTimeout(2000);
  await v.reload({ waitUntil: 'networkidle' });
  const open = v.getByRole('button', { name: /Acheter un billet/ }).first();
  if (await open.count()) {
    await open.click();
    const ts = v.locator('.ticket-sheet');
    await ts.waitFor({ timeout: 10000 });
    check('Achat de billets : repères MTN et Orange', await ts.locator('.vk-op-mtn').count() === 1 && await ts.locator('.vk-op-orange').count() === 1);
    await shot(v, 'public-achat-billets');
  } else check('Achat de billets : bouton présent sur le site', false, 'aucun bouton « billet » sur le mini-site publié');
});

await step('Mes événements : carte avec logo et statut', p, async () => {
  await p.goto(`${WEB}/espace`, { waitUntil: 'networkidle' });
  const card = p.locator('.vk-event-card', { hasText: eventName });
  await card.waitFor();
  check('Carte : logo du mini-site, statut « En cours », actions', await card.locator('img.vk-event-logo').count() === 1 && /En cours/.test(await card.innerText()) && await card.getByRole('link', { name: 'Gérer' }).count() === 1);
  check('Plus de mention « après commission VOTALLY »', !/après commission/.test(await text(p)));
  await shot(p, 'mes-evenements');
});

await step('Compte : numéros de retrait', p, async () => {
  await p.goto(`${WEB}/espace/compte`, { waitUntil: 'networkidle' });
  await shot(p, 'compte', true);
  check('Page compte affichée', /Numéro/.test(await text(p)));
});

const mobile = await browser.newContext({ ...devices['iPhone 13'], locale: 'fr-FR' });
await mobile.addInitScript(() => { try { delete Navigator.prototype.share; } catch { /* */ } });
const m = await mobile.newPage(); watch(m);
await step('Mobile', m, async () => {
  await m.goto(`${WEB}/${slug}`, { waitUntil: 'networkidle' });
  await shot(m, 'mobile-site');
  await m.goto(`${WEB}/${slug}/c/${votedNumber}`, { waitUntil: 'networkidle' });
  await shot(m, 'mobile-profil', true);
  await m.getByRole('button', { name: /Voter pour/ }).click();
  await m.locator('.payment-sheet').waitFor();
  await shot(m, 'mobile-formulaire-vote');
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Mobile : pas de débordement horizontal', overflow <= 1, `${overflow}px`);
});
const mOrg = await browser.newContext({ ...devices['iPhone 13'], locale: 'fr-FR', storageState: await org.storageState() });
const mo = await mOrg.newPage(); watch(mo);
await step('Mobile organisateur', mo, async () => {
  await mo.goto(`${WEB}/espace`, { waitUntil: 'networkidle' });
  await mo.locator('.vk-event-card').first().waitFor();
  await shot(mo, 'mobile-mes-evenements', true);
  await mo.goto(`${WEB}/espace/${contestId}`, { waitUntil: 'networkidle' });
  await mo.locator('.vk-overview .vk-stat').first().waitFor();
  await shot(mo, 'mobile-gestion', true);
  const overflow = await mo.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Mobile organisateur : pas de débordement horizontal', overflow <= 1, `${overflow}px`);
});

check('Aucune erreur JavaScript dans les pages', errors.length === 0, errors.slice(0, 5).join(' || '));
await browser.close();
const ok = results.filter((r) => r.ok).length;
console.log(`\n${ok}/${results.length} vérifications réussies.`);
console.log(`contestId=${contestId} slug=${slug}`);
process.exit(ok === results.length ? 0 : 1);
