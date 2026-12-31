import { describe, expect, it } from 'vitest';
import { participantWords } from '../lib/site/words';

describe('mots des participants', () => {
  const miss = { participantLabel: 'Candidate', participantLabelPlural: 'Candidates' };
  it('suit le type d’événement pour le genre par défaut, comme le menu', () => {
    expect(participantWords(['candidate', undefined], miss)).toEqual({ one: 'candidate', many: 'candidates', all: 'Toutes' });
    expect(participantWords(['candidate'], { participantLabel: 'Équipe', participantLabelPlural: 'Équipes' }).all).toBe('Toutes');
    expect(participantWords(['candidate'], { participantLabel: 'Nommé', participantLabelPlural: 'Nommés' })).toEqual({ one: 'nommé', many: 'nommés', all: 'Tous' });
  });
  it('un genre déclaré l’emporte ; genres mélangés : le mot du type', () => {
    expect(participantWords(['artwork', 'artwork'], miss).many).toBe('œuvres');
    expect(participantWords(['team', 'artist'], miss).many).toBe('candidates');
  });
  it('sans type connu', () => {
    expect(participantWords(['candidate']).many).toBe('candidats');
    expect(participantWords([]).many).toBe('participants');
  });
});
