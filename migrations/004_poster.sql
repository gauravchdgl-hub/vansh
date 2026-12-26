ALTER TABLE members ADD COLUMN about VARCHAR(600) NOT NULL DEFAULT '' AFTER gender;

ALTER TABLE trees ADD COLUMN poster TEXT NULL;

ALTER TABLE plans ADD COLUMN all_themes TINYINT(1) NOT NULL DEFAULT 0 AFTER no_watermark;

UPDATE plans SET all_themes = 1 WHERE slug = 'family' OR themes = 'All';

ALTER TABLE plans DROP COLUMN themes;
