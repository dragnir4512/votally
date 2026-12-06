-- 033 — Billets personnalisés : informations de l'événement et personnalisation facultative des billets.
-- Ajout seul : une colonne JSON vide par défaut. Un événement sans réglage garde le billet automatique
-- (identité du mini-site). Le contenu est validé par l'API (api/src/ticketing/look.ts, ticketSettingsSchema).
ALTER TABLE contests
  ADD COLUMN ticket_settings jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(ticket_settings) = 'object' AND pg_column_size(ticket_settings) <= 16384);
