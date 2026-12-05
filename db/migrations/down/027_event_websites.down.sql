-- Retour arrière de 027. Refuse s'il existe des données que l'ancien schéma ne sait pas représenter.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM event_websites WHERE published_version IS NOT NULL) THEN
    RAISE EXCEPTION 'Retour arrière 027 refusé : des mini-sites sont publiés (leur design serait perdu)';
  END IF;
  IF EXISTS (SELECT 1 FROM event_media) THEN
    RAISE EXCEPTION 'Retour arrière 027 refusé : des médias de galerie existent (ils seraient perdus)';
  END IF;
  IF EXISTS (SELECT 1 FROM uploads WHERE purpose IN ('event_media','participant_media','site_asset')) THEN
    RAISE EXCEPTION 'Retour arrière 027 refusé : des fichiers utilisent les nouveaux usages (event_media, participant_media, site_asset)';
  END IF;
END $$;

DROP TABLE event_media;
DROP TABLE website_sections;
DROP TABLE event_websites;
DROP TABLE website_themes;

ALTER TABLE uploads DROP CONSTRAINT IF EXISTS uploads_purpose_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_purpose_check
  CHECK (purpose IN ('candidate_image','contest_banner','contest_logo','kyc_id','kyc_org'));
