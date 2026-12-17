-- Refonte (capture 20) : une seule source pour le nom, le logo et la bannière d'un événement.
--
-- L'éditeur du mini-site enregistrait jusqu'ici son propre logo et sa propre bannière (event_websites.settings ->
-- identity), sans les répercuter dans « Informations générales » (contests.theme.logoKey, contests.banner_key).
-- Désormais l'événement est l'unique source ; l'éditeur modifie directement l'événement.
-- Reprise : le logo et la bannière choisis dans l'éditeur (brouillon, donc la valeur la plus récente) deviennent
-- ceux de l'événement, puis ces clés sont retirées du brouillon. Le nom affiché du site (siteName) n'est pas recopié :
-- le nom de l'événement fait foi.
-- Aucune image n'est supprimée (les fichiers restent dans uploads).

UPDATE contests c
   SET theme = jsonb_set(c.theme, '{logoKey}', w.settings #> '{identity,logoKey}', true)
  FROM event_websites w
 WHERE w.contest_id = c.id AND jsonb_typeof(w.settings #> '{identity,logoKey}') = 'string';

UPDATE contests c
   SET banner_key = w.settings #>> '{identity,bannerKey}'
  FROM event_websites w
 WHERE w.contest_id = c.id AND jsonb_typeof(w.settings #> '{identity,bannerKey}') = 'string';

UPDATE event_websites
   SET settings = jsonb_set(settings, '{identity}', (settings -> 'identity') - 'logoKey' - 'bannerKey' - 'siteName')
 WHERE jsonb_typeof(settings -> 'identity') = 'object'
   AND (settings -> 'identity') ?| ARRAY['logoKey','bannerKey','siteName'];
