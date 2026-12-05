-- Phase 8 : journalisation des opérations sensibles, sans données secrètes.
--
-- 1. audit_row_change() n'écrit plus de secret dans le journal. Jusqu'ici, la ligne complète était copiée :
--    le changement de rôle d'un utilisateur stockait son password_hash (et totp_secret_enc), le gel ou la
--    modération d'un concours stockait access_password_hash, la revue KYC le numéro de retrait en clair.
--    Désormais ces champs sont retirés (ou masqués pour le numéro) AVANT l'écriture.
--    Les lignes déjà écrites ne sont pas modifiées : le journal est immuable par conception
--    (trg_audit_immutable) et aucune donnée n'est supprimée. Il n'est exposé par aucune route de l'API.
-- 2. Le nom d'action peut être donné en argument du déclencheur (ex. 'contest.status_changed').
-- 3. Nouvelles opérations journalisées : statut et tarif d'un événement, suppression d'un brouillon,
--    publication / dépublication du mini-site, équipe (invitation, rôle, révocation), offres de billets
--    (prix, capacité, activation, visibilité), sessions de vote (statut, type, prix).
-- Additive : aucune table, colonne ni donnée existante n'est supprimée.

CREATE OR REPLACE FUNCTION audit_redact(p jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p IS NULL THEN NULL ELSE
    (p - ARRAY['password_hash','access_password_hash','totp_secret_enc','invite_token_hash','domain_token','access_code','qr_token','qr_token_hash'])
    || CASE WHEN p ? 'payout_phone' AND p->>'payout_phone' IS NOT NULL
            THEN jsonb_build_object('payout_phone', '••••' || right(p->>'payout_phone', 3)) ELSE '{}'::jsonb END
  END
$$;

CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_actor uuid := NULLIF(current_setting('votally.actor_id', true), '')::uuid;
  v_row jsonb := to_jsonb(COALESCE(NEW, OLD));
BEGIN
  INSERT INTO audit_logs (actor_user_id, actor_type, action, object_type, object_id, before_data, after_data)
  VALUES (v_actor, CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END,
          COALESCE(TG_ARGV[0], lower(TG_OP) || '.' || TG_TABLE_NAME), TG_TABLE_NAME,
          COALESCE(v_row ->> 'id', v_row ->> 'key', v_row ->> 'contest_id'),
          CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE audit_redact(to_jsonb(OLD)) END,
          CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE audit_redact(to_jsonb(NEW)) END);
  RETURN COALESCE(NEW, OLD);
END $$;

-- Événements : publication, pause, clôture, archivage ; changement du type ou du prix du vote ; suppression d'un brouillon.
CREATE TRIGGER trg_audit_contest_status AFTER UPDATE OF status ON contests
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION audit_row_change('contest.status_changed');
CREATE TRIGGER trg_audit_contest_pricing AFTER UPDATE OF vote_type, vote_price_xaf, visibility ON contests
  FOR EACH ROW WHEN (NEW.vote_type IS DISTINCT FROM OLD.vote_type OR NEW.vote_price_xaf IS DISTINCT FROM OLD.vote_price_xaf
                     OR NEW.visibility IS DISTINCT FROM OLD.visibility)
  EXECUTE FUNCTION audit_row_change('contest.voting_terms_changed');
CREATE TRIGGER trg_audit_contest_delete AFTER DELETE ON contests
  FOR EACH ROW EXECUTE FUNCTION audit_row_change('contest.deleted');

-- Mini-site : publication et dépublication.
CREATE TRIGGER trg_audit_website_publication AFTER UPDATE OF published_version, published_theme_code ON event_websites
  FOR EACH ROW WHEN (NEW.published_version IS DISTINCT FROM OLD.published_version OR NEW.published_theme_code IS DISTINCT FROM OLD.published_theme_code)
  EXECUTE FUNCTION audit_row_change('website.publication_changed');

-- Équipe : invitations, acceptation, changement de rôle, révocation.
CREATE TRIGGER trg_audit_members_insert AFTER INSERT ON contest_members
  FOR EACH ROW EXECUTE FUNCTION audit_row_change('team.member_added');
CREATE TRIGGER trg_audit_members_update AFTER UPDATE OF role, status ON contest_members
  FOR EACH ROW WHEN (NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION audit_row_change('team.member_changed');
CREATE TRIGGER trg_audit_members_delete AFTER DELETE ON contest_members
  FOR EACH ROW EXECUTE FUNCTION audit_row_change('team.member_removed');

-- Billetterie : prix, capacité, activation, visibilité d'une offre.
CREATE TRIGGER trg_audit_ticket_types AFTER UPDATE OF price_xaf, capacity, is_active, visibility ON ticket_types
  FOR EACH ROW WHEN (NEW.price_xaf IS DISTINCT FROM OLD.price_xaf OR NEW.capacity IS DISTINCT FROM OLD.capacity
                     OR NEW.is_active IS DISTINCT FROM OLD.is_active OR NEW.visibility IS DISTINCT FROM OLD.visibility)
  EXECUTE FUNCTION audit_row_change('ticket_type.updated');

-- Sessions de vote : ouverture, pause, clôture ; type et prix du vote.
CREATE TRIGGER trg_audit_voting_sessions AFTER UPDATE OF status, vote_type, vote_price_xaf ON voting_sessions
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status OR NEW.vote_type IS DISTINCT FROM OLD.vote_type
                     OR NEW.vote_price_xaf IS DISTINCT FROM OLD.vote_price_xaf)
  EXECUTE FUNCTION audit_row_change('voting_session.updated');
