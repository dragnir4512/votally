-- Retour arrière de 029. Refuse s'il ferait perdre des données créées depuis la phase 6.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM disputes) THEN
    RAISE EXCEPTION 'Retour arrière 029 refusé : des litiges sont enregistrés';
  END IF;
  IF EXISTS (SELECT 1 FROM contests WHERE event_type <> 'contest' OR category_code IS NOT NULL OR moderation_hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Retour arrière 029 refusé : des événements ont un type, une catégorie ou une modération';
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE staff_role IS NOT NULL AND staff_role <> 'super_admin') THEN
    RAISE EXCEPTION 'Retour arrière 029 refusé : des rôles d''équipe spécifiques sont attribués';
  END IF;
END $$;

DROP TABLE dispute_notes;
DROP TABLE disputes;
DROP FUNCTION disputes_guard_update();
DROP TRIGGER trg_vote_orders_block_hidden ON vote_orders;
DROP TRIGGER trg_ticket_orders_block_hidden ON ticket_orders;
DROP FUNCTION orders_block_hidden_contest();
DROP TRIGGER trg_audit_contest_moderation ON contests;
ALTER TABLE contests DROP CONSTRAINT contests_moderation_reason,
  DROP COLUMN moderation_hidden_at, DROP COLUMN moderation_reason, DROP COLUMN moderated_by;
DROP TRIGGER trg_audit_users_staff ON users;
DROP TRIGGER trg_users_sync_staff_role ON users;
DROP FUNCTION users_sync_staff_role();
ALTER TABLE users DROP CONSTRAINT users_staff_role_matches, DROP COLUMN staff_role;
DROP TRIGGER trg_contests_check_catalog ON contests;
DROP FUNCTION contests_check_catalog();
ALTER TABLE contests DROP COLUMN category_code;
DROP TABLE platform_categories;
DROP FUNCTION platform_categories_guard_update();
ALTER TABLE contests DROP COLUMN event_type;
DROP TABLE event_types;
DROP FUNCTION event_types_guard_update();
DROP FUNCTION event_modules_known(text[]);
