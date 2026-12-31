import type { Thematique } from '../thematiques';
import { SIGNATURE } from './signature';
import { SPOTLIGHT } from './spotlight';
import { HORIZON } from './horizon';
import { GLAMOUR } from './glamour';

/** Les thèmes proposés aux organisateurs, dans l'ordre d'affichage. Le premier est présélectionné. Guide : docs/MINI_SITES.md. */
export const MAIN_THEMES: Thematique[] = [SIGNATURE, SPOTLIGHT, HORIZON, GLAMOUR];
export const DEFAULT_THEME = SIGNATURE;
