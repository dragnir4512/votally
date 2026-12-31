// Événement privé : un invité saisit le mot de passe, vote et réserve un billet. API en local (simulateur) + site construit.
// node scripts/e2e/evenement-prive.mjs [dossier des captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.env.WEB_URL ?? 'http://localhost:3001', out = process.argv[2] ?? '/tmp/evenement-prive';
mkdirSync(out, { recursive: true });
let ok = 0, total = 0;
const check = (name, pass, info = '') => { total++; if (pass) ok++; console.log(`${pass ? '✔' : '✘'} ${name}${pass ? '' : ` — ${info}`}`); };
const browser = await chromium.launch();
const org = (await browser.newContext()).request, rnd = Date.now().toString(36);
const call = async (method, path, data) => { const r = await org.fetch(`${WEB}/api${path}`, { method, data, headers: { origin: WEB } }); if (!r.ok()) throw new Error(`${method} ${path} ${r.status()} ${await r.text()}`); return r.json(); };
const email = `prive-${rnd}@test.cm`;
const { devCode } = await call('POST', '/auth/register', { email, password: 'Motdepasse1', fullName: 'Orga', acceptTerms: true });
await call('POST', '/auth/verify', { email, code: devCode });
const name = `Gala secret ${rnd}`;
const c = (await call('POST', '/contests', { name, rules: 'R', voteType: 'mixed', votePriceXaf: 100, visibility: 'private', accessPassword: 'invite-2027' })).contest;
await call('POST', `/contests/${c.id}/candidates`, [{ name: 'Awa Ndi' }, { name: 'Bella Eto' }]);
await call('POST', `/contests/${c.id}/ticket-types`, { name: 'Invitation', priceXaf: 0 });
await call('PATCH', `/contests/${c.id}/ticketing`, { enabled: true });
await call('POST', `/contests/${c.id}/actions/activate`);

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR', deviceScaleFactor: 2 });
const p = await ctx.newPage(), errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const body = () => p.locator('body').innerText();
await p.goto(`${WEB}/${c.slug}/candidats`, { waitUntil: 'load' });
check('sans mot de passe : écran de saisie, aucun contenu ni nom de l’événement', /Événement privé/.test(await body()) && !(await p.content()).includes(name));
await p.screenshot({ path: `${out}/1-saisie.png` });
await p.getByLabel('Mot de passe', { exact: true }).fill('mauvais');
await p.getByRole('button', { name: 'Entrer' }).click();
await p.getByRole('alert').filter({ hasText: 'Mot de passe incorrect' }).waitFor({ timeout: 8000 });
check('mauvais mot de passe : message clair', true);
await p.screenshot({ path: `${out}/2-erreur.png` });
await p.getByLabel('Mot de passe', { exact: true }).fill('invite-2027');
await p.getByRole('button', { name: 'Entrer' }).click();
await p.getByText('Awa Ndi').first().waitFor({ timeout: 10000 });
check('bon mot de passe : la page demandée s’affiche', true);
await p.screenshot({ path: `${out}/3-ouvert.png` });
for (const [path, text] of [['', name], ['/classement', name], ['/reglement', name], ['/c/1', 'Awa Ndi']]) {
  await p.goto(`${WEB}/${c.slug}${path}`, { waitUntil: 'load' });
  check(`page ${path || '/'} ouverte sans redemander`, (await body()).toLowerCase().includes(text.toLowerCase()));
}
const inPage = (path, data) => p.evaluate(async ([u, d]) => { const r = await fetch(u, d ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) } : {}); return { s: r.status, j: await r.json() }; }, [`/api/public/contests/${c.slug}${path}`, data]);
const cand = (await inPage('')).j.candidates[0].id;
check('vote gratuit accepté', (await inPage('/votes/free', { phone: '677' + String(Date.now()).slice(-6), choices: [{ candidateId: cand, quantity: 1 }] })).s === 201);
const types = await inPage('/ticket-types');
check('billet gratuit réservé', (await inPage('/ticket-orders', { buyerName: 'Ada', phone: '678' + String(Date.now()).slice(-6), items: [{ ticketTypeId: types.j.ticketTypes[0].id, quantity: 1 }] })).s === 201);
check('cookie d’accès illisible par JavaScript', !(await p.evaluate(() => document.cookie)).includes('votally_event'));
// La visite d'un invité autorisé ne doit pas remplir un cache servi aux autres.
const s = await (await browser.newContext()).newPage();
for (const path of ['', '/candidats', '/c/1']) {
  await s.goto(`${WEB}/${c.slug}${path}`, { waitUntil: 'load' });
  const html = await s.content();
  check(`autre visiteur, page ${path || '/'} : toujours fermée`, !html.includes(name) && !html.includes('Awa Ndi') && /Événement privé/.test(html));
}
check('aucune erreur JavaScript', !errors.length, errors.join());
await browser.close();
console.log(`\n${ok}/${total} contrôles réussis`);
process.exit(ok === total ? 0 : 1);
