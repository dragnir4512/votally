'use client';
// Îlots interactifs du mini-site : tout le reste est rendu côté serveur (rapide, lisible par les moteurs de recherche).
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from '../../lib/client';
import { formatXaf, initials, mediaUrl } from '../../lib/format';
import type { Candidate, Lang } from '../../lib/types';
import type { SiteData } from '../../lib/site/model';
import { useLang } from '../useLang';
import VoteSheet from '../VoteSheet';
import ShareBar from '../ShareBar';
import TicketSheet from '../TicketSheet';

type Ctx = {
  lang: Lang; setLang: (l: Lang) => void; t: ReturnType<typeof useLang>['t']; err: ReturnType<typeof useLang>['err'];
  selected: string[]; toggle: (id: string) => void; canVote: boolean; preview: boolean; base: string; slug: string;
};
const SiteCtx = createContext<Ctx | null>(null);
const useSite = () => { const c = useContext(SiteCtx); if (!c) throw new Error('SiteProvider manquant'); return c; };

export function SiteProvider({ data, base, preview = false, children }: { data: SiteData; base: string; preview?: boolean; children: ReactNode }) {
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
  const chosen = useMemo(() => selected.map((id) => candidates.find((c) => c.id === id)).filter((c): c is Candidate => Boolean(c)), [selected, candidates]);
  const value: Ctx = { lang, setLang, t, err, selected, toggle, canVote, preview, base, slug: contest.slug };
  return (
    <SiteCtx.Provider value={value}>
      {children}
      {canVote && chosen.length > 0 && !sheet && (
        <div className="vs-votebar" role="region" aria-label="Sélection">
          <div className="vs-votebar-in">
            <span><strong>{chosen.length}</strong> {chosen.length > 1 ? 'sélectionnés' : 'sélectionné'}</span>
            <button type="button" className="vs-btn vs-btn-main" onClick={() => !preview && setSheet(true)} disabled={preview} title={preview ? 'Le vote est désactivé dans l’aperçu' : undefined}>
              {preview ? 'Aperçu : vote désactivé' : t('voteFor', { n: chosen.length })}
            </button>
          </div>
        </div>
      )}
      {sheet && !preview && <VoteSheet contest={contest} packs={packs} selected={chosen} lang={lang} tt={{ t, err }} shareUrl={origin ? `${origin}${base}` : ''} onClose={() => setSheet(false)} />}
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

type PShow = { number: boolean; description: boolean; search: boolean; categories: boolean; vote: boolean };
export function ParticipantsBlock({ candidates, categories, layout, show, kindLabel, maxChoices }: {
  candidates: Candidate[]; categories: { id: string; name: string }[]; layout: string; show: PShow; kindLabel: string; maxChoices: number;
}) {
  const { t, selected, toggle, canVote, base, preview } = useSite();
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const list = useMemo(() => {
    const qy = search.trim().toLocaleLowerCase('fr');
    return candidates.filter((c) => (!cat || c.categoryId === cat) && (!qy || c.name.toLocaleLowerCase('fr').includes(qy) || String(c.number) === qy));
  }, [candidates, search, cat]);
  const usedCats = categories.filter((k) => candidates.some((c) => c.categoryId === k.id));
  return (
    <>
      {(show.search || (show.categories && usedCats.length > 1)) && (
        <div className="vs-tools">
          {show.search && <label className="vs-search"><span aria-hidden>⌕</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Rechercher un nom ou un numéro`} aria-label={`Rechercher parmi les ${kindLabel}`} /></label>}
          {show.categories && usedCats.length > 1 && (
            <div className="vs-chips" role="group" aria-label="Filtrer par catégorie">
              <button type="button" aria-pressed={!cat} onClick={() => setCat(null)}>Toutes</button>
              {usedCats.map((k) => <button key={k.id} type="button" aria-pressed={cat === k.id} onClick={() => setCat(k.id)}>{k.name}</button>)}
            </div>
          )}
        </div>
      )}
      {canVote && show.vote && maxChoices > 1 && <p className="vs-hint">{t('selectHint', { n: maxChoices })}</p>}
      {list.length === 0 ? <p className="vs-empty">{candidates.length ? 'Aucun résultat pour cette recherche.' : preview ? 'Ajoutez des participants dans l’onglet Candidats : ils apparaîtront ici automatiquement.' : 'Les participants seront bientôt annoncés.'}</p> : (
        <ul className={`vs-people vs-people-${layout}`}>
          {list.map((c, i) => {
            const img = mediaUrl(c.imageKey); const on = selected.includes(c.id);
            return (
              <li key={c.id} className={`vs-person vs-card${on ? ' is-on' : ''}`} style={{ '--i': i } as React.CSSProperties}>
                <a className="vs-person-media" href={`${base}/c/${c.number}`} aria-label={`Profil de ${c.name}`}>
                  {img ? <img src={img} alt="" loading="lazy" width={480} height={480} /> : <span className="vs-person-ph" aria-hidden>{initials(c.name)}</span>}
                  {show.number && <span className="vs-person-num">{String(c.number).padStart(2, '0')}</span>}
                </a>
                <div className="vs-person-body">
                  <h3><a href={`${base}/c/${c.number}`}>{c.name}</a></h3>
                  {c.kindLabel && <span className="vs-tag">{c.kindLabel}</span>}
                  {show.description && c.description && <p>{c.description}</p>}
                  {canVote && show.vote && (
                    <button type="button" className={`vs-btn ${on ? 'vs-btn-main' : 'vs-btn-ghost'}`} aria-pressed={on} onClick={() => toggle(c.id)}>
                      {on ? `✓ ${t('selected')}` : t('select')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

interface Row { candidateId: string; number: number; name: string; imageKey: string | null; validVotes?: number; percent?: number; rank: number }
export function RankingBlock({ layout, limit, candidates, final = false, closed }: { layout: string; limit: number; candidates: Candidate[]; final?: boolean; closed: boolean }) {
  const { slug, preview, t } = useSite();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'hidden' | 'error'>('loading');
  useEffect(() => {
    if (preview) {   // aperçu : ordre des participants, sans votes
      setRows(candidates.map((c, i) => ({ candidateId: c.id, number: c.number, name: c.name, imageKey: c.imageKey, rank: i + 1, percent: Math.max(8, 70 - i * 12) })));
      setState('ok'); return;
    }
    let alive = true;
    const load = () => api<{ results: Row[] }>(`/public/contests/${slug}/results`)
      .then((r) => { if (alive) { setRows(r.results); setState('ok'); } })
      .catch((e) => { if (alive) setState(e instanceof ApiError && e.code === 'results_hidden' ? 'hidden' : 'error'); });
    load();
    const i = closed ? null : window.setInterval(load, 15_000);
    return () => { alive = false; if (i) window.clearInterval(i); };
  }, [slug, preview, candidates, closed]);
  if (final && !closed && !preview) return <p className="vs-empty">Les résultats officiels seront publiés à la clôture.</p>;
  if (state === 'hidden') return <p className="vs-empty">{t('resultsHidden')}</p>;
  if (state === 'error') return <p className="vs-empty">Classement momentanément indisponible.</p>;
  if (!rows) return <p className="vs-empty" aria-busy="true">{t('loading')}</p>;
  if (!rows.length) return <p className="vs-empty">{t('noResults')}</p>;
  const top = rows.slice(0, limit);
  const max = Math.max(1, ...top.map((r) => r.percent ?? 0));
  const avatar = (r: Row) => { const src = mediaUrl(r.imageKey); return src ? <img src={src} alt="" loading="lazy" width={96} height={96} /> : <span aria-hidden>{initials(r.name)}</span>; };
  if (layout === 'podium') {
    const podium = top.slice(0, 3); const rest = top.slice(3);
    return (
      <div className="vs-podium-wrap">
        <ol className="vs-podium">{podium.map((r) => <li key={r.candidateId} className={`vs-podium-${r.rank}`}><div className="vs-avatar">{avatar(r)}</div><strong>{r.name}</strong><span className="vs-podium-rank">{r.rank}</span>{r.percent !== undefined && <small>{r.percent} %</small>}</li>)}</ol>
        {rest.length > 0 && <ol className="vs-rank-list" start={4}>{rest.map((r) => <li key={r.candidateId}><span>{r.rank}</span><b>{r.name}</b>{r.percent !== undefined && <em>{r.percent} %</em>}</li>)}</ol>}
      </div>
    );
  }
  if (layout === 'bars') {
    return <ol className="vs-bars">{top.map((r) => <li key={r.candidateId}><span className="vs-bars-rank">{r.rank}</span><div className="vs-avatar sm">{avatar(r)}</div><div className="vs-bars-main"><b>{r.name}</b><div className="vs-bars-track"><i style={{ width: `${Math.round(((r.percent ?? 0) / max) * 100)}%` }} /></div></div>{r.percent !== undefined && <em>{r.percent} %</em>}</li>)}</ol>;
  }
  return (
    <table className="vs-table"><thead><tr><th scope="col">#</th><th scope="col">Nom</th><th scope="col">N°</th>{top[0]?.validVotes !== undefined && <th scope="col">Votes</th>}{top[0]?.percent !== undefined && <th scope="col">%</th>}</tr></thead>
      <tbody>{top.map((r) => <tr key={r.candidateId}><td>{r.rank}</td><td>{r.name}</td><td>{r.number}</td>{r.validVotes !== undefined && <td>{r.validVotes}</td>}{r.percent !== undefined && <td>{r.percent} %</td>}</tr>)}</tbody>
    </table>
  );
}

export function Countdown({ target, label }: { target: string; label: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, []);
  const ms = Math.max(0, Date.parse(target) - (now ?? Date.parse(target)));
  const s = Math.floor(ms / 1000);
  const parts = [[Math.floor(s / 86400), 'jours'], [Math.floor((s % 86400) / 3600), 'heures'], [Math.floor((s % 3600) / 60), 'min'], [s % 60, 's']] as const;
  return (
    <div className="vs-countdown" role="timer" aria-label={label}>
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
  const { slug, preview, lang } = useSite();
  if (preview) return <span className="vs-btn vs-btn-main" aria-disabled="true">Acheter un billet{priceFrom !== null ? ` · dès ${formatXaf(priceFrom, lang)}` : ''}</span>;
  return <div className="vs-ticket-action"><TicketSheet slug={slug} lang={lang} /></div>;
}

/** Menu : barre de liens sur grand écran, bouton + panneau sur petit écran (fermé après un clic). */
export function Menu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`vs-menu${open ? ' is-open' : ''}`}>
      <button type="button" className="vs-menu-btn" aria-expanded={open} aria-controls="vs-nav" onClick={() => setOpen((v) => !v)}>
        <span className="vs-sr">{open ? 'Fermer le menu' : 'Ouvrir le menu'}</span><i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
      </button>
      <nav id="vs-nav" aria-label="Navigation du site" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}><ul>{children}</ul></nav>
    </div>
  );
}
