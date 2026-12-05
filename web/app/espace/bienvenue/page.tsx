'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../../lib/client';
import type { MyContest } from '../../../lib/creator';
import { onboardingProgress, onboardingSteps } from '../../../lib/onboarding';
import { useMe } from '../../../lib/session';
import { Notice, Skeleton } from '../../../components/ui/States';

/** Phase 7 — accueil d'un nouvel organisateur : progression réelle vers la première publication. */
export default function Bienvenue() {
  const me = useMe();
  const [contests, setContests] = useState<MyContest[] | null>(null);
  const [kyc, setKyc] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([api<{ contests: MyContest[] }>('/contests'), api<{ kyc: { status: string } | null }>('/me/kyc').catch(() => ({ kyc: null }))])
      .then(([c, k]) => { setContests(c.contests); setKyc(k.kyc?.status ?? null); })
      .catch(() => setFailed(true));
  }, []);

  const steps = contests ? onboardingSteps({ kycStatus: kyc, contests }) : null;
  const progress = steps ? onboardingProgress(steps) : null;
  const firstName = (me.fullName ?? '').trim().split(/\s+/)[0];

  return (
    <div className="onb">
      <section className="onb-hero">
        <p className="vt-kicker">Bienvenue sur VOTALLY</p>
        <h1>{progress?.complete ? 'Tout est prêt' : `Bonjour${firstName ? ` ${firstName}` : ''}, lançons votre événement.`}</h1>
        <p>{progress?.complete ? 'Votre compte est entièrement configuré. Retrouvez vos événements dans le tableau de bord.' : 'Suivez ces étapes dans l’ordre : chacune se valide automatiquement dès que l’action est faite.'}</p>
        {progress && <div className="onb-progress"><div className="onb-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label="Progression">
          <span style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div><small>{progress.done} / {progress.total} étapes</small></div>}
      </section>

      {failed && <Notice tone="error" title="Impossible de charger votre progression." action={<button className="vt-btn vt-btn-outline vt-btn-sm" type="button" onClick={() => window.location.reload()}>Réessayer</button>}>Vérifiez votre connexion.</Notice>}
      {!steps && !failed && <div className="onb-steps" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="onb-step"><span className="onb-step-mark" /><Skeleton lines={2} /><span /></div>)}</div>}
      {steps && (
        <ol className="onb-steps">
          {steps.map((s, i) => {
            const isNext = progress?.next?.key === s.key;
            return (
              <li key={s.key} className={`onb-step${s.done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}>
                <span className="onb-step-mark" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
                <div><h3>{s.title}{s.optional && <small className="muted"> · facultatif</small>}</h3><p>{s.text}</p></div>
                {s.done ? <span className="onb-step-state">Fait</span>
                  : s.inProgress ? <span className="onb-step-state">En cours de vérification</span>
                    : <Link className={`vt-btn ${isNext ? 'vt-btn-primary' : 'vt-btn-outline'} vt-btn-sm`} href={s.href}>{s.cta}</Link>}
              </li>
            );
          })}
        </ol>
      )}
      <p className="center small" style={{ marginTop: '1.6rem' }}><Link href="/espace">Aller au tableau de bord →</Link></p>
    </div>
  );
}
