// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SiteRenderer from '../components/site/SiteRenderer';
import SiteEditor from '../components/editor/SiteEditor';
import { addSection, applyTheme, cleanDoc, commit, initHistory, moveSection, redo, removeSection, setContent, setSetting, undo, type Doc } from '../lib/site/editor-state';
import { thematiqueFor, universeOf } from '../lib/site/thematiques';
import { contrast, designVars, fontsHref, onColor, resolveSite, type Design, type SiteData, type Theme } from '../lib/site/model';

// Phase 3 — Générateur de mini-sites : modèle, historique de l'éditeur, rendu des 8 structures, éditeur.

const design = (over: Partial<Design> = {}): Design => ({
  colors: { primary: '#B4232A', accent: '#1F2A44', background: '#F6F1E7', surface: '#FFFFFF', text: '#1B1A17' }, fonts: { heading: 'Fraunces', body: 'Lora' },
  textScale: 'large', headingCase: 'normal', radius: 'none', borderWidth: 1, shadow: 'none', spacing: 'airy', buttonStyle: 'sharp', cardStyle: 'bordered',
  iconStyle: 'line', animation: 'subtle', effects: { grain: true, glow: false, pattern: 'none' }, width: 'normal', ...over });
const CODES = ['editorial', 'premium', 'minimal', 'sport', 'artistic', 'institutional', 'spotlight', 'dynamic'];
const themes: Theme[] = CODES.map((code, i) => ({ code, label: { fr: code }, description: { fr: `Thème ${code}` }, sortOrder: i,
  defaults: { design: design({ buttonStyle: i % 2 ? 'pill' : 'sharp' }), layouts: { hero: ['editorial', 'centered', 'centered', 'poster', 'split', 'split', 'fullscreen', 'split'][i]!, participants: 'grid' } } }));

const mainThemes: Theme[] = ['signature', 'cinematic', 'horizon', 'glamour'].map((code, i) => ({ ...themes[0]!, code, label: { fr: code }, sortOrder: i - 4 }));

const data: SiteData = {
  contest: { id: 'c1', name: 'Miss Douala 2027', slug: 'miss-douala', description: 'La plus belle soirée de l’année.', rules: 'Un vote par jour.', organizerName: 'Agence Lumière',
    status: 'active', voteType: 'paid', votePriceXaf: 100, currency: 'XAF', startsAt: null, endsAt: null, maxChoicesPerVote: 1, freeVotesPerPeriod: 0, freeVotePeriodHours: 24,
    resultsDisplay: 'realtime', defaultLocale: 'fr', theme: {}, bannerKey: null, siteContent: { tagline: 'Élégance et audace', contactEmail: 'contact@miss.cm' } },
  candidates: [
    { id: 'a', number: 1, name: 'Awa', description: 'Étudiante', imageKey: null, kind: 'candidate', categoryId: null },
    { id: 'b', number: 2, name: 'Bella', description: null, imageKey: null, kind: 'candidate', categoryId: null },
  ],
  packs: [], categories: [], media: [{ id: 'm1', kind: 'video', uploadKey: null, videoUrl: 'https://youtu.be/dQw4w9WgXcQ', caption: 'Teaser', participantId: null, sortOrder: 1 }], ticketTypes: [],
};
const sections: Doc['sections'] = [
  { key: 'en-tete', kind: 'header', isVisible: true, layout: 'default', content: {} },
  { key: 'accueil', kind: 'hero', isVisible: true, layout: 'default', content: {} },
  { key: 'participants', kind: 'participants', isVisible: true, layout: 'default', content: {} },
  { key: 'videos', kind: 'videos', isVisible: true, layout: 'default', content: {} },
  { key: 'faq', kind: 'faq', isVisible: false, layout: 'accordion', content: { items: [{ title: 'Question cachée', text: 'R' }] } },
  { key: 'pied', kind: 'footer', isVisible: true, layout: 'default', content: {} },
];
const doc: Doc = { version: 1, themeCode: 'editorial', settings: { design: {}, identity: {}, seo: {}, nav: {} }, sections };

describe('Modèle du site', () => {
  it('contraste, couleur lisible, polices et variables de design', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(onColor('#FFD400')).toBe('#111111');
    expect(onColor('#0B4F8A')).toBe('#FFFFFF');
    expect(fontsHref(design())).toContain('family=Fraunces');
    expect(fontsHref(design({ fonts: { heading: 'system', body: 'system' } }))).toBeNull();
    const vars = designVars(design({ colors: { primary: 'red;}body{x', accent: '#000000', background: '#FFFFFF', surface: '#FFFFFF', text: '#000000' } })) as Record<string, string>;
    expect(vars['--vs-primary']).toBe('#D71920');                 // valeur non hexadécimale refusée
  });
  it('fusionne thème et réglages, applique les dispositions du thème, retire les sections masquées', () => {
    const r = resolveSite(themes[3]!, { ...doc.settings, design: { colors: { primary: '#112233' } } }, sections);
    expect(r.design.colors.primary).toBe('#112233');
    expect(r.design.colors.text).toBe('#1B1A17');
    expect(r.sections.find((s) => s.kind === 'hero')!.layout).toBe('poster');
    expect(r.sections.some((s) => s.kind === 'faq')).toBe(false);
  });
});

