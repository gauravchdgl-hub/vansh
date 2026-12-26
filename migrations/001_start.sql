CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  name VARCHAR(60) NOT NULL,
  gender ENUM('m','f') NULL,
  photo_id CHAR(24) NULL,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY sessions_user (user_id),
  KEY sessions_expires (expires_at),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_resets (
  token_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  CONSTRAINT resets_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE entitlements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('family','poster') NOT NULL,
  source VARCHAR(30) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY entitlements_user (user_id, kind, ends_at),
  CONSTRAINT entitlements_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE trees (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(24) NOT NULL,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  root_uid VARCHAR(24) NOT NULL,
  hand_placed TINYINT(1) NOT NULL DEFAULT 0,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY trees_public (public_id),
  KEY trees_owner (owner_id),
  CONSTRAINT trees_owner_fk FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id BIGINT UNSIGNED NOT NULL,
  uid VARCHAR(24) NOT NULL,
  name VARCHAR(60) NOT NULL DEFAULT '',
  gender ENUM('m','f') NOT NULL,
  photo_id CHAR(24) NULL,
  facebook VARCHAR(200) NOT NULL DEFAULT '',
  instagram VARCHAR(200) NOT NULL DEFAULT '',
  linkedin VARCHAR(200) NOT NULL DEFAULT '',
  email VARCHAR(200) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  address VARCHAR(200) NOT NULL DEFAULT '',
  contact_privacy ENUM('family','editors','me') NOT NULL DEFAULT 'family',
  x DOUBLE NOT NULL DEFAULT 0,
  y DOUBLE NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY members_uid (tree_id, uid),
  CONSTRAINT members_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE relationships (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id BIGINT UNSIGNED NOT NULL,
  uid VARCHAR(24) NOT NULL,
  type ENUM('parent','partner','sibling') NOT NULL,
  member_a BIGINT UNSIGNED NOT NULL,
  member_b BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY relationships_uid (tree_id, uid),
  KEY relationships_a (member_a),
  KEY relationships_b (member_b),
  CONSTRAINT relationships_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE,
  CONSTRAINT relationships_a_fk FOREIGN KEY (member_a) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT relationships_b_fk FOREIGN KEY (member_b) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tree_access (
  tree_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  role ENUM('viewer','editor','admin') NOT NULL,
  joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tree_id, user_id),
  UNIQUE KEY access_member (member_id),
  KEY access_user (user_id),
  CONSTRAINT access_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE,
  CONSTRAINT access_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT access_member_fk FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE invites (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  role ENUM('viewer','editor','admin') NOT NULL,
  channel ENUM('whatsapp','email') NOT NULL,
  sent_to VARCHAR(200) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  accepted_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  UNIQUE KEY invites_token (token_hash),
  KEY invites_member (member_id),
  CONSTRAINT invites_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE,
  CONSTRAINT invites_member_fk FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
  CONSTRAINT invites_user_fk FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE photos (
  id CHAR(24) PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  tree_id BIGINT UNSIGNED NULL,
  mime VARCHAR(20) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY photos_tree (tree_id),
  KEY photos_user (user_id),
  CONSTRAINT photos_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT photos_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE activity (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(40) NOT NULL,
  member_uid VARCHAR(24) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY activity_tree (tree_id, created_at),
  CONSTRAINT activity_tree_fk FOREIGN KEY (tree_id) REFERENCES trees (id) ON DELETE CASCADE,
  CONSTRAINT activity_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
