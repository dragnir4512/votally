#!/usr/bin/env node
// Jeu de données de démonstration COMPLET (phase 7) créé via l'API réelle, hors production :
//   node scripts/seed-showcase.mjs          (API_URL par défaut http://localhost:3000)
// Crée un organisateur, plusieurs événements de types et catégories différents, des participants,
// des votes gratuits et payants (simulateur de paiement), des offres de billetterie et des billets vendus.
// Aucune donnée n'est inventée côté interface : tout passe par les mêmes routes que l'application.
const API = process.env.API_URL ?? 'http://localhost:3000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
// Données FICTIVES : uniquement contre une API locale, jamais contre une base de production.
if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(API)) {
  console.error(`Refusé : ce script crée des données fictives et ne s'exécute que contre une API locale (API_URL=${API}).`);
  process.exit(1);
}

let ipSeq = 10;
const nextIp = () => `10.77.${Math.floor(ipSeq / 250) % 250}.${(ipSeq++ % 250) + 1}`;   // limites par IP : une IP par appel public

async function call(path, { method = 'POST', body, cookie } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return { json, res };
}

let phoneSeq = 0;
const phone = () => `69${String(1000000 + Math.floor(Math.random() * 8000000) + (phoneSeq++)).slice(0, 7)}`;
const day = 86_400_000;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * day).toISOString();

const email = process.env.SHOWCASE_EMAIL ?? `organisateur-${Math.random().toString(36).slice(2, 7)}@votally.test`;
const password = 'Motdepasse1';
const reg = await call('/auth/register', { body: { email, password, fullName: 'Awa Ndongo', acceptTerms: true } });
if (!reg.json.devCode) throw new Error('devCode absent : l\'API tourne-t-elle en mode production ?');
const ver = await call('/auth/verify', { body: { email, code: reg.json.devCode } });
const cookie = ver.res.headers.get('set-cookie').split(';')[0];

const events = [
  {
    body: { name: 'Miss Littoral 2026', organizerName: 'Comité Miss Littoral', eventType: 'beauty_pageant', categoryCode: 'beaute',
      voteType: 'mixed', votePriceXaf: 100, maxChoicesPerVote: 1, startsAt: iso(-6), endsAt: iso(19),
      description: 'Élection de la plus belle ambassadrice de la région du Littoral.\nLe public vote gratuitement une fois par jour ou soutient sa candidate par Mobile Money.',
      rules: 'Un vote gratuit par numéro toutes les 24 h. Les votes payants sont définitifs et non remboursables. Le classement final combine le vote du public et la note du jury.',
      siteContent: { tagline: 'Le public couronne sa reine', location: 'Douala, Cameroun' } },
    candidates: ['Awa Mbappé', 'Brenda Tchoua', 'Chantal Nkoulou', 'Diane Fotso', 'Estelle Ndzié', 'Flore Atangana'],
    packs: [[10, 900], [50, 4000]], paidVotes: [[0, 60], [1, 35], [2, 20], [0, 25], [3, 12]], freeVotes: [0, 1, 1, 2, 4, 5, 0, 3],
    tickets: [{ name: 'Standard', description: 'Accès à la soirée de couronnement', priceXaf: 5000, capacity: 300 },
      { name: 'VIP', description: 'Carré VIP et cocktail', priceXaf: 25000, capacity: 40, maxPerOrder: 4 }], sold: [[0, 3], [1, 2], [0, 2]],
  },
  {
    body: { name: 'Douala Music Awards', organizerName: 'DMA Productions', eventType: 'awards', categoryCode: 'musique',
      voteType: 'paid', votePriceXaf: 200, maxChoicesPerVote: 1, startsAt: iso(-3), endsAt: iso(26),
      description: 'Les récompenses de la scène musicale urbaine camerounaise, votées par le public.',
      rules: 'Votes payants uniquement, 200 FCFA le vote. Les résultats sont affichés en temps réel.',
      siteContent: { tagline: 'La scène urbaine récompensée par son public', location: 'Palais des Sports, Douala' } },
    candidates: ['Kocee Jr', 'Nadia Belle', 'Le Collectif 237', 'Mani Bella K', 'Tenor Voice'],
    packs: [[10, 1800]], paidVotes: [[1, 40], [0, 30], [2, 22], [3, 15], [1, 18]], freeVotes: [],
    tickets: [{ name: 'Pass soirée', description: 'Accès à la cérémonie', priceXaf: 10000, capacity: 500 }], sold: [[0, 4]],
  },
  {
    body: { name: 'Coupe inter-quartiers de Bonabéri', organizerName: 'Association Sportive Bonabéri', eventType: 'sport', categoryCode: 'sport',
      voteType: 'free', votePriceXaf: 0, maxChoicesPerVote: 1, freeVotesPerPeriod: 1, freeVotePeriodHours: 24, startsAt: iso(-2), endsAt: iso(12),
      description: 'Le tournoi de football des quartiers de Bonabéri. Votez pour l\'équipe la plus fair-play.',
      rules: 'Un vote gratuit par numéro toutes les 24 h.',
      siteContent: { tagline: 'Le prix du fair-play décerné par les supporters', location: 'Stade de Bonabéri' } },
    candidates: ['Lions de Bonabéri', 'Aigles de Akwa', 'Panthères de Deïdo', 'Requins de Bali'],
    packs: [], paidVotes: [], freeVotes: [0, 0, 1, 2, 0, 3, 1, 0, 2],
  },
  {
    body: { name: 'Prix Talents Étudiants 2026', organizerName: 'Bureau des étudiants', eventType: 'talent_show', categoryCode: 'talents',
      voteType: 'mixed', votePriceXaf: 100, maxChoicesPerVote: 2, startsAt: iso(4), endsAt: iso(30),
      description: 'Chant, danse, slam : les talents du campus se présentent au public.',
      rules: 'Un vote gratuit par numéro et par jour. Les votes ouvrent le jour de la grande audition.',
      siteContent: { tagline: 'Le campus a du talent', location: 'Université de Yaoundé I' } },
    candidates: ['Inès (chant)', 'Junior (slam)', 'Duo Kamer (danse)', 'Rita (piano)'],
    packs: [[10, 900]], paidVotes: [], freeVotes: [],
  },
  {
    body: { name: 'Élection du bureau BDE 2025', organizerName: 'BDE ESSEC Douala', eventType: 'election', categoryCode: 'education',
      voteType: 'free', votePriceXaf: 0, maxChoicesPerVote: 1, startsAt: iso(-20), endsAt: iso(30),
      description: 'Élection du bureau des étudiants pour l\'année académique.',
      rules: 'Un vote par numéro toutes les 24 h. Résultats publiés à la clôture.', resultsDisplay: 'on_close',
      siteContent: { tagline: 'Choisissez votre bureau', location: 'Campus ESSEC Douala' } },
    candidates: ['Liste Horizon', 'Liste Unité'],
    packs: [], paidVotes: [], freeVotes: [0, 1, 0, 0, 1, 0], close: true,
  },
];

