import { Award, CalendarDays, Crown, Drama, GraduationCap, Landmark, Medal, MicVocal, Music, Presentation, Sparkles, Tent, Ticket, Trophy, Users, Vote, type LucideIcon } from 'lucide-react';

/** Refonte (capture 1) : une icône par type d'événement (les types ajoutés plus tard prennent l'icône générique). */
const ICONS: Record<string, LucideIcon> = {
  show: Drama, conference: Presentation, contest: Award, beauty_pageant: Crown, talent_show: MicVocal, election: Landmark,
  music: Music, sport: Medal, festival: Tent, awards: Trophy, association: Users, student: GraduationCap, custom: Sparkles,
};
export const eventTypeIcon = (code: string | null | undefined): LucideIcon => (code && ICONS[code]) || CalendarDays;
export const FORMAT_ICON: Record<'voting' | 'ticketing_only', LucideIcon> = { voting: Vote, ticketing_only: Ticket };

/**
 * Identité visuelle de chaque type (choix du type à la création) : une couleur sobre propre au type et une accroche
 * courte, pour reconnaître le type d'un coup d'œil sans lire de paragraphe.
 */
export const TYPE_LOOK: Record<string, { color: string; tagline: string }> = {
  contest: { color: '#B4491F', tagline: 'Un vote public, un classement, un gagnant.' },
  beauty_pageant: { color: '#9B3550', tagline: 'Miss, Mister ou les deux, avec fiches et photos.' },
  talent_show: { color: '#A86A12', tagline: 'Chant, danse, humour : le public choisit.' },
  election: { color: '#1F4E79', tagline: 'Bureau, délégués, représentants.' },
  awards: { color: '#8A6A12', tagline: 'Des catégories, des nommés, une soirée.' },
  music: { color: '#1F6B5E', tagline: 'Artistes, titres, clips : le public vote.' },
  sport: { color: '#25703A', tagline: 'Équipes et joueurs, matchs et trophées.' },
  festival: { color: '#B85A1B', tagline: 'Billets d’abord, votes en option.' },
  association: { color: '#4A5565', tagline: 'Assemblées, prix et projets de membres.' },
  student: { color: '#2A5DA8', tagline: 'Campus, écoles et soirées étudiantes.' },
  custom: { color: '#3F3F46', tagline: 'Tout autre événement, à ta façon.' },
  show: { color: '#7A2E3A', tagline: 'Concert, spectacle, soirée.' },
  conference: { color: '#24527A', tagline: 'Conférence, séminaire, forum.' },
};
export const typeLook = (code: string | null | undefined, fallback?: string) => (code && TYPE_LOOK[code]) || { color: '#3F3F46', tagline: fallback ?? 'Participants et rubriques adaptés.' };
