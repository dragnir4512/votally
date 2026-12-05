-- 027 — Générateur de mini-sites (phase 3)
--
-- Chaque événement peut avoir un mini-site composé de SECTIONS ordonnées (en-tête, hero, présentation,
-- participants, classement, galerie, FAQ…) et d'un THÈME (structure visuelle) personnalisé en profondeur
-- par des réglages de design (couleurs, polices, formes, ombres, animations…).
--
-- Brouillon et version publiée sont séparés : l'organisateur modifie le brouillon, l'aperçu le montre,
-- « Publier » le copie vers la version publique. Publier le site n'ouvre PAS les votes (décision du 5/12/2026).
--
-- Migration additive : aucune donnée existante n'est modifiée. Un concours sans site publié garde
-- exactement sa page actuelle (rendu historique basé sur contests.theme et contests.site_content).
-- Retour arrière : db/migrations/down/027_event_websites.down.sql

-- ---------- Catalogue des thèmes (structures visuelles) ----------
CREATE TABLE website_themes (
  code             text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  label            jsonb NOT NULL CHECK (jsonb_typeof(label) = 'object' AND label ? 'fr'),
  description      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(description) = 'object'),
  defaults         jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(defaults) = 'object'),  -- design + dispositions par défaut
  sort_order       integer NOT NULL DEFAULT 0,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ---------- Site d'un événement (1 par événement) ----------
CREATE TABLE event_websites (
  contest_id           uuid PRIMARY KEY REFERENCES contests(id) ON DELETE CASCADE,
  theme_code           text NOT NULL REFERENCES website_themes(code),
  settings             jsonb NOT NULL DEFAULT '{}'::jsonb
    CONSTRAINT event_websites_settings_object CHECK (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) <= 32768),
  draft_version        integer NOT NULL DEFAULT 1 CHECK (draft_version >= 1),
  published_theme_code text REFERENCES website_themes(code),
  published_settings   jsonb
    CONSTRAINT event_websites_published_settings_object CHECK (published_settings IS NULL OR jsonb_typeof(published_settings) = 'object'),
  published_version    integer CHECK (published_version IS NULL OR published_version >= 1),
  published_at         timestamptz,
  published_by         uuid REFERENCES users(id),
  -- Domaine personnalisé (ex. miss-douala.cm) : actif seulement après vérification DNS (enregistrement TXT)
  custom_domain        citext UNIQUE
    CONSTRAINT event_websites_domain_format CHECK (custom_domain IS NULL OR custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$'),
  domain_token         text CHECK (domain_token IS NULL OR domain_token ~ '^[a-f0-9]{32}$'),
  domain_verified_at   timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_websites_published_coherent CHECK (
    (published_version IS NULL) = (published_theme_code IS NULL) AND (published_version IS NULL) = (published_settings IS NULL)),
  CONSTRAINT event_websites_domain_needs_token CHECK (custom_domain IS NULL OR domain_token IS NOT NULL),
  CONSTRAINT event_websites_verified_needs_domain CHECK (domain_verified_at IS NULL OR custom_domain IS NOT NULL)
);
CREATE TRIGGER trg_event_websites_updated BEFORE UPDATE ON event_websites
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Sections (brouillon et version publiée) ----------
CREATE TABLE website_sections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id  uuid NOT NULL REFERENCES event_websites(contest_id) ON DELETE CASCADE,
  stage       text NOT NULL CHECK (stage IN ('draft','published')),
  key         text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),      -- identifiant stable (ancre #key), commun aux deux versions
  kind        text NOT NULL CHECK (kind IN (
                'header','hero','about','schedule','participants','categories','gallery','videos','ranking','results',
                'tickets','partners','faq','contact','countdown','stats','cta','custom','footer')),
  position    integer NOT NULL CHECK (position BETWEEN 0 AND 999),
  is_visible  boolean NOT NULL DEFAULT true,
  layout      text NOT NULL DEFAULT 'default' CHECK (layout ~ '^[a-z][a-z0-9-]{0,30}$'),
  content     jsonb NOT NULL DEFAULT '{}'::jsonb
    CONSTRAINT website_sections_content_object CHECK (jsonb_typeof(content) = 'object' AND pg_column_size(content) <= 65536),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contest_id, stage, key)
);
CREATE INDEX idx_website_sections_order ON website_sections (contest_id, stage, position);
CREATE TRIGGER trg_website_sections_updated BEFORE UPDATE ON website_sections
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Médias de l'événement (galerie photos, vidéos en liens externes) ----------
CREATE TABLE event_media (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id      uuid NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  participant_id  uuid,
  kind            text NOT NULL CHECK (kind IN ('photo','video')),
  upload_key      text REFERENCES uploads(key),
  video_url       text CHECK (video_url IS NULL OR (video_url ~ '^https://' AND length(video_url) <= 500)),
  caption         text CHECK (caption IS NULL OR length(caption) <= 300),
  sort_order      integer NOT NULL DEFAULT 0,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_media_participant_same_contest FOREIGN KEY (participant_id, contest_id) REFERENCES candidates (id, contest_id) ON DELETE CASCADE,
  CONSTRAINT event_media_kind_source CHECK (
    (kind = 'photo' AND upload_key IS NOT NULL AND video_url IS NULL) OR (kind = 'video' AND video_url IS NOT NULL AND upload_key IS NULL))
);
CREATE INDEX idx_event_media_contest ON event_media (contest_id, kind, sort_order) WHERE is_active;
CREATE TRIGGER trg_event_media_updated BEFORE UPDATE ON event_media
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Nouveaux usages de fichiers ----------
ALTER TABLE uploads DROP CONSTRAINT IF EXISTS uploads_purpose_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('candidate_image','contest_banner','contest_logo','kyc_id','kyc_org','event_media','participant_media','site_asset'));

