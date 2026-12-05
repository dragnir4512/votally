-- Retour arrière de 032 : retire les nouveaux déclencheurs et restaure audit_row_change() d'origine.
-- Les lignes de journal écrites entre-temps sont conservées (journal immuable).
DROP TRIGGER IF EXISTS trg_audit_voting_sessions ON voting_sessions;
DROP TRIGGER IF EXISTS trg_audit_ticket_types ON ticket_types;
DROP TRIGGER IF EXISTS trg_audit_members_delete ON contest_members;
DROP TRIGGER IF EXISTS trg_audit_members_update ON contest_members;
DROP TRIGGER IF EXISTS trg_audit_members_insert ON contest_members;
DROP TRIGGER IF EXISTS trg_audit_website_publication ON event_websites;
DROP TRIGGER IF EXISTS trg_audit_contest_delete ON contests;
DROP TRIGGER IF EXISTS trg_audit_contest_pricing ON contests;
DROP TRIGGER IF EXISTS trg_audit_contest_status ON contests;

CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := NULLIF(current_setting('votally.actor_id', true), '')::uuid;
BEGIN
  INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, before_data, after_data)
  VALUES (v_actor, CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END,
          lower(TG_OP) || '.' || TG_TABLE_NAME, TG_TABLE_NAME,
          COALESCE((to_jsonb(NEW) ->> 'id'), (to_jsonb(NEW) ->> 'key')),
          to_jsonb(OLD), to_jsonb(NEW));
  RETURN NEW;
END $$;
DROP FUNCTION IF EXISTS audit_redact(jsonb);
