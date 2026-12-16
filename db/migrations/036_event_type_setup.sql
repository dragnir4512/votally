-- 036 : création simplifiée des événements de vote, adaptée à chaque type (16/12/2026).
--
-- Ajout seulement : une colonne `setup` sur les types d'événements, qui décrit ce que la création propose
-- pour ce type (catégories suggérées, champs de la fiche candidat, présentation de la page publique, modèle
-- de règlement, réglages conseillés). Aucune donnée existante n'est modifiée ni supprimée ; les événements
-- déjà créés ne changent pas. Les valeurs saisies par l'organisateur vont dans les colonnes existantes
-- (event_categories, candidates.profile, contests.rules, contests.site_content).
--
-- Format de `setup` (lu par l'API et l'interface, tout est facultatif) :
--   layout        : 'portraits' | 'categories' | 'media' | 'list' | 'teams' | 'grid'  (présentation de la page)
--   audiences     : pour les concours de beauté, vocabulaire selon le choix Miss / Mister / les deux
--   categories    : [{ name, audience?, preset? }]  (preset = cochée par défaut)
--   fields        : [{ key, label, type: 'text'|'number'|'url'|'textarea', placeholder?, public? }]
--   rules         : modèle de règlement ({nom} = nom de l'événement)
--   resultsDisplay: affichage des résultats conseillé ('realtime' | 'on_close')
--   voteType      : type de vote conseillé ('free' | 'paid' | 'mixed')

ALTER TABLE event_types ADD COLUMN setup jsonb NOT NULL DEFAULT '{}'::jsonb
  CONSTRAINT event_types_setup_object CHECK (jsonb_typeof(setup) = 'object' AND pg_column_size(setup) <= 32768);
COMMENT ON COLUMN event_types.setup IS 'Assistant de création : catégories suggérées, champs candidat, présentation publique, modèle de règlement (036)';

UPDATE event_types SET setup = $json${
  "layout": "portraits",
  "audiences": {
    "miss":   { "label": "Miss seulement",   "participant": { "fr": "Candidate", "fr_pl": "Candidates" } },
    "mister": { "label": "Mister seulement", "participant": { "fr": "Candidat",  "fr_pl": "Candidats" } },
    "both":   { "label": "Miss et Mister",   "participant": { "fr": "Candidat(e)", "fr_pl": "Candidat(e)s" } }
  },
  "categories": [
    { "name": "Miss", "audience": "miss", "preset": true },
    { "name": "Mister", "audience": "mister", "preset": true },
    { "name": "Miss Photogénie", "audience": "miss" },
    { "name": "Miss Élégance", "audience": "miss" },
    { "name": "Mister Charisme", "audience": "mister" },
    { "name": "Prix du public" }
  ],
  "fields": [
    { "key": "age", "label": "Âge", "type": "number", "placeholder": "22" },
    { "key": "city", "label": "Ville", "type": "text", "placeholder": "Douala" },
    { "key": "occupation", "label": "Études ou métier", "type": "text", "placeholder": "Étudiante en droit" },
    { "key": "height", "label": "Taille", "type": "text", "placeholder": "1,75 m" },
    { "key": "motto", "label": "Devise ou passion", "type": "text", "placeholder": "La beauté au service de l'éducation" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote est ouvert à tous, en ligne, pendant la période annoncée sur la page de l'événement.\n2. Seuls les votes validés (paiement confirmé ou vote gratuit vérifié) sont comptés.\n3. Le classement du public compte pour la sélection finale, aux côtés de l'avis du jury.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.\n5. Les décisions du comité d'organisation sont définitives.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'beauty_pageant';

UPDATE event_types SET setup = $json${
  "layout": "categories",
  "categories": [
    { "name": "Meilleur artiste", "preset": true },
    { "name": "Révélation de l'année", "preset": true },
    { "name": "Meilleur clip", "preset": true },
    { "name": "Meilleure collaboration" },
    { "name": "Prix d'honneur" },
    { "name": "Prix du public" }
  ],
  "fields": [
    { "key": "work", "label": "Œuvre ou réalisation", "type": "text", "placeholder": "Titre, album, projet…" },
    { "key": "mediaUrl", "label": "Lien vidéo ou audio", "type": "url", "placeholder": "https://youtube.com/…" },
    { "key": "organization", "label": "Structure ou label", "type": "text" }
  ],
  "rules": "Règlement — {nom}\n\n1. Chaque nommé concourt dans sa catégorie ; un gagnant est désigné par catégorie.\n2. Le vote du public est ouvert en ligne pendant la période annoncée.\n3. Seuls les votes validés sont comptés.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.\n5. Les résultats sont proclamés lors de la cérémonie.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'awards';

UPDATE event_types SET setup = $json${
  "layout": "media",
  "categories": [
    { "name": "Urbain" },
    { "name": "Gospel" },
    { "name": "Tradi-moderne" },
    { "name": "Groupe ou collaboration" }
  ],
  "fields": [
    { "key": "work", "label": "Titre présenté", "type": "text" },
    { "key": "mediaUrl", "label": "Lien pour écouter (YouTube, Audiomack…)", "type": "url", "placeholder": "https://" },
    { "key": "city", "label": "Ville", "type": "text" }
  ],
  "rules": "Règlement — {nom}\n\n1. Chaque artiste présente une œuvre originale.\n2. Le vote du public est ouvert en ligne pendant la période annoncée.\n3. Seuls les votes validés sont comptés.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.\n5. Les décisions de l'organisation sont définitives.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'music';

UPDATE event_types SET setup = $json${
  "layout": "media",
  "categories": [
    { "name": "Chant" }, { "name": "Danse" }, { "name": "Humour" }, { "name": "Cuisine" }, { "name": "Autre talent" }
  ],
  "fields": [
    { "key": "discipline", "label": "Discipline", "type": "text", "placeholder": "Chant, danse, slam…" },
    { "key": "mediaUrl", "label": "Lien vidéo de la prestation", "type": "url", "placeholder": "https://" },
    { "key": "city", "label": "Ville", "type": "text" }
  ],
  "rules": "Règlement — {nom}\n\n1. Les talents sont départagés par étapes (casting, demi-finale, finale).\n2. Le vote du public est ouvert en ligne pendant la période annoncée.\n3. Seuls les votes validés sont comptés.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.\n5. Les décisions du jury et de l'organisation sont définitives.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'talent_show';

UPDATE event_types SET setup = $json${
  "layout": "portraits",
  "categories": [
    { "name": "Miss campus" }, { "name": "Mister campus" }, { "name": "Délégué(e)" }, { "name": "Bureau des étudiants" }
  ],
  "fields": [
    { "key": "program", "label": "Filière", "type": "text", "placeholder": "Génie informatique" },
    { "key": "level", "label": "Niveau", "type": "text", "placeholder": "Licence 2" },
    { "key": "pitch", "label": "Programme ou slogan", "type": "textarea" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote est ouvert aux étudiants et au public en ligne pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Toute tentative de fraude entraîne l'annulation des votes concernés.\n4. Les résultats sont proclamés par l'organisation.",
  "resultsDisplay": "realtime",
  "voteType": "mixed"
}$json$::jsonb WHERE code = 'student';

UPDATE event_types SET setup = $json${
  "layout": "list",
  "categories": [
    { "name": "Président(e)" }, { "name": "Secrétaire" }, { "name": "Trésorier(e)" }
  ],
  "fields": [
    { "key": "position", "label": "Poste visé", "type": "text" },
    { "key": "pitch", "label": "Programme ou mot de présentation", "type": "textarea" }
  ],
  "rules": "Règlement — {nom}\n\n1. Chaque votant vote pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Les résultats sont publiés à la clôture du vote.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.",
  "resultsDisplay": "on_close",
  "voteType": "free"
}$json$::jsonb WHERE code = 'election';

UPDATE event_types SET setup = $json${
  "layout": "list",
  "categories": [{ "name": "Prix du public" }],
  "fields": [
    { "key": "role", "label": "Rôle ou fonction", "type": "text" },
    { "key": "pitch", "label": "Mot de présentation", "type": "textarea" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote est ouvert pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Les résultats sont publiés par l'organisation.\n4. Toute tentative de fraude entraîne l'annulation des votes concernés.",
  "resultsDisplay": "on_close",
  "voteType": "free"
}$json$::jsonb WHERE code = 'association';

UPDATE event_types SET setup = $json${
  "layout": "teams",
  "categories": [
    { "name": "Meilleure équipe" }, { "name": "Meilleur joueur" }, { "name": "Meilleur buteur" }
  ],
  "fields": [
    { "key": "club", "label": "Club ou équipe", "type": "text" },
    { "key": "position", "label": "Poste", "type": "text", "placeholder": "Attaquant" },
    { "key": "jersey", "label": "Numéro de maillot", "type": "number" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote du public est ouvert en ligne pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Toute tentative de fraude entraîne l'annulation des votes concernés.\n4. Les décisions de l'organisation sont définitives.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'sport';

UPDATE event_types SET setup = $json${
  "layout": "media",
  "categories": [],
  "fields": [
    { "key": "work", "label": "Titre ou spectacle", "type": "text" },
    { "key": "mediaUrl", "label": "Lien pour écouter ou voir", "type": "url", "placeholder": "https://" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote du public est ouvert en ligne pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Toute tentative de fraude entraîne l'annulation des votes concernés.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code = 'festival';

UPDATE event_types SET setup = $json${
  "layout": "grid",
  "categories": [],
  "fields": [
    { "key": "city", "label": "Ville ou quartier", "type": "text" }
  ],
  "rules": "Règlement — {nom}\n\n1. Le vote est ouvert en ligne pendant la période annoncée.\n2. Seuls les votes validés sont comptés.\n3. Toute tentative de fraude entraîne l'annulation des votes concernés.\n4. Les décisions de l'organisation sont définitives.",
  "resultsDisplay": "realtime",
  "voteType": "paid"
}$json$::jsonb WHERE code IN ('contest', 'custom');