-- ---------- Les 8 structures visuelles ----------
-- `defaults.design` = valeurs de départ du design ; `defaults.layouts` = disposition par défaut de chaque section.
-- L'organisateur peut tout surcharger : deux sites du même thème peuvent être très différents.
INSERT INTO website_themes (code, label, description, sort_order, defaults) VALUES
('editorial', '{"fr":"Éditorial","en":"Editorial"}', '{"fr":"Grandes typographies à empattement, colonnes et filets, comme un magazine."}', 1,
 '{"design":{"colors":{"primary":"#B4232A","accent":"#1F2A44","background":"#F6F1E7","surface":"#FFFFFF","text":"#1B1A17"},
   "fonts":{"heading":"Fraunces","body":"Lora"},"textScale":"large","headingCase":"normal","radius":"none","borderWidth":1,"shadow":"none",
   "spacing":"airy","buttonStyle":"sharp","cardStyle":"bordered","iconStyle":"line","animation":"subtle",
   "effects":{"grain":true,"glow":false,"pattern":"none"},"width":"normal"},
   "layouts":{"header":"centered","hero":"editorial","about":"two-columns","participants":"magazine","ranking":"table","gallery":"masonry","faq":"two-columns","partners":"logos","footer":"columns","schedule":"timeline","contact":"split","tickets":"list"}}'),
('premium', '{"fr":"Premium","en":"Premium"}', '{"fr":"Fond sombre, accents dorés, élégance et grands espaces."}', 2,
 '{"design":{"colors":{"primary":"#C9A45C","accent":"#E8D9B0","background":"#0E0D0B","surface":"#191714","text":"#F4EFE6"},
   "fonts":{"heading":"Cormorant Garamond","body":"Manrope"},"textScale":"large","headingCase":"normal","radius":"sm","borderWidth":1,"shadow":"soft",
   "spacing":"airy","buttonStyle":"outline","cardStyle":"bordered","iconStyle":"line","animation":"subtle",
   "effects":{"grain":false,"glow":true,"pattern":"none"},"width":"normal"},
   "layouts":{"header":"centered","hero":"centered","about":"highlights","participants":"cards-large","ranking":"podium","gallery":"carousel","faq":"accordion","partners":"logos","footer":"big","schedule":"list","contact":"cards","tickets":"cards"}}'),
('minimal', '{"fr":"Minimaliste","en":"Minimal"}', '{"fr":"Blanc, typographie nette, aucun superflu."}', 3,
 '{"design":{"colors":{"primary":"#111111","accent":"#5B5B5B","background":"#FFFFFF","surface":"#F5F5F4","text":"#111111"},
   "fonts":{"heading":"Inter","body":"Inter"},"textScale":"normal","headingCase":"normal","radius":"sm","borderWidth":1,"shadow":"none",
   "spacing":"airy","buttonStyle":"solid","cardStyle":"flat","iconStyle":"none","animation":"none",
   "effects":{"grain":false,"glow":false,"pattern":"none"},"width":"narrow"},
   "layouts":{"header":"minimal","hero":"centered","about":"text","participants":"list","ranking":"table","gallery":"grid","faq":"accordion","partners":"logos","footer":"simple","schedule":"list","contact":"cards","tickets":"list"}}'),
('sport', '{"fr":"Sportif","en":"Sport"}', '{"fr":"Diagonales, typographie condensée, tableau des scores."}', 4,
 '{"design":{"colors":{"primary":"#00C2FF","accent":"#FFD400","background":"#0B1220","surface":"#141E33","text":"#F2F6FF"},
   "fonts":{"heading":"Bebas Neue","body":"Barlow"},"textScale":"xl","headingCase":"upper","radius":"none","borderWidth":0,"shadow":"hard",
   "spacing":"compact","buttonStyle":"sharp","cardStyle":"elevated","iconStyle":"solid","animation":"lively",
   "effects":{"grain":false,"glow":false,"pattern":"diagonal"},"width":"wide"},
   "layouts":{"header":"split","hero":"poster","about":"highlights","participants":"grid","ranking":"bars","gallery":"grid","faq":"accordion","partners":"marquee","footer":"columns","schedule":"cards","contact":"cards","tickets":"cards"}}'),
