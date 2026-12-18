// Apparence choisie dès la création d'un événement : logo et thématique du mini-site.
// La thématique est enregistrée exactement comme dans l'éditeur du mini-site (même calcul, même route),
// pour que l'organisateur retrouve son choix en ouvrant « Gérer le mini-site ».
import { api } from './client';
import { uploadFile } from './upload';
import { cleanDoc, type Doc } from './site/editor-state';
import { applyThematique, thematiqueFor, universeOf, type Thematique } from './site/thematiques';

type Website = { website: { version: number; themeCode: string; settings: Doc['settings']; sections: Doc['sections'] } };

export async function applyCreationThematique(contestId: string, eventType: string, next: Thematique): Promise<void> {
  const r = await api<Website>(`/contests/${contestId}/website`);
  const doc: Doc = {
    version: r.website.version, themeCode: r.website.themeCode,
    settings: { ...{ design: {}, identity: {}, seo: {}, nav: {} }, ...r.website.settings }, sections: r.website.sections,
  };
  if (doc.themeCode === next.code) return;
  const prev = thematiqueFor(universeOf(eventType), doc.themeCode);
  await api(`/contests/${contestId}/website`, { method: 'PUT', body: cleanDoc(applyThematique(doc, next, prev)) });
}

export async function uploadCreationLogo(contestId: string, file: File): Promise<void> {
  await uploadFile(`/contests/${contestId}/logo`, file);
}