const created = [];
for (const ev of events) {
  const { json: { contest } } = await call('/contests', { cookie, body: ev.body });
  const { json: { candidates } } = await call(`/contests/${contest.id}/candidates`, { cookie, body: ev.candidates.map((name, i) => ({ name, description: `${ev.body.name} — n°${i + 1}` })) });
  for (const [votesCount, priceXaf] of ev.packs) await call(`/contests/${contest.id}/packs`, { cookie, body: { votesCount, priceXaf } });
  const types = [];
  for (const t of ev.tickets ?? []) types.push((await call(`/contests/${contest.id}/ticket-types`, { cookie, body: t })).json.ticketType);
  await call(`/contests/${contest.id}/actions/activate`, { cookie });
  if (types.length) await call(`/contests/${contest.id}/ticketing`, { method: 'PATCH', cookie, body: { enabled: true } });
  const live = new Date(ev.body.startsAt).getTime() <= Date.now();
  if (live) {
    for (const i of ev.freeVotes) await call(`/public/contests/${contest.slug}/votes/free`, { body: { phone: phone(), choices: [{ candidateId: candidates[i].id, quantity: 1 }] } });
    for (const [i, quantity] of ev.paidVotes) {
      const { json: order } = await call(`/public/contests/${contest.slug}/orders`, { body: { method: 'mtn_momo', phone: phone(), choices: [{ candidateId: candidates[i].id, quantity }] } });
      await call(`/dev/mock-pay/orders/${order.reference}`, { body: {} });
    }
  }
  for (const [i, quantity] of ev.sold ?? []) {
    const { json: order } = await call(`/public/contests/${contest.slug}/ticket-orders`, { body: { buyerName: 'Joël Kamga', phone: phone(), method: 'orange_money', items: [{ ticketTypeId: types[i].id, quantity }] } });
    await call(`/dev/mock-pay/ticket-orders/${order.reference}`, { body: {} });
  }
  if (ev.close) await call(`/contests/${contest.id}/actions/close`, { cookie });
  created.push(contest);
}

// Un brouillon, pour l'espace organisateur
await call('/contests', { cookie, body: { name: 'Festival Ngondo Live', organizerName: 'Comité Ngondo', eventType: 'festival', categoryCode: 'culture',
  description: 'Concerts et arts traditionnels sur les berges du Wouri.', siteContent: { location: 'Douala' } } });

console.log('\n✔ Jeu de démonstration créé');
for (const c of created) console.log(`  ${c.name.padEnd(36)} ${WEB}/${c.slug}`);
console.log(`  Découverte : ${WEB}/evenements`);
console.log(`  Organisateur : ${email} / ${password}\n`);
