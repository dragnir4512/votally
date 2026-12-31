/** Mots désignant les participants d'un événement, accordés avec son type (« candidates », « équipes », « œuvres »…). */
const KIND_WORDS: Record<string, [one: string, many: string]> = {
  person: ['personne', 'personnes'], team: ['équipe', 'équipes'], group: ['groupe', 'groupes'], artist: ['artiste', 'artistes'], project: ['projet', 'projets'],
  artwork: ['œuvre', 'œuvres'], participant: ['participant', 'participants'], list: ['liste', 'listes'], other: ['participant', 'participants'],
};
const FEMININE = /^(personnes?|équipes?|œuvres?|listes?|candidates?|participantes?|danseuses?|chanteuses?|entreprises?|marques?|structures?|initiatives?|innovations?|start-?ups?)$/i;

export interface ParticipantWords { one: string; many: string; /** « Tous » ou « Toutes ». */ all: string }
const make = (one: string, many: string): ParticipantWords => ({ one, many, all: FEMININE.test(many.split(/\s+/)[0] ?? '') ? 'Toutes' : 'Tous' });

/**
 * Un seul genre de participant déclaré (équipe, artiste…) : ce mot. Sinon, ou pour le genre par défaut (« candidate »),
 * le vocabulaire du type d'événement, celui du menu : une page ne dit jamais « Candidates » en haut et « candidats » en bas.
 */
export function participantWords(kinds: (string | null | undefined)[], type?: { participantLabel?: string | null; participantLabelPlural?: string | null } | null): ParticipantWords {
  const set = new Set(kinds.map((k) => k ?? 'candidate'));
  const only = set.size === 1 ? [...set][0]! : null;
  const known = only ? KIND_WORDS[only] : undefined;
  if (known) return make(...known);
  const many = type?.participantLabelPlural?.trim().toLocaleLowerCase('fr');
  if (many) return make(type?.participantLabel?.trim().toLocaleLowerCase('fr') || many, many);
  return only === 'candidate' ? make('candidat', 'candidats') : make('participant', 'participants');
}
