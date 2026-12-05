/** Phase 7 — étapes de démarrage d'un organisateur, calculées uniquement à partir de données réelles de l'API. */
export interface OnboardingInput {
  kycStatus: string | null | undefined;
  contests: { id: string; status: string; candidatesCount?: number; sitePublished?: boolean; myRole?: string }[];
}
export interface OnboardingStep { key: string; title: string; text: string; done: boolean; inProgress?: boolean; href: string; cta: string; optional?: boolean }

export function onboardingSteps({ kycStatus, contests }: OnboardingInput): OnboardingStep[] {
  const own = contests.filter((c) => !c.myRole || c.myRole === 'owner');
  const first = own.find((c) => c.status === 'draft') ?? own[0];
  const target = (suffix = '') => (first ? `/espace/${first.id}${suffix}` : '/espace/nouveau');
  const withParticipants = own.some((c) => (c.candidatesCount ?? 0) >= 2);
  return [
    { key: 'account', title: 'Compte créé et vérifié', text: 'Votre adresse ou votre numéro a été confirmé par un code.', done: true, href: '/espace/compte', cta: 'Mon compte' },
    { key: 'event', title: 'Créer votre premier événement', text: 'Choisissez un type d’événement : le vocabulaire et les rubriques s’adaptent.', done: own.length > 0, href: '/espace/nouveau', cta: 'Créer un événement' },
    { key: 'participants', title: 'Ajouter vos participants', text: 'Au moins deux participants sont nécessaires pour ouvrir les votes.', done: withParticipants, href: target(), cta: 'Ajouter des participants' },
    { key: 'publish', title: 'Publier l’événement', text: 'Le public peut alors voir la page, voter et acheter des billets.', done: own.some((c) => c.status !== 'draft'), href: target(), cta: 'Publier' },
    { key: 'site', title: 'Personnaliser le mini-site', text: 'Thème, sections, galerie : donnez une identité à votre événement.', done: own.some((c) => c.sitePublished === true), href: target('/site'), cta: 'Ouvrir l’éditeur', optional: true },
    { key: 'kyc', title: 'Vérifier votre identité', text: 'Obligatoire pour retirer vos recettes vers Mobile Money.', done: kycStatus === 'approved', inProgress: kycStatus === 'pending', href: '/espace/compte', cta: kycStatus === 'rejected' ? 'Corriger mon dossier' : 'Vérifier mon identité' },
  ];
}

export function onboardingProgress(steps: OnboardingStep[]) {
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  return { done, total: required.length, complete: done === required.length, next: required.find((s) => !s.done && !s.inProgress) ?? steps.find((s) => !s.done && !s.inProgress) ?? null };
}
