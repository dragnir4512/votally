-- Retour arrière de 025. Refusé si une session secondaire existe (ses votes et ses règles seraient perdus).
-- 026 doit avoir été annulée avant (le runner impose l'ordre).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM voting_sessions WHERE NOT is_primary) THEN
    RAISE EXCEPTION 'Retour arrière 025 refusé : des sessions de vote secondaires existent';
  END IF;
  IF EXISTS (SELECT 1 FROM voting_sessions
              WHERE max_votes_per_order IS NOT NULL OR max_votes_per_voter IS NOT NULL OR category_id IS NOT NULL
                 OR results_published_at IS NOT NULL OR NOT show_vote_counts OR NOT follows_event_status
                 OR participation_conditions IS NOT NULL OR specific_rules IS NOT NULL OR settings <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Retour arrière 025 refusé : des sessions portent des règles que l''ancien schéma ne sait pas conserver';
  END IF;
END $$;

DROP VIEW voting_session_results;
DROP TABLE voting_session_counts;
ALTER TABLE votes       DROP CONSTRAINT votes_session_fk,       DROP COLUMN voting_session_id;
ALTER TABLE vote_orders DROP CONSTRAINT vote_orders_session_fk, DROP COLUMN voting_session_id;
ALTER TABLE vote_packs  DROP CONSTRAINT vote_packs_session_fk,  DROP COLUMN voting_session_id;
DROP TABLE voting_sessions;
DROP FUNCTION voting_sessions_check_rules();
DROP FUNCTION voting_sessions_guard_update();
DROP FUNCTION voting_sessions_guard_delete();
DELETE FROM platform_settings
 WHERE key IN ('max_vote_price_xaf','max_votes_per_order','max_choices_per_vote_limit','max_free_votes_per_period');
