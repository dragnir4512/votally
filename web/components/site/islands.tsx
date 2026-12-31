'use client';
// Îlots interactifs du mini-site : tout le reste est rendu côté serveur (rapide, lisible par les moteurs de recherche).
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api, ApiError } from '../../lib/client';
import { formatXaf, initials, mediaUrl } from '../../lib/format';
import type { Candidate, Lang } from '../../lib/types';
import type { SiteData } from '../../lib/site/model';
import type { CardKind, NavKind, PodiumKind, SheetSkin } from '../../lib/site/thematiques';
import { useLang } from '../useLang';
import VoteSheet from '../VoteSheet';
import ShareBar from '../ShareBar';
import TicketSheet from '../TicketSheet';
import { mediaLink } from '../../lib/setup';
import { groupsFromApi, groupsFromRows, isByCategory, type RankGroup } from '../../lib/ranking';

export interface Row { candidateId: string; number: number; name: string; imageKey: string | null; validVotes?: number; percent?: number; rank: number; categoryRank?: number }
type ApiRankGroup = { categoryId: string | null; categoryName: string | null; results: Row[] };
type Results = { state: 'idle' | 'loading' | 'ok' | 'hidden' | 'error'; rows: Row[] | null; groups?: RankGroup<Row>[] };

type Ctx = {
  lang: Lang; setLang: (l: Lang) => void; t: ReturnType<typeof useLang>['t']; err: ReturnType<typeof useLang>['err'];
  selected: string[]; toggle: (id: string) => void; canVote: boolean; preview: boolean; base: string; slug: string; results: Results; accent?: string; sheetSkin?: SheetSkin | null;
};
const SiteCtx = createContext<Ctx | null>(null);
const useSite = () => { const c = useContext(SiteCtx); if (!c) throw new Error('SiteProvider manquant'); return c; };

/** Résultats publics (même route que le classement), chargés une seule fois pour les cartes et le classement. */
function useResults(data: SiteData, preview: boolean, closed: boolean): Results {
  const { contest, candidates } = data;
  const [res, setRes] = useState<Results>({ state: 'idle', rows: null });
  useEffect(() => {
    if (preview) {   // aperçu : ordre des participants, sans votes inventés
      const rows = candidates.map((c, i) => ({ candidateId: c.id, number: c.number, name: c.name, imageKey: c.imageKey, rank: i + 1, categoryId: c.categoryId ?? null,
        categoryName: (data.categories ?? []).find((k) => k.id === c.categoryId)?.name ?? null, categorySortOrder: (data.categories ?? []).findIndex((k) => k.id === c.categoryId) }));
      setRes({ state: 'ok', rows, groups: groupsFromRows(rows.map((r) => ({ ...r, categoryRank: rows.filter((x) => x.categoryId === r.categoryId && x.rank <= r.rank).length }))) });
      return;
    }
    if (contest.resultsDisplay === 'hidden') { setRes({ state: 'hidden', rows: null }); return; }
    let alive = true;
    setRes((r) => (r.rows ? r : { state: 'loading', rows: null }));
    const load = () => api<{ results: Row[]; byCategory?: ApiRankGroup[] }>(`/public/contests/${contest.slug}/results`)
      .then((r) => { if (alive) setRes({ state: 'ok', rows: r.results, groups: groupsFromApi(r.byCategory) }); })
      .catch((e) => { if (alive) setRes({ state: e instanceof ApiError && e.code === 'results_hidden' ? 'hidden' : 'error', rows: null }); });
    load();
    const i = closed ? null : window.setInterval(load, 15_000);
    return () => { alive = false; if (i) window.clearInterval(i); };
  }, [contest.slug, contest.resultsDisplay, preview, candidates, closed]);
  return res;
}

