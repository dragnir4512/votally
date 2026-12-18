import { Award, CalendarDays, Crown, Drama, GraduationCap, Landmark, Medal, MicVocal, Music, Presentation, Sparkles, Tent, Ticket, Trophy, Users, Vote, type LucideIcon } from 'lucide-react';

/** Refonte (capture 1) : une icône par type d'événement (les types ajoutés plus tard prennent l'icône générique). */
const ICONS: Record<string, LucideIcon> = {
  show: Drama, conference: Presentation, contest: Award, beauty_pageant: Crown, talent_show: MicVocal, election: Landmark,
  music: Music, sport: Medal, festival: Tent, awards: Trophy, association: Users, student: GraduationCap, custom: Sparkles,
};
export const eventTypeIcon = (code: string | null | undefined): LucideIcon => (code && ICONS[code]) || CalendarDays;
export const FORMAT_ICON: Record<'voting' | 'ticketing_only', LucideIcon> = { voting: Vote, ticketing_only: Ticket };