describe('Historique et opérations de l’éditeur', () => {
  it('regroupe la frappe, annule, rétablit', () => {
    let h = initHistory(doc);
    h = commit(h, setContent(h.present, 'accueil', 'title', 'S'), 'title', 1000);
    h = commit(h, setContent(h.present, 'accueil', 'title', 'Soirée'), 'title', 1500);   // même champ, < 1 s : regroupé
    expect(h.past).toHaveLength(1);
    h = commit(h, moveSection(h.present, 2, 3), '', 1600);
    expect(h.present.sections[3]!.key).toBe('participants');
    h = undo(h); expect(h.present.sections[2]!.key).toBe('participants');
    h = undo(h); expect(h.present.sections[1]!.content.title).toBeUndefined();
    h = redo(h); expect(h.present.sections[1]!.content.title).toBe('Soirée');
  });
  it('ajoute avant le pied de page, supprime, vide = automatique, thème appliqué en gardant les contenus', () => {
    const { doc: d1, key } = addSection(doc, 'teams');
    expect(d1.sections[d1.sections.length - 2]!).toMatchObject({ key, kind: 'participants', content: { filterKind: 'team' } });
    expect(removeSection(d1, key).sections).toHaveLength(sections.length);
    const d2 = setContent(setContent(doc, 'accueil', 'title', 'X'), 'accueil', 'title', '');
    expect('title' in d2.sections[1]!.content).toBe(false);
    const d3 = applyTheme(setSetting(setContent(doc, 'accueil', 'title', 'Gala'), ['design', 'radius'], 'full'), 'sport');
    expect(d3.themeCode).toBe('sport'); expect(d3.settings.design).toEqual({}); expect(d3.sections[1]!.content.title).toBe('Gala');
    expect(d3.sections.every((s) => s.layout === 'default')).toBe(true);
    const clean = cleanDoc(setSetting(setContent(doc, 'accueil', 'subtitle', '   '), ['seo', 'title'], 'Titre'));
    expect(clean.sections[1]!.content).toEqual({}); expect(clean.settings.seo).toEqual({ title: 'Titre' });
  });
});