export function SiteProvider({ data, base, preview = false, closed = false, accent, sheetSkin = null, children }: { data: SiteData; base: string; preview?: boolean; closed?: boolean; accent?: string;
  /** Habillage du thème pour les fenêtres de vote et de billetterie (thèmes proposés seulement). */
  sheetSkin?: SheetSkin | null; children: ReactNode }) {
  const { contest, candidates, packs } = data;
  const { lang, setLang, t, err } = useLang(contest.defaultLocale);
  const [selected, setSelected] = useState<string[]>([]);
  const [sheet, setSheet] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');
  useEffect(() => { setNow(Date.now()); setOrigin(window.location.origin); const i = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(i); }, []);
  const starts = contest.startsAt ? Date.parse(contest.startsAt) : null;
  const ends = contest.endsAt ? Date.parse(contest.endsAt) : null;
  const canVote = preview || (contest.status === 'active' && !(now !== null && starts !== null && now < starts) && !(now !== null && ends !== null && now >= ends));
  const toggle = (id: string) => setSelected((cur) => {
    if (cur.includes(id)) return cur.filter((x) => x !== id);
    if (contest.maxChoicesPerVote === 1) return [id];
    return cur.length >= contest.maxChoicesPerVote ? cur : [...cur, id];
  });
  const results = useResults(data, preview, closed);
  const chosen = useMemo(() => selected.map((id) => candidates.find((c) => c.id === id)).filter((c): c is Candidate => Boolean(c)), [selected, candidates]);
  const value: Ctx = { lang, setLang, t, err, selected, toggle, canVote, preview, base, slug: contest.slug, results, accent, sheetSkin };
  return (
    <SiteCtx.Provider value={value}>
      {children}
      {canVote && chosen.length > 0 && !sheet && (
        <div className="vs-votebar" role="region" aria-label="Sélection">
          <div className="vs-votebar-in">
            <span className="vs-votebar-who">
              {chosen.slice(0, 3).map((c) => { const src = mediaUrl(c.imageKey); return <i key={c.id} aria-hidden>{src ? <img src={src} alt="" /> : initials(c.name)}</i>; })}
              <span><strong>{chosen.length === 1 ? chosen[0]!.name : `${chosen.length} sélectionnés`}</strong>{chosen.length === 1 && <small>N° {String(chosen[0]!.number).padStart(2, '0')}</small>}</span>
            </span>
            <button type="button" className="vs-btn vs-btn-main" onClick={() => !preview && setSheet(true)} disabled={preview} title={preview ? 'Le vote est désactivé dans l’aperçu' : undefined}>
              {preview ? 'Aperçu : vote désactivé' : t('voteFor', { n: chosen.length })}
            </button>
          </div>
        </div>
      )}
      {sheet && !preview && <VoteSheet contest={contest} packs={packs} selected={chosen} lang={lang} tt={{ t, err }} shareUrl={origin ? `${origin}${base}` : ''} eventUrl={origin ? `${origin}${base}` : undefined} accent={accent} skin={sheetSkin} rankingHref={`${base}/classement${chosen[0]?.categoryId && chosen.every((c) => c.categoryId === chosen[0]!.categoryId) ? `?categorie=${encodeURIComponent(chosen[0]!.categoryId)}` : ''}`} onClose={() => setSheet(false)} />}
    </SiteCtx.Provider>
  );
}

