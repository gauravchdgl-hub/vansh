CREATE TABLE admins (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  env_hash VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME NULL,
  UNIQUE KEY admins_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  admin_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  CONSTRAINT admin_sessions_fk FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO admins (email, password_hash) SELECT email, password_hash FROM users WHERE is_admin = 1 AND email IS NOT NULL AND password_hash IS NOT NULL;

ALTER TABLE admin_log ADD COLUMN admin_email VARCHAR(190) NOT NULL DEFAULT '' AFTER user_id;

UPDATE admin_log l JOIN users u ON u.id = l.user_id SET l.admin_email = COALESCE(u.email, u.name);

ALTER TABLE admin_log DROP FOREIGN KEY admin_log_user_fk;

ALTER TABLE admin_log DROP COLUMN user_id;

ALTER TABLE users DROP COLUMN is_admin;