('artistic', '{"fr":"Artistique","en":"Artistic"}', '{"fr":"Compositions asymétriques, formes organiques et couleurs vives."}', 5,
 '{"design":{"colors":{"primary":"#FF4F7B","accent":"#3A2BD8","background":"#FFF4E0","surface":"#FFFFFF","text":"#22163A"},
   "fonts":{"heading":"Syne","body":"Work Sans"},"textScale":"xl","headingCase":"normal","radius":"lg","borderWidth":2,"shadow":"hard",
   "spacing":"normal","buttonStyle":"pill","cardStyle":"bordered","iconStyle":"solid","animation":"lively",
   "effects":{"grain":true,"glow":false,"pattern":"dots"},"width":"wide"},
   "layouts":{"header":"classic","hero":"split","about":"highlights","participants":"magazine","ranking":"podium","gallery":"masonry","faq":"two-columns","partners":"cards","footer":"big","schedule":"cards","contact":"split","tickets":"cards"}}'),
('institutional', '{"fr":"Institutionnel","en":"Institutional"}', '{"fr":"Sobre, structuré et rassurant : élections, associations, organismes."}', 6,
 '{"design":{"colors":{"primary":"#0B4F8A","accent":"#14866D","background":"#F4F6F9","surface":"#FFFFFF","text":"#14213D"},
   "fonts":{"heading":"IBM Plex Sans","body":"IBM Plex Sans"},"textScale":"normal","headingCase":"normal","radius":"sm","borderWidth":1,"shadow":"soft",
   "spacing":"normal","buttonStyle":"solid","cardStyle":"bordered","iconStyle":"line","animation":"none",
   "effects":{"grain":false,"glow":false,"pattern":"none"},"width":"normal"},
   "layouts":{"header":"classic","hero":"split","about":"two-columns","participants":"list","ranking":"table","gallery":"grid","faq":"accordion","partners":"cards","footer":"columns","schedule":"timeline","contact":"cards","tickets":"list"}}'),
('spotlight', '{"fr":"Immersif","en":"Immersive"}', '{"fr":"Plein écran, lumières de scène, ambiance de soirée."}', 7,
 '{"design":{"colors":{"primary":"#A855F7","accent":"#22D3EE","background":"#07060D","surface":"#14111F","text":"#F5F3FF"},
   "fonts":{"heading":"Unbounded","body":"Outfit"},"textScale":"xl","headingCase":"upper","radius":"lg","borderWidth":0,"shadow":"strong",
   "spacing":"airy","buttonStyle":"gradient","cardStyle":"glass","iconStyle":"line","animation":"lively",
   "effects":{"grain":false,"glow":true,"pattern":"none"},"width":"full"},
   "layouts":{"header":"minimal","hero":"fullscreen","about":"highlights","participants":"carousel","ranking":"podium","gallery":"carousel","faq":"accordion","partners":"marquee","footer":"big","schedule":"timeline","contact":"cards","tickets":"cards"}}'),
('dynamic', '{"fr":"Moderne et dynamique","en":"Modern & dynamic"}', '{"fr":"Dégradés, cartes arrondies, bandeau défilant, énergie."}', 8,
 '{"design":{"colors":{"primary":"#FF5A1F","accent":"#7C3AED","background":"#FAFAFF","surface":"#FFFFFF","text":"#12122A"},
   "fonts":{"heading":"Sora","body":"Poppins"},"textScale":"large","headingCase":"normal","radius":"lg","borderWidth":0,"shadow":"medium",
   "spacing":"normal","buttonStyle":"gradient","cardStyle":"elevated","iconStyle":"solid","animation":"lively",
   "effects":{"grain":false,"glow":false,"pattern":"grid"},"width":"wide"},
   "layouts":{"header":"classic","hero":"split","about":"highlights","participants":"grid","ranking":"bars","gallery":"grid","faq":"accordion","partners":"marquee","footer":"columns","schedule":"cards","contact":"cards","tickets":"cards"}}');

COMMENT ON TABLE event_websites IS 'Mini-site d''un événement : thème, réglages de design (brouillon + publié), domaine personnalisé';
COMMENT ON TABLE website_sections IS 'Sections ordonnées du mini-site, en deux exemplaires : brouillon (draft) et publié (published)';
COMMENT ON TABLE event_media IS 'Galerie : photos hébergées (uploads) et vidéos en liens externes (YouTube, Vimeo, Facebook, TikTok, Instagram)';