export function LangSwitch() {
  const { lang, setLang } = useSite();
  return (
    <div className="vs-lang" role="group" aria-label="Langue / Language">
      <button type="button" aria-pressed={lang === 'fr'} onClick={() => setLang('fr')}>FR</button>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const votesText = (n: number) => `${n.toLocaleString('fr-FR')} vote${n > 1 ? 's' : ''}`;

type PShow = { number: boolean; description: boolean; search: boolean; categories: boolean; vote: boolean; votes: boolean };
/** Refonte (capture 16) : une carte de catégorie mène aux participants de cette catégorie (plus de carte décorative). */
const CATEGORY_EVENT = 'vs:category';
export function CategoryLink({ categoryId, href, className, children }: { categoryId: string; href: string; className?: string; children: ReactNode }) {
  const { preview } = useSite();
  return (
    <a className={className} href={href} onClick={(e) => {
      if (preview) { e.preventDefault(); return; }
      if (href.includes('#')) window.dispatchEvent(new CustomEvent(CATEGORY_EVENT, { detail: categoryId }));
    }}>{children}</a>
  );
}


/** Détails courts d'une fiche sur sa carte (ex. « 22 ans · Douala ») : âge et ville d'abord, jamais de texte long ni de lien. */
const FACT_KEYS = ['age', 'city', 'club', 'position', 'discipline', 'level', 'organization'] as const;
function cardFacts(profile: Record<string, unknown> | null | undefined): string {
  if (!profile) return '';
  return FACT_KEYS.map((k) => { const v = profile[k]; if (v == null || String(v).trim() === '') return null; return k === 'age' ? `${String(v).trim()} ans` : String(v).trim(); })
    .filter((x): x is string => !!x && x.length <= 40).slice(0, 2).join(' · ');
}

export function ParticipantsBlock({ candidates, categories, card, show, kindLabel, allLabel = 'Tous', maxChoices }: {
  candidates: Candidate[]; categories: { id: string; name: string }[]; card: CardKind; show: PShow; kindLabel: string; allLabel?: string; maxChoices: number;
}) {
  const { t, selected, toggle, canVote, base, preview, results } = useSite();
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  // Arrivée depuis une carte de catégorie : même page (événement) ou page /candidats?categorie=…
  useEffect(() => {
    const known = (id: unknown) => typeof id === 'string' && categories.some((k) => k.id === id);
    const fromUrl = new URLSearchParams(window.location.search).get('categorie');
    if (known(fromUrl)) setCat(fromUrl);
    const on = (e: Event) => { const id = (e as CustomEvent).detail; if (known(id)) { setCat(id); setSearch(''); } };
    window.addEventListener(CATEGORY_EVENT, on);
    return () => window.removeEventListener(CATEGORY_EVENT, on);
  }, [categories]);
  const list = useMemo(() => {
    const qy = search.trim().toLocaleLowerCase('fr');
    return candidates.filter((c) => (!cat || c.categoryId === cat) && (!qy || c.name.toLocaleLowerCase('fr').includes(qy) || String(c.number) === qy));
  }, [candidates, search, cat]);
  const usedCats = categories.filter((k) => candidates.some((c) => c.categoryId === k.id));
  const catName = (id?: string | null) => (id ? categories.find((k) => k.id === id)?.name : undefined);
  const votesOf = useMemo(() => {
    const m = new Map<string, Row>();
    // Plusieurs catégories : le rang affiché sur la carte est celui de la catégorie (lib/ranking).
    const byCat = isByCategory(results.groups ?? []);
    if (show.votes && !preview) for (const r of results.rows ?? []) m.set(r.candidateId, byCat ? { ...r, rank: r.categoryRank ?? r.rank } : r);
    return m;
  }, [results.rows, results.groups, show.votes, preview]);
  return (
    <>
      {(show.search || (show.categories && usedCats.length > 1)) && (
        <div className="vs-tools">
          {show.search && <label className="vs-search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" /></svg><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un nom ou un numéro" aria-label={`Rechercher parmi les ${kindLabel}`} /></label>}
          {show.categories && usedCats.length > 1 && (
            // Onglets par catégorie (Miss, Mister…), avec le nombre de participants de chacune.
            <div className="vs-chips vs-cat-tabs" role="tablist" aria-label="Catégories">
              <button type="button" role="tab" aria-selected={!cat} aria-pressed={!cat} onClick={() => setCat(null)}>{allLabel} <small>{candidates.length}</small></button>
              {usedCats.map((k) => <button key={k.id} type="button" role="tab" aria-selected={cat === k.id} aria-pressed={cat === k.id} onClick={() => setCat(k.id)}>{k.name} <small>{candidates.filter((c) => c.categoryId === k.id).length}</small></button>)}
            </div>
          )}
        </div>
      )}
      {canVote && show.vote && maxChoices > 1 && <p className="vs-hint">{t('selectHint', { n: maxChoices })}</p>}
      {list.length === 0 ? <p className="vs-empty">{candidates.length ? 'Aucun résultat pour cette recherche.' : preview ? 'Ajoutez des participants dans l’onglet Candidats : ils apparaîtront ici automatiquement.' : 'Les participants seront bientôt annoncés.'}</p> : (
        <ul className={`vs-people vs-cards-${card}`}>
          {list.map((c, i) => {
            const img = mediaUrl(c.imageKey); const on = selected.includes(c.id);
            const r = votesOf.get(c.id); const category = catName(c.categoryId) ?? c.kindLabel ?? undefined;
            const profile = `${base}/c/${c.number}`;
            return (
              <li key={c.id} className={`vs-person${on ? ' is-on' : ''}`} style={{ '--i': i } as CSSProperties}>
                <a className="vs-person-media" href={profile} aria-label={`Profil de ${c.name}`} tabIndex={-1}>
                  {img ? <img src={img} alt="" loading="lazy" width={480} height={600} /> : <span className="vs-person-ph" aria-hidden>{initials(c.name)}</span>}
                  {show.number && <span className="vs-person-num" aria-label={`Numéro ${c.number}`}>{card === 'frame' ? `N° ${pad(c.number)}` : pad(c.number)}</span>}
                </a>
                <div className="vs-person-body">
                  {category && <span className="vs-tag">{category}</span>}
                  <h3><a href={profile}>{c.name}</a></h3>
                  {cardFacts(c.profile) && <p className="vs-person-facts">{cardFacts(c.profile)}</p>}
                  {r && r.validVotes !== undefined && <p className="vs-person-votes"><b>{votesText(r.validVotes)}</b>{r.rank && r.validVotes > 0 ? <span> · {r.rank === 1 ? '1er' : `${r.rank}e`}</span> : null}</p>}
                  {show.description && c.description && <p className="vs-person-desc">{c.description}</p>}
                  <div className="vs-person-actions">
                    {canVote && show.vote && (
                      <button type="button" className={`vs-btn ${on ? 'vs-btn-main is-picked' : 'vs-btn-main'}`} aria-pressed={on} onClick={() => toggle(c.id)}>
                        {on ? `✓ ${t('selected')}` : t('select')}
                      </button>
                    )}
                    <a className="vs-btn vs-btn-ghost" href={profile}>Profil</a>
                    {mediaLink(c.profile) && <a className="vs-btn vs-btn-ghost vs-person-media-link" href={mediaLink(c.profile)!} target="_blank" rel="noopener noreferrer">{/spotify|soundcloud|audiomack|boomplay|deezer|music/i.test(mediaLink(c.profile)!) ? 'Écouter' : 'Voir la vidéo'}</a>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const rankLabel = (n: number) => (n === 1 ? <>1<sup>er</sup></> : <>{n}<sup>e</sup></>);
function Crown() { return <svg className="vs-crown" viewBox="0 0 32 20" aria-hidden="true"><path d="M2 18h28M3 15 1 4l8 6 7-9 7 9 8-6-2 11z" /></svg>; }

/** Classement : podium propre à la thématique, puis la liste (complète sur la page Classement). */
export function RankingBlock({ podium, limit, final = false, closed, full = false }: { podium: PodiumKind; limit: number; final?: boolean; closed: boolean; full?: boolean }) {
  const { preview, t, results } = useSite();
  if (final && !closed && !preview) return <p className="vs-empty">Les résultats officiels seront publiés à la clôture.</p>;
  if (results.state === 'hidden') return <p className="vs-empty">{t('resultsHidden')}</p>;
  if (results.state === 'error') return <p className="vs-empty">Classement momentanément indisponible.</p>;
  if (!results.rows) return <p className="vs-empty" aria-busy="true">{t('loading')}</p>;
  if (!results.rows.length) return <p className="vs-empty">{t('noResults')}</p>;
  return <RankingTabs podium={podium} limit={limit} full={full} />;
}

/**
 * Classement : unique, ou un classement par catégorie (onglets Miss, Mister, Meilleur artiste…) dès que l'événement
 * a au moins deux catégories — jamais de classement « général » qui mélangerait des catégories (lib/ranking).
 */
function RankingTabs({ podium, limit, full }: { podium: PodiumKind; limit: number; full: boolean }) {
  const { results, base, preview } = useSite();
  const [tab, setTab] = useState<string | null>(null);
  const groups = results.groups ?? [];
  if (!isByCategory(groups)) return <RankingBoard rows={results.rows!} podium={podium} limit={limit} full={full} total={results.rows!.length} />;
  const wanted = tab ?? (typeof window !== 'undefined' && !preview ? new URLSearchParams(window.location.search).get('categorie') : null);
  const group = groups.find((g) => g.key === wanted) ?? groups[0]!;
  return <>
    <div className="vs-chips vs-cat-tabs results-tabs" role="tablist" aria-label="Classement par catégorie">
      {groups.map((g) => <button key={g.key} type="button" role="tab" aria-selected={group.key === g.key} aria-pressed={group.key === g.key} onClick={() => setTab(g.key)}>{g.name}</button>)}
    </div>
    <p className="vs-hint">Chaque catégorie a son propre classement.</p>
    <RankingBoard key={group.key} rows={group.results} podium={podium} limit={limit} full={full} total={group.results.length}
      moreHref={!full && group.categoryId ? `${base}/classement?categorie=${encodeURIComponent(group.categoryId)}` : undefined} />
  </>;
}

/** Spotlight : quand l'ordre change, chaque ligne glisse vers sa nouvelle place (jamais si l'appareil demande moins d'animations). */
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
function useReorder(ref: React.RefObject<HTMLDivElement | null>, on: boolean, order: string) {
  const seen = useRef(new Map<string, { x: number; y: number }>());
  useIsoLayoutEffect(() => {
    if (!on || !ref.current) return;
    const root = ref.current.getBoundingClientRect(); const next = new Map<string, { x: number; y: number }>();
    const calm = typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
      const r = el.getBoundingClientRect(); const at = { x: r.left - root.left, y: r.top - root.top }; const old = seen.current.get(el.dataset.flip!);
      next.set(el.dataset.flip!, at);
      if (old && !calm && (Math.abs(old.x - at.x) > 1 || Math.abs(old.y - at.y) > 1)) el.animate?.([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
    seen.current = next;
  }, [ref, on, order]);
}

function RankingBoard({ rows: all, podium, limit, full, total, moreHref }: { rows: Row[]; podium: PodiumKind; limit: number; full: boolean; total: number; moreHref?: string }) {
  const { preview } = useSite();
  const rows = full ? all : all.slice(0, limit);
  // Tableau (Horizon) : tous les rangs dans la même grille, avec la part de votes quand l'organisateur la rend publique.
  const table = podium === 'table';
  const top = table ? [] : rows.slice(0, 3); const rest = table ? rows : rows.slice(3);
  const sum = table ? all.reduce((n, r) => n + (r.validVotes ?? 0), 0) : 0;
  const share = (r: Row) => (r.percent !== undefined ? r.percent : r.validVotes !== undefined && sum > 0 ? Math.round((r.validVotes / sum) * 1000) / 10 : null);
  const board = useRef<HTMLDivElement>(null);
  useReorder(board, podium === 'stagelight', rows.map((r) => r.candidateId).join());
  // Aucun vote : pas de podium où tout le monde serait « 1er ». Le classement attend le premier vote.
  if (!preview && all.length > 0 && all.every((r) => (r.validVotes ?? r.percent) === 0)) return <p className="vs-empty">Pas encore de votes. Le classement apparaîtra dès le premier vote validé.</p>;
  const metric = (r: Row) => (r.validVotes !== undefined ? votesText(r.validVotes) : r.percent !== undefined ? `${r.percent} %` : null);
  const avatar = (r: Row, size: number) => { const src = mediaUrl(r.imageKey); return src ? <img src={src} alt="" loading="lazy" width={size} height={size} /> : <span className="vs-ph" aria-hidden>{initials(r.name)}</span>; };
  // Disposition visuelle 2 · 1 · 3 pour les podiums « physiques », ordre naturel pour les autres (lecture d'écran : toujours 1, 2, 3).
  const visual = podium === 'arches' || podium === 'steps' || podium === 'medals' || podium === 'stagelight' || podium === 'sober';
  return (
    <div ref={board} className={`vs-rank vs-podium-${podium}`}>
      {top.length > 0 && (
        <ol className={`vs-podium${visual && top.length === 3 ? ' is-centered' : ''}`} aria-label="Podium">
          {top.map((r, i) => (
            // La place (1re, 2e, 3e position) pilote la disposition ; le rang affiché reste celui de l'API (ex aequo compris).
            <li key={r.candidateId} className={`vs-podium-item is-${i + 1}`} data-rank={r.rank} data-flip={r.candidateId}>
              {podium === 'arches' && i === 0 && <Crown />}
              <div className="vs-podium-media">{avatar(r, 320)}</div>
              <div className="vs-podium-text">
                <span className="vs-podium-rank">{podium === 'numerals' ? pad(r.rank) : rankLabel(r.rank)}</span>
                <strong>{r.name}</strong>
                <small>N° {pad(r.number)}{metric(r) ? ` · ${metric(r)}` : ''}</small>
              </div>
              {podium === 'steps' && <span className="vs-step" aria-hidden />}
            </li>
          ))}
        </ol>
      )}
      {rest.length > 0 && (
        <ol className="vs-rank-list" start={table ? 1 : 4}>
          {rest.map((r) => (
            <li key={r.candidateId} data-rank={r.rank} data-flip={r.candidateId}>
              <span className="vs-rank-n">{pad(r.rank)}</span>
              <span className="vs-rank-av">{avatar(r, 64)}</span>
              <span className="vs-rank-name"><b>{r.name}</b><small>N° {pad(r.number)}</small></span>
              {table && share(r) !== null && <span className="vs-rank-share" aria-hidden="true"><i style={{ width: `${share(r)}%` }} /></span>}
              {metric(r) && <em>{metric(r)}{table && r.validVotes !== undefined && share(r) !== null && <small>{share(r)!.toLocaleString('fr-FR')} %</small>}</em>}
            </li>
          ))}
        </ol>
      )}
      {!full && total > rows.length && (moreHref
        ? <p className="vs-rank-more"><a href={moreHref}>+ {total - rows.length} autres dans cette catégorie</a></p>
        : <p className="vs-rank-more">+ {total - rows.length} autres au classement complet</p>)}
    </div>
  );
}

export function Countdown({ target, label, compact = false }: { target: string; label: string; compact?: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, []);
  const ms = Math.max(0, Date.parse(target) - (now ?? Date.parse(target)));
  const s = Math.floor(ms / 1000);
  const parts = [[Math.floor(s / 86400), compact ? 'j' : 'jours'], [Math.floor((s % 86400) / 3600), compact ? 'h' : 'heures'], [Math.floor((s % 3600) / 60), 'min'], [s % 60, 's']] as const;
  return (
    <div className={`vs-countdown${compact ? ' is-compact' : ''}`} role="timer" aria-label={label}>
      {parts.map(([v, l]) => <div key={l}><strong suppressHydrationWarning>{now === null ? '--' : String(v).padStart(2, '0')}</strong><small>{l}</small></div>)}
    </div>
  );
}

export function ShareBlock({ text }: { text: string }) {
  const { t, base } = useSite();
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(window.location.origin + (base || '/')), [base]);
  return url ? <ShareBar url={url} text={text} t={t} /> : null;
}

export function TicketButton({ priceFrom }: { priceFrom: number | null }) {
  const { slug, preview, lang, accent, sheetSkin } = useSite();
  if (preview) return <span className="vs-btn vs-btn-main" aria-disabled="true">Acheter un billet{priceFrom ? ` · dès ${formatXaf(priceFrom, lang)}` : ''}</span>;
  return <div className="vs-ticket-action"><TicketSheet slug={slug} lang={lang} accent={accent} skin={sheetSkin} buttonClassName="vs-btn vs-btn-main lg" /></div>;
}

export interface NavEntry { href: string; label: string; current?: boolean; icon?: 'home' | 'people' | 'podium' | 'ticket' | 'info' }
function NavIcon({ name }: { name: NonNullable<NavEntry['icon']> | 'menu' }) {
  const d: Record<string, string> = {
    home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6',
    podium: 'M9 9h6v11H9zM3 13h6v7H3zM15 15h6v5h-6zM12 3l1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1L9 5.3l2-.3z', ticket: 'M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM14 6v12',
    info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7.5v.5', menu: 'M4 7h16M4 12h16M4 17h10',
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d[name]} /></svg>;
}

/**
 * Navigation du mini-site : barre d'en-tête, menu plein écran (seulement des rubriques qui ont un contenu)
 * et, selon la thématique, une barre d'onglets en bas de l'écran sur mobile.
 */
export function SiteNav({ kind, brand, entries, tabs, cta, showLang, sticky, over = false, footer }: {
  kind: NavKind; brand: ReactNode; entries: NavEntry[]; tabs: NavEntry[]; cta: { href: string; label: string } | null;
  showLang: boolean; sticky: boolean; /** En-tête posé sur la photo d'accueil (Spotlight) : opaque dès que la page défile. */ over?: boolean; footer: { title: string; status: string; socials: [string, string][] };
}) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!over) return;
    const on = () => setScrolled(window.scrollY > 24);
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [over]);
  const wide = kind === 'bar' || kind === 'clear' || kind === 'double';
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); openerRef.current?.focus(); };
  }, [open]);
  const openMenu = (e: React.MouseEvent<HTMLElement>) => { openerRef.current = e.currentTarget; setOpen(true); };
  const burger = (
    <button type="button" className="vs-burger" aria-expanded={open} aria-controls="vs-overlay" onClick={openMenu}>
      <span className="vs-sr">Ouvrir le menu</span><i aria-hidden /><i aria-hidden /><i aria-hidden />
    </button>
  );
  return (
    <>
      <header className={`vs-header vs-header-${wide && kind !== 'bar' ? `bar vs-header-${kind}` : kind}${sticky ? ' is-sticky' : ''}${over ? ' is-over' : ''}${scrolled ? ' is-scrolled' : ''}`}>
        <div className="vs-wrap vs-header-in">
          {kind === 'overlay' && burger}
          {brand}
          {wide && entries.length > 1 && (
            <nav className="vs-header-links" aria-label="Navigation du site"><ul>
              {entries.slice(0, 6).map((e) => <li key={e.href}><a href={e.href} aria-current={e.current ? 'page' : undefined}>{e.label}</a></li>)}
            </ul></nav>
          )}
          <div className="vs-header-actions">
            {showLang && <LangSwitch />}
            {cta && <a className="vs-btn vs-btn-main sm" href={cta.href}>{cta.label}</a>}
            {kind !== 'overlay' && burger}
          </div>
        </div>
      </header>
      <div id="vs-overlay" className={`vs-overlay${open ? ' is-open' : ''}`} role="dialog" aria-modal="true" aria-label="Menu" hidden={!open}
        onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
        <div className="vs-overlay-top">
          <button ref={closeRef} type="button" className="vs-overlay-close" onClick={() => setOpen(false)}><span className="vs-sr">Fermer le menu</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg></button>
          {brand}
        </div>
        <nav aria-label="Menu principal"><ol>
          {entries.map((e, i) => <li key={e.href} style={{ '--i': i } as CSSProperties}><a href={e.href} aria-current={e.current ? 'page' : undefined}>{e.label}</a></li>)}
        </ol></nav>
        <div className="vs-overlay-foot">
          <strong>{footer.title}</strong><span>{footer.status}</span>
          {footer.socials.length > 0 && <ul>{footer.socials.map(([l, u]) => <li key={l}><a href={u} target="_blank" rel="noopener noreferrer">{l}</a></li>)}</ul>}
        </div>
      </div>
      {kind === 'tabs' && tabs.length > 0 && (
        <nav className="vs-tabs" aria-label="Raccourcis">
          {tabs.map((e) => <a key={e.href} href={e.href} aria-current={e.current ? 'page' : undefined}><NavIcon name={e.icon ?? 'info'} /><span>{e.label}</span></a>)}
          <button type="button" onClick={openMenu} aria-expanded={open} aria-controls="vs-overlay"><NavIcon name="menu" /><span>Menu</span></button>
        </nav>
      )}
    </>
  );
}
