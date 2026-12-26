ALTER TABLE users
  MODIFY email VARCHAR(190) NULL,
  MODIFY password_hash VARCHAR(100) NULL,
  ADD COLUMN phone VARCHAR(20) NULL AFTER email,
  ADD COLUMN google_sub VARCHAR(64) NULL AFTER phone,
  ADD COLUMN email_verified_at DATETIME NULL,
  ADD COLUMN blocked_at DATETIME NULL,
  ADD UNIQUE KEY users_phone (phone),
  ADD UNIQUE KEY users_google (google_sub);

CREATE TABLE plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(40) NOT NULL,
  name VARCHAR(60) NOT NULL,
  about VARCHAR(160) NOT NULL DEFAULT '',
  price_paise INT UNSIGNED NOT NULL DEFAULT 0,
  days INT UNSIGNED NULL,
  points TEXT NOT NULL,
  button VARCHAR(60) NOT NULL DEFAULT '',
  member_limit INT UNSIGNED NULL,
  tree_limit INT UNSIGNED NULL,
  invites TINYINT(1) NOT NULL DEFAULT 0,
  no_watermark TINYINT(1) NOT NULL DEFAULT 0,
  themes VARCHAR(40) NOT NULL DEFAULT '',
  highlight TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  position INT NOT NULL DEFAULT 0,
  UNIQUE KEY plans_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO plans (slug, name, about, price_paise, days, points, button, member_limit, tree_limit, invites, no_watermark, themes, highlight, position) VALUES
  ('free', 'Free', 'Try it with your close family', 0, NULL, '1 tree\n10 members\nPoster with watermark', 'Start free', 10, 1, 0, 0, 'Classic', 0, 1),
  ('family', 'Family yearly', 'The complete family archive', 99900, 365, 'Unlimited members\nMultiple trees\nPrivate invites\nAll themes\nPoster without watermark', 'Choose Family yearly', NULL, NULL, 1, 1, 'All', 1, 2),
  ('poster', 'Poster pack', 'One-time add-on for the wall print', 29900, NULL, 'HD PDF, no watermark\nA4 and A3 sizes\nDecorative frame', 'Choose Poster pack', 10, 1, 0, 1, 'Classic', 0, 3);

ALTER TABLE entitlements ADD COLUMN plan_id BIGINT UNSIGNED NULL AFTER user_id;

UPDATE entitlements e JOIN plans p ON p.slug = CAST(e.kind AS CHAR) COLLATE utf8mb4_unicode_ci SET e.plan_id = p.id;

ALTER TABLE entitlements
  ADD KEY entitlements_plan (plan_id),
  ADD KEY entitlements_active (user_id, ends_at),
  ADD CONSTRAINT entitlements_plan_fk FOREIGN KEY (plan_id) REFERENCES plans (id);

ALTER TABLE entitlements DROP INDEX entitlements_user, DROP COLUMN kind, MODIFY plan_id BIGINT UNSIGNED NOT NULL;

CREATE TABLE payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  order_id VARCHAR(60) NOT NULL,
  payment_id VARCHAR(60) NULL,
  amount_paise INT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  days INT UNSIGNED NULL,
  status ENUM('created','paid','failed','refunded') NOT NULL DEFAULT 'created',
  entitlement_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  UNIQUE KEY payments_order (order_id),
  KEY payments_payment (payment_id),
  KEY payments_status (status, paid_at),
  CONSTRAINT payments_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT payments_plan_fk FOREIGN KEY (plan_id) REFERENCES plans (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE settings (
  name VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(60) NOT NULL,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(200) NOT NULL DEFAULT '',
  body MEDIUMTEXT NOT NULL,
  place ENUM('none','menu','footer') NOT NULL DEFAULT 'footer',
  published TINYINT(1) NOT NULL DEFAULT 0,
  position INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY pages_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question VARCHAR(200) NOT NULL,
  answer TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO questions (position, question, answer) VALUES
  (1, 'Do I need any technical knowledge?', 'No. If you can fill in a name and tap a button, you can build the tree. The Auto arrange button tidies everything for you.'),
  (2, 'Who can see my family tree?', 'Only the people you invite. Someone without an invite sees no names or photos.'),
  (3, 'Who can see phone numbers and addresses?', 'Each profile has its own setting: joined family members, only admins and editors, or only that person.'),
  (4, 'How does an invited relative join?', 'They open the link you send by WhatsApp or email, confirm that the profile is theirs, and complete their own details.'),
  (5, 'Can I add children and elders who don’t use a phone?', 'Yes. They appear on the tree without any login. You can fill in their details for them.'),
  (6, 'What if I add someone in the wrong place?', 'Use Undo, or open the member and remove the wrong relationship. The person stays on the tree so you can connect them again.'),
  (7, 'What happens when the free tree is full?', 'Everything you added stays. To add an eleventh member, move to Family yearly.'),
  (8, 'What do I get with the Poster pack?', 'The framed poster in A4 or A3 without a watermark, for a one-time payment of ₹299.');

CREATE TABLE media (
  id CHAR(24) PRIMARY KEY,
  mime VARCHAR(20) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(160) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT admin_log_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
