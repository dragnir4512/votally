'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '../../../lib/client';
import { parseBulk } from '../../../lib/creator';
import ContestForm from '../../../components/creator/ContestForm';
import { MODULE_LABEL, useCatalog } from '../../../lib/catalog';
import { Notice, Skeleton } from '../../../components/ui/States';

type Stage = 'type' | 'setup' | 'candidates';

export default function NouveauConcours() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>('type');
  const { eventTypes } = useCatalog();
  const [typeCode, setTypeCode] = useState<string | null>(null);
  const chosenType = eventTypes?.find((t) => t.code === typeCode) ?? null;
  const pPlural = chosenType?.vocabulary?.participant?.fr_pl ?? 'Participants';
  const [contestId, setContestId] = useState<string | null>(null);
  const [candidateText, setCandidateText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const candidates = parseBulk(candidateText);

  const addCandidates = async () => {
    if (!contestId || busy) return;
    if (candidates.length < 2) {
      setError('Ajoute au moins deux candidats pour pouvoir publier le concours.');
      return;
    }
    setBusy(true); setError(null);
    try {
      // Évite de dupliquer l'import si le serveur a accepté la requête mais que la réponse réseau a été perdue.
      const existing = await api<{ candidates: { id: string }[] }>(`/contests/${contestId}/candidates`);
      if (existing.candidates.length === 0) {
        await api(`/contests/${contestId}/candidates`, { body: candidates });
      }
      router.push(`/espace/${contestId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible d’ajouter les candidats. Le brouillon est conservé.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="create-flow">
      <p className="small"><Link href="/espace">← Mes événements</Link></p>
      <header className="create-flow-heading">
        <span className="create-flow-kicker">ESPACE ORGANISATEUR</span>
        <h1>Créer un événement</h1>
        <p>Choisis le type d’événement, configure-le, ajoute les participants et prépare sa publication.</p>
      </header>

      <nav className="create-stepper" aria-label="Étapes de création">
        <div className={stage === 'type' ? 'active' : 'done'} aria-current={stage === 'type' ? 'step' : undefined}><span>1</span><div><strong>Type</strong><small>Nature de l’événement</small></div></div>
        <i aria-hidden="true" />
        <div className={stage === 'setup' ? 'active' : stage === 'candidates' ? 'done' : ''} aria-current={stage === 'setup' ? 'step' : undefined}><span>2</span><div><strong>Configuration</strong><small>Identité, votes et règles</small></div></div>
        <i aria-hidden="true" />
        <div className={stage === 'candidates' ? 'active' : ''} aria-current={stage === 'candidates' ? 'step' : undefined}><span>3</span><div><strong>{pPlural}</strong><small>Import et préparation</small></div></div>
      </nav>

      {stage === 'type' && (
        <section className="create-flow-card">
          <div className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 1 / 3</span>
            <h2>Quel type d’événement organisez-vous ?</h2>
            <p>Le type adapte le vocabulaire (candidates, artistes, équipes…) et les rubriques de gestion. Il reste modifiable tant que l’événement est en brouillon.</p>
          </div>
          {!eventTypes && <div className="type-grid" aria-busy="true">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="type-card"><Skeleton lines={3} /></div>)}</div>}
          {eventTypes && eventTypes.length === 0 && <Notice tone="error" title="Les types d’événements ne peuvent pas être chargés.">Rechargez la page pour réessayer.</Notice>}
          {eventTypes && eventTypes.length > 0 && <>
            <ul className="type-grid">
              {eventTypes.map((t) => (
                <li key={t.code}>
                  <button type="button" className="type-card" aria-pressed={typeCode === t.code} onClick={() => setTypeCode(t.code)}>
                    <strong>{t.label.fr}</strong>
                    <span>{t.description?.fr || `${t.vocabulary?.participant?.fr_pl ?? 'Participants'} et rubriques adaptées.`}</span>
                    <span className="type-modules">
                      {t.defaultModules.map((m) => <i key={m}>{MODULE_LABEL[m] ?? m}</i>)}
                      {t.allowedModules.map((m) => <i key={m} className="is-optional">+ {MODULE_LABEL[m] ?? m}</i>)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="type-legend"><span><b>Rubrique</b> : incluse</span><span><b>+ Rubrique</b> : disponible en option</span></p>
          </>}
          <div className="actions create-flow-actions">
            <button type="button" className="btn btn-primary" disabled={!typeCode} onClick={() => setStage('setup')}>Continuer</button>
          </div>
        </section>
      )}

      {stage === 'setup' && (
        <section className="create-flow-card">
          <div className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 2 / 3</span>
            <h2>Les informations de l’événement</h2>
            <p>L’événement sera d’abord enregistré en brouillon. Tu pourras encore le modifier avant sa publication.</p>
          </div>
          {chosenType && <div className="type-chosen"><div><small className="muted">Type d’événement</small><strong>{chosenType.label.fr}</strong></div>
            <button type="button" className="btn btn-outline sm" onClick={() => setStage('type')}>Changer</button></div>}
          <ContestForm locked={false} presetEventType={typeCode ?? undefined} submitLabel="Enregistrer en brouillon et continuer"
            onSubmit={async (body) => {
              const r = await api<{ contest: { id: string } }>('/contests', { body });
              setContestId(r.contest.id);
              setStage('candidates');
            }} />
        </section>
      )}

      {stage === 'candidates' && (
        <section className="create-flow-card">
          <div className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 3 / 3</span>
            <h2>Ajoutez les {pPlural.toLowerCase()}</h2>
            <p>Tu peux les saisir maintenant ou passer cette étape et les ajouter plus tard depuis l’onglet « Candidats ».</p>
          </div>
          <label className="field create-candidate-field">
            <span>Liste des {pPlural.toLowerCase()}</span>
            <textarea className="input" rows={10} value={candidateText} onChange={(e) => { setCandidateText(e.target.value); setError(null); }}
              placeholder={'Exemple :\nAlice ; Présentation de la candidate\nBella ; Présentation de la candidate\nChantal ; Présentation de la candidate'} />
            <small className="muted">Une personne par ligne. Format : Nom ; description facultative. Maximum 500 candidats.</small>
          </label>
          <div className="create-candidate-preview">
            <strong>{candidates.length} détecté(s)</strong>
            <span>{candidates.length >= 2 ? 'Minimum requis pour publier atteint' : 'Deux candidats actifs minimum sont nécessaires pour publier'}</span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions create-flow-actions">
            <button type="button" className="btn btn-primary" disabled={busy || candidates.length < 2} onClick={addCandidates}>
              {busy ? 'Ajout en cours…' : 'Ajouter les candidats et terminer'}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy || !contestId} onClick={() => contestId && router.push(`/espace/${contestId}`)}>
              Ajouter plus tard
            </button>
          </div>
          <p className="muted small create-flow-footnote">Ton brouillon est déjà sauvegardé. Les candidats pourront aussi être ajoutés individuellement et recevoir leurs photos depuis l’espace de gestion.</p>
        </section>
      )}
    </div>
  );
}
