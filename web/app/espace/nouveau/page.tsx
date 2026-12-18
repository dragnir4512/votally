'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MODULE_LABEL, useCatalog } from '../../../lib/catalog';
import { Notice, Skeleton } from '../../../components/ui/States';
import TicketingEventForm from '../../../components/creator/TicketingEventForm';
import TicketOffersStep from '../../../components/creator/TicketOffersStep';
import { typesForFormat } from '../../../lib/creator';
import VotingCreateFlow from '../../../components/creator/VotingCreateFlow';
import { Check, Plus } from 'lucide-react';
import { eventTypeIcon, FORMAT_ICON, typeLook } from '../../../lib/eventIcons';
import type { CSSProperties } from 'react';

type Stage = 'type' | 'setup' | 'candidates' | 'voting';
type Format = 'voting' | 'ticketing_only';

export default function NouveauConcours() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>('type');
  const { eventTypes: allTypes } = useCatalog();
  const [format, setFormat] = useState<Format | null>(null);
  const ticketing = format === 'ticketing_only';
  const eventTypes = allTypes && format ? typesForFormat(allTypes, format) : allTypes ? [] : null;
  const [typeCode, setTypeCode] = useState<string | null>(null);
  const chosenType = eventTypes?.find((t) => t.code === typeCode) ?? null;
  const pPlural = ticketing ? 'Billets' : chosenType?.vocabulary?.participant?.fr_pl ?? 'Participants';
  const [contestId, setContestId] = useState<string | null>(null);
  return (
    <div className="create-flow">
      <p className="small"><Link href="/espace">← Mes événements</Link></p>
      <header className="create-flow-heading">
        <span className="create-flow-kicker">ESPACE ORGANISATEUR</span>
        <h1>Créer un événement</h1>
        <p>{ticketing ? 'Choisis le type d’événement, renseigne la date et le lieu, crée tes billets et prépare la publication.'
          : 'Choisis le type d’événement : la création s’adapte (catégories, fiches, thématique du mini-site). Quatre étapes courtes, et c’est en ligne.'}</p>
      </header>

      {stage === 'voting' && chosenType && <VotingCreateFlow eventType={chosenType} onChangeType={() => setStage('type')} />}

      {stage !== 'voting' && <nav className="create-stepper" aria-label="Étapes de création">
        <div className={stage === 'type' ? 'active' : 'done'} aria-current={stage === 'type' ? 'step' : undefined}><span>1</span><div><strong>Type</strong><small>Nature de l’événement</small></div></div>
        <i aria-hidden="true" />
        <div className={stage === 'setup' ? 'active' : stage === 'candidates' ? 'done' : ''} aria-current={stage === 'setup' ? 'step' : undefined}><span>2</span><div><strong>Configuration</strong><small>{ticketing ? 'Date, lieu et présentation' : 'Identité, votes et règles'}</small></div></div>
        <i aria-hidden="true" />
        <div className={stage === 'candidates' ? 'active' : ''} aria-current={stage === 'candidates' ? 'step' : undefined}><span>3</span><div><strong>{pPlural}</strong><small>{ticketing ? 'Offres, prix et quantités' : 'Import et préparation'}</small></div></div>
      </nav>}

      {stage === 'type' && (
        <section className="create-flow-card">
          <div className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 1 / 3</span>
            <h2>Que voulez-vous faire ?</h2>
            <p>Le format est définitif : un événement avec vote peut aussi vendre des billets ; un événement en billetterie seule n’a ni candidats ni classement.</p>
          </div>
          <ul className="type-grid format-grid">
            <li><button type="button" className={`type-card type-card-visual is-format${format === 'voting' ? ' is-on' : ''}`} aria-pressed={format === 'voting'} style={{ '--tc': '#C8161D' } as CSSProperties} onClick={() => { setFormat('voting'); setTypeCode(null); }}>
              <span className="tc-visual" aria-hidden="true"><FORMAT_ICON.voting className="tc-icon" size={44} strokeWidth={1.6} /><span className="type-card-check"><Check size={14} strokeWidth={3} /></span></span>
              <span className="tc-body"><strong>Événement avec vote</strong><em className="tc-tagline">Le public vote, tu suis le classement en direct.</em><span className="tc-desc">Concours, élection, cérémonie de récompenses… Candidats, votes gratuits ou payants, classement, billetterie en option.</span></span>
            </button></li>
            <li><button type="button" className={`type-card type-card-visual is-format${format === 'ticketing_only' ? ' is-on' : ''}`} aria-pressed={format === 'ticketing_only'} style={{ '--tc': '#1F1F24' } as CSSProperties} onClick={() => { setFormat('ticketing_only'); setTypeCode(null); }}>
              <span className="tc-visual" aria-hidden="true"><FORMAT_ICON.ticketing_only className="tc-icon" size={44} strokeWidth={1.6} /><span className="type-card-check"><Check size={14} strokeWidth={3} /></span></span>
              <span className="tc-body"><strong>Billetterie seule</strong><em className="tc-tagline">Tu vends tes billets en ligne, sans vote.</em><span className="tc-desc">Concert, soirée, spectacle, conférence… Paiement Mobile Money ou carte, billets avec QR code et contrôle à l’entrée.</span></span>
            </button></li>
          </ul>
          {format && <div className="create-flow-card-heading create-flow-subheading">
            <h2>Quel type d’événement organisez-vous ?</h2>
            <p>{ticketing ? 'Le type sert à classer l’événement et à adapter l’apparence des billets.' : 'Le type adapte le vocabulaire (candidates, artistes, équipes…), les rubriques de gestion et les thématiques du mini-site.'} Il reste modifiable tant que l’événement est en brouillon.</p>
          </div>}
          {format && !eventTypes && <div className="type-grid" aria-busy="true">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="type-card"><Skeleton lines={3} /></div>)}</div>}
          {format && allTypes && allTypes.length === 0 && <Notice tone="error" title="Les types d’événements ne peuvent pas être chargés.">Rechargez la page pour réessayer.</Notice>}
          {format && eventTypes && eventTypes.length > 0 && <>
            <ul className="type-grid">
              {eventTypes.map((t) => {
                const look = typeLook(t.code, t.description?.fr);
                const Icon = eventTypeIcon(t.code);
                const on = typeCode === t.code;
                return (
                  <li key={t.code}>
                    <button type="button" className={`type-card type-card-visual${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => setTypeCode(t.code)}
                      style={{ '--tc': look.color } as CSSProperties} title={t.description?.fr || undefined}>
                      <span className="tc-visual" aria-hidden="true"><Icon className="tc-icon" size={44} strokeWidth={1.6} /><span className="type-card-check"><Check size={14} strokeWidth={3} /></span></span>
                      <span className="tc-body">
                        <strong>{t.label.fr}</strong>
                        <em className="tc-tagline">{look.tagline}</em>
                        {t.description?.fr && <span className="tc-desc">{t.description.fr}</span>}
                        {!ticketing && <span className="tc-modules">
                          {t.defaultModules.map((m) => <i key={m} className="is-in"><Check size={11} strokeWidth={3} aria-hidden="true" />{MODULE_LABEL[m] ?? m}</i>)}
                          {t.allowedModules.map((m) => <i key={m} className="is-opt"><Plus size={11} strokeWidth={3} aria-hidden="true" />{MODULE_LABEL[m] ?? m}</i>)}
                        </span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {!ticketing && <p className="tc-legend"><span><i className="is-in"><Check size={11} strokeWidth={3} aria-hidden="true" />Rubrique</i> incluse</span><span><i className="is-opt"><Plus size={11} strokeWidth={3} aria-hidden="true" />Rubrique</i> disponible en option</span></p>}
          </>}
          <div className="actions create-flow-actions">
            <button type="button" className="btn btn-primary" disabled={!format || !typeCode} onClick={() => setStage(ticketing ? 'setup' : 'voting')}>Continuer</button>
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
          <TicketingEventForm eventType={typeCode ?? undefined} submitLabel="Enregistrer en brouillon et créer les billets"
            onSaved={(id) => { setContestId(id); setStage('candidates'); }} />
        </section>
      )}

      {stage === 'candidates' && ticketing && contestId && (
        <section className="create-flow-card">
          <div className="create-flow-card-heading">
            <span className="create-flow-kicker">ÉTAPE 3 / 3</span>
            <h2>Créez vos billets</h2>
            <p>Ajoute une ou plusieurs offres (Standard, VIP…) avec leur prix et leur quantité. Tu pourras régler les autres options (dates de vente, codes d’accès, limites, apparence du billet) dans la rubrique « Billetterie ».</p>
          </div>
          <TicketOffersStep contestId={contestId} onDone={() => router.push(`/espace/${contestId}`)} />
        </section>
      )}

    </div>
  );
}
