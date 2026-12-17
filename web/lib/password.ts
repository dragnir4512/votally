/** Règle du mot de passe, identique à celle de l'API (api/src/routes/auth.ts, PASSWORD_MIN_LENGTH). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_HINT = `${PASSWORD_MIN_LENGTH} caractères minimum, avec une minuscule, une majuscule et un chiffre.`;

/** Liste des règles avec leur état, pour un retour visuel pendant la saisie. */
export function passwordChecks(value: string) {
  return [
    { label: `${PASSWORD_MIN_LENGTH} caractères`, ok: value.length >= PASSWORD_MIN_LENGTH },
    { label: 'Une minuscule', ok: /[a-z]/.test(value) },
    { label: 'Une majuscule', ok: /[A-Z]/.test(value) },
    { label: 'Un chiffre', ok: /[0-9]/.test(value) },
  ];
}
export const passwordValid = (value: string) => passwordChecks(value).every((c) => c.ok);
