'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ImagePlus, Plus } from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { uploadFile } from '../../lib/upload';
import CommissionTerms from './CommissionTerms';
import CreateThemeStep from './CreateThemeStep';
import { parseBulk, type EventTypeOption, type MyCandidate } from '../../lib/creator';
import {
  AUDIENCE_HINT, AUDIENCE_ORDER, categoriesFor, cleanProfile, presetCategories, rulesFromTemplate,
  type Audience, type EventSetup, type SetupField,
} from '../../lib/setup';

/**
 * Création simplifiée d'un événement avec vote (16/12/2026), en trois écrans courts après le choix du type :
 *  1. l'essentiel (nom, affiche, dates, lieu) ;
 *  2. catégories et candidats, proposés selon le type (Miss / Mister au choix pour un concours de beauté) ;
 *  3. thématique du mini-site (vrais aperçus avec le contenu de l'événement, couleur principale) ;
 *  4. votes et publication (prix en un clic, règlement pré-rempli, options avancées repliées).
 * Le brouillon est enregistré dès l'étape 1 : rien n'est perdu si l'organisateur s'arrête en route.
 */
type Step = 1 | 2 | 3 | 4;
interface Row { key: string; id?: string; name: string; category: string; profile: Record<string, string>; photo: File | null; preview: string | null; imageKey?: string | null; dirty: boolean; open: boolean }
interface Cat { id: string; name: string; isActive: boolean }

const PRICES = [100, 200, 500, 1000];
let seq = 0;
const newRow = (category = ''): Row => ({ key: `r${++seq}`, name: '', category, profile: {}, photo: null, preview: null, dirty: true, open: false });
const iso = (v: string) => (v ? new Date(v).toISOString() : null);

