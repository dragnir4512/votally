-- Retour arrière de 039 : remet chaque section à sa position d'origine (si la section existe encore).
UPDATE website_sections s SET position = b.position FROM website_sections_order_039 b WHERE b.section_id = s.id;
DROP TABLE IF EXISTS website_sections_order_039;
