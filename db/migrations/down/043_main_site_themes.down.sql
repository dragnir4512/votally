-- Retour arrière de 043 : les sites qui utilisent un nouveau thème passent sur l'ancien thème le plus proche.
-- Contenus, images, sections et couleurs choisies sont conservés (settings n'est pas modifié).
UPDATE event_websites SET theme_code = m.old
  FROM (VALUES ('signature','minimal'), ('cinematic','spotlight'), ('horizon','institutional'), ('glamour','premium')) AS m(new, old)
 WHERE theme_code = m.new;
UPDATE event_websites SET published_theme_code = m.old
  FROM (VALUES ('signature','minimal'), ('cinematic','spotlight'), ('horizon','institutional'), ('glamour','premium')) AS m(new, old)
 WHERE published_theme_code = m.new;
DELETE FROM website_themes WHERE code IN ('signature', 'cinematic', 'horizon', 'glamour');
-- L'ancienne version de l'API ne connaît pas `looks` (apparences gardées des thèmes quittés) : elle refuserait l'enregistrement.
UPDATE event_websites SET settings = settings - 'looks', published_settings = published_settings - 'looks'
 WHERE settings ? 'looks' OR published_settings ? 'looks';