export default function VotingCreateFlow({ eventType, onChangeType }: { eventType: EventTypeOption; onChangeType: () => void }) {
  const router = useRouter();
  const setup: EventSetup = eventType.setup ?? {};
  const fields: SetupField[] = setup.fields ?? [];
  const audiences = setup.audiences ? AUDIENCE_ORDER.filter((a) => setup.audiences?.[a]) : [];
  const vocabulary = eventType.vocabulary?.participant;

  const [step, setStep] = useState<Step>(1);
  const [contestId, setContestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const go = (s: Step) => { setStep(s); setError(null); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  // ---------- Étape 1 : l'essentiel ----------
  const [name, setName] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [banner, setBanner] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [bannerSaved, setBannerSaved] = useState(false);
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoSaved, setLogoSaved] = useState(false);

  // ---------- Étape 2 : catégories et candidats ----------
  const [audience, setAudience] = useState<Audience | null>(audiences.length ? 'both' : null);
  const [picked, setPicked] = useState<string[]>(() => presetCategories(setup, audiences.length ? 'both' : null));
  const [customCat, setCustomCat] = useState('');
  const [cats, setCats] = useState<Cat[]>([]);
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow()]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState('');
  const suggestions = useMemo(() => {
    const names = categoriesFor(setup, audience).map((c) => c.name);
    return [...names, ...picked.filter((p) => !names.includes(p))];
  }, [setup, audience, picked]);
  const pLabel = (audience && setup.audiences?.[audience]?.participant.fr_pl) || vocabulary?.fr_pl || 'Participants';
  const pOne = (audience && setup.audiences?.[audience]?.participant.fr) || vocabulary?.fr || 'Participant';

  // ---------- Étape 4 : votes et publication (l'étape 3, thématique, est CreateThemeStep) ----------
  const [voteType, setVoteType] = useState<'free' | 'paid' | 'mixed'>(setup.voteType ?? 'paid');
  const [price, setPrice] = useState(100);
  const [customPrice, setCustomPrice] = useState('');
  const [freePerDay, setFreePerDay] = useState<number | null>(1);   // null : illimité (vote 100 % gratuit seulement)
  const [rules, setRules] = useState('');
  const [resultsDisplay, setResultsDisplay] = useState<'realtime' | 'on_close' | 'hidden'>(setup.resultsDisplay ?? 'realtime');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [password, setPassword] = useState('');
  const [listed, setListed] = useState(true);
  const [maxChoices, setMaxChoices] = useState(1);
  const [wantsTickets, setWantsTickets] = useState(false);
  const ticketingPossible = [...eventType.defaultModules, ...eventType.allowedModules].includes('ticketing');

  useEffect(() => () => { if (bannerPreview) URL.revokeObjectURL(bannerPreview); }, [bannerPreview]);
  useEffect(() => () => { if (logoPreview) URL.revokeObjectURL(logoPreview); }, [logoPreview]);

  const fail = (e: unknown, fallback: string) => setError(e instanceof ApiError ? e.message : fallback);
  const named = rows.filter((r) => r.name.trim());
  // Même règle que la base (042) : au moins 2 candidats dans chaque catégorie cochée pour publier.
  const shortCats = picked.map((p) => ({ name: p, n: picked.length === 1 ? named.length : named.filter((r) => r.category.toLowerCase() === p.toLowerCase()).length })).filter((x) => x.n < 2);
  const shortText = shortCats.map((x) => `${x.name} (${x.n})`).join(', ');

  // ----- Étape 1 -> 2 -----
  const saveEssentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (name.trim().length < 3) { setError('Le nom doit contenir au moins 3 caractères.'); return; }
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) { setError('La fin des votes doit être après leur début.'); return; }
    if (endsAt && new Date(endsAt).getTime() <= Date.now()) { setError('La fin des votes doit être dans le futur.'); return; }
    setBusy(true); setError(null);
    const common = {
      name: name.trim(), organizerName: organizer.trim() || null, description: description.trim() || null,
      startsAt: iso(startsAt), endsAt: iso(endsAt), siteContent: { location: location.trim() || null, ...(audience ? { audience } : {}) },
    };
    try {
      let id = contestId;
      if (!id) {
        const r = await api<{ contest: { id: string } }>('/contests', { body: {
          ...common, eventType: eventType.code, voteType: setup.voteType === 'free' ? 'free' : setup.voteType ?? 'paid',
          votePriceXaf: setup.voteType === 'free' ? 0 : 100, resultsDisplay: setup.resultsDisplay ?? 'realtime',
          rules: rulesFromTemplate(setup, name), theme: { primaryColor: '#D71920' },
        } });
        id = r.contest.id; setContestId(id); setRules(rulesFromTemplate(setup, name));
      } else {
        await api(`/contests/${id}`, { method: 'PATCH', body: common });
      }
      if (banner && !bannerSaved) { await uploadFile(`/contests/${id}/banner`, banner); setBannerSaved(true); }
      if (logo && !logoSaved) { await uploadFile(`/contests/${id}/logo`, logo); setLogoSaved(true); }
      if (id) {
        const existing = await api<{ categories: Cat[] }>(`/contests/${id}/categories`).catch(() => ({ categories: [] as Cat[] }));
        setCats(existing.categories);
      }
      go(2);
    } catch (err) { fail(err, 'Impossible d’enregistrer l’événement.'); }
    finally { setBusy(false); }
  };

  // ----- Étape 2 -----
  const chooseAudience = (a: Audience) => {
    setAudience(a);
    // Les catégories propres à l'autre public sont décochées ; celles du public choisi, cochées si elles le sont par défaut.
    const allowed = new Set(categoriesFor(setup, a).map((c) => c.name));
    const custom = picked.filter((p) => !(setup.categories ?? []).some((c) => c.name === p));
    setPicked([...new Set([...presetCategories(setup, a), ...picked.filter((p) => allowed.has(p)), ...custom])]);
    setRows((rs) => rs.map((r) => (r.category && !allowed.has(r.category) && !custom.includes(r.category) ? { ...r, category: '', dirty: true } : r)));
  };
  const toggleCat = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));
  const addCustomCat = () => {
    const n = customCat.trim().slice(0, 80);
    if (!n) return;
    if (!picked.some((p) => p.toLowerCase() === n.toLowerCase())) setPicked((p) => [...p, n]);
    setCustomCat('');
  };
  const patchRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, dirty: true } : r)));
  const setPhoto = (key: string, file: File | undefined) => {
    if (!file) return;
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, photo: file, preview: URL.createObjectURL(file) } : r)));
  };
  const removeRow = (key: string) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key || r.id) : rs));
  const importBulk = () => {
    const list = parseBulk(bulk);
    if (!list.length) return;
    const defaultCat = picked.length === 1 ? picked[0]! : '';
    setRows((rs) => [...rs.filter((r) => r.id || r.name.trim()), ...list.map((c) => ({ ...newRow(defaultCat), name: c.name, profile: (c.description ? { __bio: c.description } : {}) as Record<string, string> }))]);
    setBulk(''); setBulkOpen(false);
  };

  const saveCandidates = async () => {
    if (!contestId || busy) return;
    setBusy(true); setError(null);
    try {
      if (audience) await api(`/contests/${contestId}`, { method: 'PATCH', body: { siteContent: { location: location.trim() || null, audience } } });
      // Catégories : on crée celles qui manquent, on réactive celles qui reviennent et on masque (sans supprimer) celles retirées.
      const byName = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
      const missing = picked.filter((p) => !byName.has(p.toLowerCase()));
      let all = [...cats];
      if (missing.length) {
        const r = await api<{ categories: Cat[] }>(`/contests/${contestId}/categories`, { body: missing.map((n, i) => ({ name: n, sortOrder: cats.length + i })) });
        all = [...all, ...r.categories];
      }
      for (const c of cats) {
        const want = picked.some((p) => p.toLowerCase() === c.name.toLowerCase());
        if (want !== c.isActive) await api(`/contests/${contestId}/categories/${c.id}`, { method: 'PATCH', body: { isActive: want } });
      }
      all = all.map((c) => ({ ...c, isActive: picked.some((p) => p.toLowerCase() === c.name.toLowerCase()) }));
      setCats(all);
      const catId = (n: string) => (n ? all.find((c) => c.name.toLowerCase() === n.toLowerCase() && c.isActive)?.id ?? null : null);
      const single = picked.length === 1 ? catId(picked[0]!) : null;
      const payload = (r: Row) => {
        const { __bio, ...values } = r.profile;
        return { name: r.name.trim().slice(0, 120), description: __bio?.trim() || null, categoryId: catId(r.category) ?? single, profile: cleanProfile(fields, values) };
      };

      const fresh = named.filter((r) => !r.id);
      const created = fresh.length ? (await api<{ candidates: MyCandidate[] }>(`/contests/${contestId}/candidates`, { body: fresh.map(payload) })).candidates : [];
      const ids = new Map(fresh.map((r, i) => [r.key, created[i]?.id]));
      for (const r of named.filter((x) => x.id && x.dirty)) await api(`/contests/${contestId}/candidates/${r.id}`, { method: 'PATCH', body: payload(r) });
      const withIds = rows.map((r) => ({ ...r, id: r.id ?? ids.get(r.key), dirty: false }));
      for (const r of withIds) {
        if (r.id && r.photo) {
          const up = await uploadFile<{ imageKey: string }>(`/contests/${contestId}/candidates/${r.id}/image`, r.photo);
          r.imageKey = up.imageKey; r.photo = null;
        }
      }
      setRows(withIds.filter((r) => r.id || r.name.trim()).length ? withIds.filter((r) => r.id || r.name.trim()) : [newRow()]);
      go(3);
    } catch (err) { fail(err, 'Impossible d’enregistrer les candidats. Ce qui a été enregistré est conservé.'); }
    finally { setBusy(false); }
  };

  // ----- Étape 3 -----
  const finalPrice = customPrice ? Number(customPrice) : price;
  const finish = async (publish: boolean) => {
    if (!contestId || busy) return;
    if (voteType !== 'free' && (!Number.isInteger(finalPrice) || finalPrice < 100)) { setError('Le prix d’un vote doit être un nombre entier d’au moins 100 FCFA.'); return; }
    if (visibility === 'private' && password.trim().length < 4) { setError('Choisis un mot de passe d’au moins 4 caractères pour un événement privé.'); return; }
    if (publish && !rules.trim()) { setError('Le règlement est obligatoire pour publier.'); return; }
    if (publish && shortCats.length) { setError(`Chaque catégorie doit compter au moins 2 ${pLabel.toLowerCase()} pour publier. À compléter ou à décocher à l’étape 2 : ${shortText}.`); return; }
    setBusy(true); setError(null);
    try {
      await api(`/contests/${contestId}`, { method: 'PATCH', body: {
        voteType, votePriceXaf: voteType === 'free' ? 0 : finalPrice, freeVotesPerPeriod: voteType === 'paid' ? 0 : voteType === 'free' ? freePerDay : freePerDay ?? 1, freeVotePeriodHours: 24,
        rules: rules.trim() || null, resultsDisplay, visibility, listedInDiscovery: visibility === 'public' && listed, maxChoicesPerVote: maxChoices,
        ...(visibility === 'private' ? { accessPassword: password.trim() } : { accessPassword: null }),
      } });
      if (publish) {
        await api(`/contests/${contestId}/actions/activate`, { method: 'POST' });
        // Le mini-site part en ligne avec la thématique choisie à l'étape 3 (sinon : page standard, publiable depuis l'éditeur).
        await api(`/contests/${contestId}/website/publish`, { method: 'POST', body: {} }).catch((e) => console.error('PUBLISH_SITE_FAIL', e instanceof ApiError ? e.code + ' ' + e.message : String(e)));
      }
      router.push(`/espace/${contestId}${wantsTickets ? '?onglet=billetterie' : publish ? '?publie=1' : ''}`);
    } catch (err) {
      fail(err, publish ? 'La publication a échoué. Ton brouillon est enregistré.' : 'Impossible d’enregistrer.');
      setBusy(false);
    }
  };

  const steps: { n: Step; t: string; s: string }[] = [
    { n: 1, t: 'L’essentiel', s: 'Nom, logo, affiche, dates' },
    { n: 2, t: pLabel, s: 'Catégories et fiches' },
    { n: 3, t: 'Thématique', s: 'Apparence du mini-site' },
    { n: 4, t: 'Publication', s: 'Prix du vote et règlement' },
  ];

  return (
    <div className="vc" ref={top}>
      <nav className="vc-stepper" aria-label="Étapes de création">
        <div className="done"><span>✓</span><div><strong>{eventType.label.fr}</strong><button type="button" className="vc-link" onClick={onChangeType} disabled={!!contestId}>{contestId ? 'Type choisi' : 'Changer'}</button></div></div>
        {steps.map((s) => (
          <div key={s.n} className={step === s.n ? 'active' : step > s.n ? 'done' : ''} aria-current={step === s.n ? 'step' : undefined}>
            <span>{step > s.n ? '✓' : s.n}</span><div><strong>{s.t}</strong><small>{s.s}</small></div>
          </div>
        ))}
        <i className="vc-progress" style={{ width: `${((step - 1) / 3) * 100}%` }} aria-hidden="true" />
      </nav>

      {step === 1 && (
        <form className="create-flow-card vc-card" onSubmit={saveEssentials}>
          <header className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 1 / 4</span>
            <h2>L’essentiel de ton événement</h2>
            <p>Le nom, ton logo et ton affiche suffisent pour commencer. Tout le reste (contacts, réseaux, présentation détaillée) se complète plus tard dans « Informations générales ».</p>
          </header>
          <div className="vc-essentials">
            <div className="vc-visuals">
            <label className={`vc-banner${bannerPreview ? ' has-image' : ''}`} style={bannerPreview ? { backgroundImage: `url("${bannerPreview}")` } : undefined}>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="vt-sr" onChange={(e) => {
                const f = e.target.files?.[0]; if (!f) return;
                setBanner(f); setBannerSaved(false); setBannerPreview(URL.createObjectURL(f));
              }} />
              <span className="vc-banner-cta">{bannerPreview ? 'Changer l’affiche' : '+ Ajouter l’affiche ou une image'}</span>
              {!bannerPreview && <small>Elle sert de bandeau à ta page et d’aperçu sur WhatsApp. JPEG, PNG ou WebP.</small>}
            </label>
            <label className="vc-logo">
              <input type="file" accept="image/png,image/jpeg,image/webp" className="vt-sr" onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                setLogo(f); setLogoSaved(false); setLogoPreview(URL.createObjectURL(f));
              }} />
              <span className="vc-logo-thumb">{logoPreview ? <img src={logoPreview} alt="Logo choisi" /> : <ImagePlus size={22} aria-hidden="true" />}</span>
              <span className="vc-logo-text"><strong>{logoPreview ? 'Changer le logo' : 'Ajouter le logo'}</strong><small>Affiché en haut du mini-site, sur tes cartes d’événement et tes billets. PNG sur fond transparent de préférence.</small></span>
            </label>
            </div>
            <div className="vc-fields">
              <label className="field"><span>Nom de l’événement *</span>
                <input className="input" required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={eventType.code === 'beauty_pageant' ? 'Miss & Mister Campus 2027' : eventType.code === 'awards' ? 'Les Trophées de la musique 2027' : 'Nom de ton événement'} autoFocus /></label>
              <label className="field"><span>Organisateur</span>
                <input className="input" maxLength={120} value={organizer} onChange={(e) => setOrganizer(e.target.value)} placeholder="Nom de ta structure" /></label>
              <div className="two">
                <label className="field"><span>Début des votes</span><input className="input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
                <label className="field"><span>Fin des votes</span><input className="input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
              </div>
              <label className="field"><span>Lieu</span>
                <input className="input" maxLength={180} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Yaoundé, Palais des congrès" /></label>
              <label className="field"><span>Présentation courte</span>
                <textarea className="input" rows={3} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="En deux ou trois phrases : le concept, le prix à gagner, la date de la finale…" /></label>
            </div>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions create-flow-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : `Continuer : les ${pLabel.toLowerCase()}`}</button>
          </div>
          <p className="muted small create-flow-footnote">Ton événement est enregistré en brouillon dès cette étape. Il n’est visible par personne avant la publication.</p>
        </form>
      )}

      {step === 2 && (
        <section className="create-flow-card vc-card">
          <header className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 2 / 4</span>
            <h2>Catégories et {pLabel.toLowerCase()}</h2>
            <p>Coche les catégories proposées pour ce type d’événement ou ajoute les tiennes, puis ajoute tes {pLabel.toLowerCase()} avec leur photo. Tu pourras en ajouter d’autres à tout moment.</p>
          </header>

          {audiences.length > 0 && (
            <fieldset className="vc-block">
              <legend>Qui participe ?</legend>
              <div className="vc-audience" role="radiogroup">
                {audiences.map((a) => (
                  <button key={a} type="button" role="radio" aria-checked={audience === a} className={audience === a ? 'on' : ''} onClick={() => chooseAudience(a)}>
                    <strong>{setup.audiences?.[a]?.label}</strong><small>{AUDIENCE_HINT[a]}</small>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="vc-block">
            <legend>Catégories <small>facultatif</small></legend>
            {suggestions.length > 0 && <div className="vc-cat-tiles">
              {suggestions.map((n) => (
                <button key={n} type="button" className={picked.includes(n) ? 'on' : ''} aria-pressed={picked.includes(n)} onClick={() => toggleCat(n)}>
                  <span className="vc-cat-ico" aria-hidden="true">{picked.includes(n) ? <Check size={15} strokeWidth={3} /> : <Plus size={15} />}</span>{n}
                </button>
              ))}
            </div>}
            <div className="vc-inline">
              <input className="input" maxLength={80} value={customCat} onChange={(e) => setCustomCat(e.target.value)} placeholder="Autre catégorie (ex. Meilleur espoir)"
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomCat(); } }} aria-label="Nouvelle catégorie" />
              <button type="button" className="btn btn-outline" onClick={addCustomCat} disabled={!customCat.trim()}>Ajouter</button>
            </div>
            <p className="muted small">{picked.length === 0 ? `Sans catégorie, tous les ${pLabel.toLowerCase()} sont dans un seul classement.` : picked.length === 1 ? 'Une seule catégorie : un seul classement.' : `${picked.length} catégories : la page publique affiche un onglet et un classement par catégorie.`}</p>
          </fieldset>

          <fieldset className="vc-block">
            <legend>{pLabel} <small>{named.length} ajouté{named.length > 1 ? 's' : ''}</small></legend>
            <ul className="vc-rows">
              {rows.map((r, i) => (
                <li key={r.key} className="vc-row">
                  <label className="vc-photo" title="Ajouter une photo">
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="vt-sr" onChange={(e) => { setPhoto(r.key, e.target.files?.[0]); e.target.value = ''; }} />
                    {r.preview ? <img src={r.preview} alt="" /> : <span aria-hidden="true">{r.imageKey ? '✓' : '+'}</span>}
                    <small>{r.preview || r.imageKey ? 'Changer' : 'Photo'}</small>
                  </label>
                  <div className="vc-row-main">
                    <div className="vc-row-line">
                      <input className="input" maxLength={120} value={r.name} onChange={(e) => patchRow(r.key, { name: e.target.value })} placeholder={`Nom du ${pOne.toLowerCase()} n° ${i + 1}`} aria-label={`Nom n° ${i + 1}`} />
                      {picked.length > 1 && (
                        <select className="input" value={r.category} onChange={(e) => patchRow(r.key, { category: e.target.value })} aria-label="Catégorie">
                          <option value="">Catégorie…</option>
                          {picked.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      )}
                      {(fields.length > 0) && <button type="button" className="btn btn-ghost sm" aria-expanded={r.open} onClick={() => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, open: !x.open } : x)))}>
                        {r.open ? 'Masquer' : 'Détails'}</button>}
                      {!r.id && rows.length > 1 && <button type="button" className="btn btn-ghost sm" aria-label="Retirer cette ligne" onClick={() => removeRow(r.key)}>×</button>}
                    </div>
                    {r.open && (
                      <div className="vc-details">
                        {fields.map((f) => (
                          <label key={f.key} className={`field${f.type === 'textarea' ? ' wide' : ''}`}><span>{f.label}</span>
                            {f.type === 'textarea'
                              ? <textarea className="input" rows={2} maxLength={1000} value={r.profile[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => patchRow(r.key, { profile: { ...r.profile, [f.key]: e.target.value } })} />
                              : <input className="input" type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} inputMode={f.type === 'number' ? 'numeric' : undefined} maxLength={1000}
                                  value={r.profile[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => patchRow(r.key, { profile: { ...r.profile, [f.key]: e.target.value } })} />}
                          </label>
                        ))}
                        <label className="field wide"><span>Présentation</span>
                          <textarea className="input" rows={2} maxLength={2000} value={r.profile.__bio ?? ''} onChange={(e) => patchRow(r.key, { profile: { ...r.profile, __bio: e.target.value } })} placeholder="Quelques mots sur ce candidat" /></label>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="vc-inline">
              <button type="button" className="btn btn-outline" onClick={() => setRows((rs) => [...rs, newRow(picked.length === 1 ? picked[0] : '')])}>+ Ajouter un {pOne.toLowerCase()}</button>
              <button type="button" className="btn btn-ghost" aria-expanded={bulkOpen} onClick={() => setBulkOpen((o) => !o)}>Coller une liste</button>
            </div>
            {bulkOpen && <div className="vc-bulk">
              <textarea className="input" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Un nom par ligne, présentation facultative après un point-virgule :\nAïcha Mbarga ; Étudiante, 22 ans\nBrenda Tchoua'} aria-label="Liste à coller" />
              <button type="button" className="btn btn-outline" disabled={!parseBulk(bulk).length} onClick={importBulk}>Ajouter {parseBulk(bulk).length || ''} nom(s)</button>
            </div>}
          </fieldset>

          {named.length > 0 && shortCats.length > 0 && <p className="notice small" role="status">Pour publier, il faudra au moins 2 {pLabel.toLowerCase()} par catégorie. À compléter ou à décocher : {shortText}.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions create-flow-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveCandidates}>{busy ? 'Enregistrement…' : 'Continuer : la thématique'}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => go(1)}>Retour</button>
          </div>
          <p className="muted small create-flow-footnote">Il faut au moins deux {pLabel.toLowerCase()} pour publier. Chacun aura sa page, son lien et son affiche avec QR code à partager.</p>
        </section>
      )}

      {step === 3 && contestId && <CreateThemeStep contestId={contestId} onBack={() => go(2)} onDone={() => go(4)} />}

      {step === 4 && (
        <section className="create-flow-card vc-card">
          <header className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 4 / 4</span>
            <h2>Votes et publication</h2>
            <p>Choisis comment on vote, vérifie le règlement pré-rempli, puis publie. Ta page publique se crée toute seule, aux couleurs de ton événement.</p>
          </header>

          <fieldset className="vc-block">
            <legend>Comment vote-t-on ?</legend>
            <div className="vc-audience vc-votetype" role="radiogroup">
              {([['paid', 'Payant', 'Chaque vote est payé par Mobile Money ou carte. Tu touches les recettes.'],
                ['free', 'Gratuit', 'Un vote gratuit par numéro de téléphone et par jour.'],
                ['mixed', 'Mixte', 'Un vote gratuit par jour, et des votes payants en plus.']] as const).map(([k, t, s]) => (
                <button key={k} type="button" role="radio" aria-checked={voteType === k} className={voteType === k ? 'on' : ''} onClick={() => setVoteType(k)}><strong>{t}</strong><small>{s}</small></button>
              ))}
            </div>
            {voteType !== 'free' && <div className="vc-price">
              <span>Prix d’un vote</span>
              <div className="vc-chips">
                {PRICES.map((p) => <button key={p} type="button" className={!customPrice && price === p ? 'on' : ''} aria-pressed={!customPrice && price === p} onClick={() => { setPrice(p); setCustomPrice(''); }}>{p} FCFA</button>)}
                <input className="input" type="number" min={100} step={1} inputMode="numeric" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} placeholder="Autre" aria-label="Autre prix en FCFA" />
              </div>
              <small className="muted">Tu pourras aussi proposer des packs (10 votes, 50 votes…) après la publication.</small>
            </div>}
            {voteType !== 'paid' && <label className="field vc-narrow"><span>Votes gratuits par personne et par jour</span>
              <select className="input" value={voteType === 'free' && freePerDay == null ? 'illimite' : String(freePerDay ?? 1)} onChange={(e) => setFreePerDay(e.target.value === 'illimite' ? null : Number(e.target.value))}>
                {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                {voteType === 'free' && <option value="illimite">Illimité</option>}
              </select>
              <small className="muted">Avec plusieurs catégories (awards, Miss et Mister…), cette limite s’applique dans chaque catégorie.</small></label>}
            {voteType === 'free' && freePerDay == null && <p className="vk-callout is-warning vc-block" role="note">Votes illimités : une même personne peut voter autant de fois qu’elle veut, ce qui rend la triche facile. À réserver aux petits événements ou aux sondages.</p>}
          </fieldset>

          {ticketingPossible && (
            <label className="check-line vc-block">
              <input type="checkbox" checked={wantsTickets} onChange={(e) => setWantsTickets(e.target.checked)} />
              <span><b>Je vends aussi des billets</b> (finale, soirée de gala…)<br /><small className="muted">Après cette étape, tu arrives directement dans la rubrique « Billetterie » pour créer tes offres. Le vote et les billets sont sur la même page.</small></span>
            </label>
          )}

          {(voteType !== 'free' || wantsTickets) && <CommissionTerms scope={voteType === 'free' ? 'tickets' : wantsTickets ? 'all' : 'votes'} />}

          <label className="field vc-block"><span>Règlement <small className="muted">pré-rempli pour ce type d’événement, modifiable</small></span>
            <textarea className="input" rows={7} maxLength={20000} value={rules} onChange={(e) => setRules(e.target.value)} /></label>

          <details className="vc-more">
            <summary>Plus d’options</summary>
            <div className="vc-more-grid">
              <label className="field"><span>Résultats</span><select className="input" value={resultsDisplay} onChange={(e) => setResultsDisplay(e.target.value as typeof resultsDisplay)}>
                <option value="realtime">Classement en direct</option><option value="on_close">Dévoilés à la clôture</option><option value="hidden">Non publics</option></select></label>
              <label className="field"><span>{pLabel} par vote (maximum)</span><input className="input" type="number" min={1} max={50} value={maxChoices} onChange={(e) => setMaxChoices(Math.min(50, Math.max(1, Number(e.target.value) || 1)))} /></label>
              <label className="field"><span>Accès</span><select className="input" value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}>
                <option value="public">Public</option><option value="private">Privé (mot de passe)</option></select></label>
              {visibility === 'private'
                ? <label className="field"><span>Mot de passe</span><input className="input" type="password" autoComplete="new-password" minLength={4} maxLength={100} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
                : <label className="check-line"><input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} /><span>Afficher sur l’accueil et la page « Découvrir » de VOTALLY</span></label>}
            </div>
          </details>

          <aside className="vc-summary" aria-label="Récapitulatif">
            {logoPreview ? <img src={logoPreview} alt="" className="vc-summary-logo" /> : bannerPreview ? <img src={bannerPreview} alt="" /> : <span className="vc-summary-ph" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
            <div>
              <strong>{name}</strong>
              <span>{eventType.label.fr}{location ? ` · ${location}` : ''}</span>
              <span>{named.length} {pLabel.toLowerCase()}{picked.length > 1 ? ` · ${picked.length} catégories` : ''} · {voteType === 'free' ? 'vote gratuit' : `${finalPrice || '—'} FCFA le vote`}</span>
            </div>
          </aside>

          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions create-flow-actions">
            <button type="button" className="btn btn-primary" disabled={busy || named.length < 2} onClick={() => finish(true)}>{busy ? 'Un instant…' : wantsTickets ? 'Publier et créer les billets' : 'Publier maintenant'}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => finish(false)}>Garder en brouillon</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => go(3)}>Retour</button>
          </div>
          {named.length < 2 && <p className="muted small create-flow-footnote">Ajoute au moins deux {pLabel.toLowerCase()} à l’étape précédente pour pouvoir publier. Tu peux garder l’événement en brouillon en attendant.</p>}
        </section>
      )}
    </div>
  );
}