describe('Rendu des mini-sites', () => {
  afterEach(() => cleanup());
  it.each(CODES)('thème %s : structure propre, données de l’événement, sections masquées absentes', (code) => {
    const theme = themes.find((t) => t.code === code)!;
    const site = resolveSite(theme, doc.settings, sections);
    const { container } = render(<SiteRenderer site={site} data={data} base="/miss-douala" />);
    const root = container.firstElementChild!;
    expect(root.className).toContain(`vs-theme-${code}`);
    expect(container.querySelector('h1')!.textContent).toContain('Douala');          // titre = nom de l'événement
    expect(container.textContent).toContain('Élégance et audace');                     // accroche saisie à la création
    expect(screen.getAllByText('Awa').length).toBeGreaterThan(0);                       // participants réels
    expect(container.querySelector('iframe')!.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(container.textContent).not.toContain('Question cachée');
    // La thématique (univers « événement » faute de type) fixe la structure du hero.
    const th = thematiqueFor(universeOf(undefined, undefined), code);
    expect(root.getAttribute('data-thematique')).toBe(th.id);
    expect(container.querySelector(`.vs-hero.vs-hero-${th.hero}`)).not.toBeNull();
    cleanup();
  });
  it('pages historiques : /reglement affiche le règlement, /candidats seulement les participants', () => {
    const site = resolveSite(themes[0]!, doc.settings, sections);
    const { container } = render(<SiteRenderer site={site} data={data} base="/miss-douala" page="rules" />);
    expect(container.textContent).toContain('Un vote par jour.');
    expect(container.querySelector('.vs-hero')).toBeNull();
    cleanup();
    const r = render(<SiteRenderer site={site} data={data} base="/miss-douala" page="candidates" />);
    expect(r.container.querySelectorAll('.vs-sec')).toHaveLength(1);
  });
  it('sélection et barre de vote ; aperçu : vote désactivé', () => {
    const site = resolveSite(themes[0]!, doc.settings, sections);
    render(<SiteRenderer site={site} data={data} base="/miss-douala" preview />);
    fireEvent.click(screen.getAllByRole('button', { name: /Choisir/ })[0]!);
    const bar = document.querySelector('.vs-votebar button') as HTMLButtonElement;
    expect(bar.textContent).toContain('Aperçu : vote désactivé');
    expect(bar.disabled).toBe(true);
  });
});

describe('Éditeur', () => {
  let saved: any[];
  beforeEach(() => {
    saved = [];
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('confirm', () => true);
    Element.prototype.scrollIntoView = () => undefined;
    let version = 1;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
      if (key === 'GET /contests/c1/website') return new Response(JSON.stringify({ website: { ...doc, publishedVersion: null, publishedAt: null, customDomain: null, domainToken: null, domainVerifiedAt: null, hasUnpublishedChanges: true }, themes: [...mainThemes, ...themes], data, myRole: 'owner' }));
      if (key === 'PUT /contests/c1/website') { saved.push(JSON.parse(String(init!.body))); return new Response(JSON.stringify({ version: ++version })); }
      if (key === 'POST /contests/c1/website/publish') return new Response(JSON.stringify({ publishedVersion: version, publishedAt: new Date().toISOString() }));
      return new Response(JSON.stringify({ error: { code: 'nf', message: key } }), { status: 404 });
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('modifie un titre, enregistre automatiquement, annule, prévisualise puis applique un thème et publie', async () => {
    render(<SiteEditor id="c1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sections' }));
    await screen.findByText('Glissez pour réorganiser, cliquez pour modifier. Les champs laissés vides se remplissent avec les données de l’événement.');
    fireEvent.click(screen.getAllByRole('button', { name: /Hero/ })[0]!);
    fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'La grande finale' } });
    await waitFor(() => expect(document.querySelector('.se-canvas h1')!.textContent).toBe('La grande finale'), { timeout: 500 });
    await waitFor(() => expect(saved.at(-1)?.sections[1].content.title).toBe('La grande finale'), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(document.querySelector('.se-canvas h1')!.textContent).toBe('Miss Douala 2027');
    fireEvent.click(screen.getByRole('tab', { name: 'Thème' }));
    const page = () => document.querySelector('.se-canvas .vs-page')!;
    expect(page().getAttribute('data-thematique')).toBe('evenement-classique');
    // Aperçu : le canevas change, le document enregistré non.
    fireEvent.click(screen.getAllByRole('button', { name: 'Prévisualiser' })[0]!);
    expect(page().getAttribute('data-thematique')).toBe('signature');
    fireEvent.click(screen.getByRole('button', { name: 'Fermer l’aperçu' }));
    expect(page().getAttribute('data-thematique')).toBe('evenement-classique');
    fireEvent.click(screen.getAllByRole('button', { name: 'Appliquer' })[1]!);    // Spotlight (code cinematic) ; la carte appliquée n'a pas de boutons
    expect(page().getAttribute('data-thematique')).toBe('spotlight');
    expect(page().className).toContain('vs-theme-cinematic');
    fireEvent.click(screen.getByRole('tab', { name: 'Publier' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mobile' })[0]!);
    expect((document.querySelector('.se-canvas') as HTMLElement).style.width).toBe('390px');
    fireEvent.click(screen.getByRole('button', { name: 'Publier' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publier le site' }));
    expect((await screen.findAllByText('Site publié')).length).toBeGreaterThan(0);
    expect(saved.at(-1).themeCode).toBe('cinematic');
  }, 10_000);
});

describe('Phase 8 — bouton « Acheter un billet » du mini-site', () => {
  const offer = { id: 't1', name: 'Standard', description: null, priceXaf: 5000, capacity: null, accessConditions: null, salesStartAt: null } as any;
  const selling = { ...data, contest: { ...data.contest, ticketSalesState: 'open' as const }, ticketTypes: [offer], ticketingEnabled: true } as any;   // comme l'API publique
  it('n’est proposé que si le site a une section Billets ; sinon, aucun lien mort', () => {
    const without = resolveSite(themes[0]!, doc.settings, sections);
    const a = render(<SiteRenderer site={without} data={selling} base="/miss-douala" />);
    expect(a.queryByText('Acheter un billet')).toBeNull();
    a.unmount();
    const withTickets = resolveSite(themes[0]!, doc.settings, [...sections.slice(0, -1), { key: 'billetterie', kind: 'tickets', isVisible: true, layout: 'default', content: {} }, sections.at(-1)!]);
    const b = render(<SiteRenderer site={withTickets} data={selling} base="/miss-douala" />);
    expect(b.getByText('Acheter un billet').closest('a')!.getAttribute('href')).toBe('#billetterie');
    b.unmount();
  });
  it('vente fermée ou événement annulé : plus aucun bouton d’achat', () => {
    const withTickets = resolveSite(themes[0]!, doc.settings, [...sections.slice(0, -1), { key: 'billetterie', kind: 'tickets', isVisible: true, layout: 'default', content: {} }, sections.at(-1)!]);
    const a = render(<SiteRenderer site={withTickets} data={{ ...selling, contest: { ...selling.contest, status: 'closed', cancelledAt: '2027-01-01T00:00:00Z', ticketSalesState: 'cancelled' } }} base="/miss-douala" />);
    expect(a.queryByText(/Acheter un billet/)).toBeNull();
  });
});
