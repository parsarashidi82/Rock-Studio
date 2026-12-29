-- ============================================================
-- ROK – Growing Together | MySQL Schema (utf8mb4)
-- سازگار با MySQL 8+، MariaDB 10.5+، Aiven، TiDB Cloud، Railway
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(24) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS islands (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id INT UNSIGNED NOT NULL,
  name VARCHAR(64) NOT NULL,
  planet_id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  pos_x INT NOT NULL DEFAULT 0,
  pos_y INT NOT NULL DEFAULT 60,
  environment_state VARCHAR(32) NOT NULL DEFAULT 'seedling',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_islands_owner (owner_id),
  KEY idx_islands_planet_pos (planet_id, pos_x, pos_y),
  CONSTRAINT fk_islands_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trees (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id INT UNSIGNED NOT NULL,
  island_id INT UNSIGNED NOT NULL,
  planet_id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  pos_dx INT NOT NULL DEFAULT 0,
  pos_dy INT NOT NULL DEFAULT 6,
  grid_size TINYINT UNSIGNED NOT NULL DEFAULT 55,
  pixel_art MEDIUMTEXT NOT NULL,
  message VARCHAR(120) NOT NULL DEFAULT 'A little green for a better universe.',
  likes_count INT UNSIGNED NOT NULL DEFAULT 0,
  visits_count INT UNSIGNED NOT NULL DEFAULT 0,
  planted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- محدودیت نسخه اول: یک درخت برای هر کاربر (در آینده قابل تغییر با حذف این UNIQUE KEY)
  UNIQUE KEY uq_trees_owner (owner_id),
  KEY idx_trees_island (island_id),
  KEY idx_trees_planet (planet_id),
  CONSTRAINT fk_trees_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_trees_island FOREIGN KEY (island_id) REFERENCES islands(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tree_likes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tree_likes (tree_id, user_id),
  CONSTRAINT fk_likes_tree FOREIGN KEY (tree_id) REFERENCES trees(id) ON DELETE CASCADE,
  CONSTRAINT fk_likes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- بازدیدهای یکتا: هر کاربر لاگین‌شده برای هر درخت حداکثر یک بار شمارنده visits_count را زیاد می‌کند
CREATE TABLE IF NOT EXISTS tree_views (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tree_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tree_views (tree_id, user_id),
  CONSTRAINT fk_views_tree FOREIGN KEY (tree_id) REFERENCES trees(id) ON DELETE CASCADE,
  CONSTRAINT fk_views_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campaign_stages (
  stage_number TINYINT UNSIGNED PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  goal_trees INT UNSIGNED NOT NULL,
  unlocks_planet TINYINT UNSIGNED NOT NULL,
  atmosphere_theme VARCHAR(32) NOT NULL DEFAULT 'indigo',
  reward_label VARCHAR(120) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campaign_state (
  id TINYINT UNSIGNED PRIMARY KEY,
  total_trees INT UNSIGNED NOT NULL DEFAULT 0,
  current_stage TINYINT UNSIGNED NOT NULL DEFAULT 1,
  unlocked_planets JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- داده‌های اولیه مراحل کمپین (قابل توسعه در آینده)
INSERT INTO campaign_stages (stage_number, name, goal_trees, unlocks_planet, atmosphere_theme, reward_label)
VALUES
  (1, 'First Atmosphere', 1000, 1, 'blue-bloom', 'Planet 1 turns blue & lush; Planet 2 unlocks'),
  (2, 'Living Galaxy', 100000, 2, 'emerald-nebula', 'Planet 2 flourishes; Planet 3 unlocks')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  goal_trees = VALUES(goal_trees),
  unlocks_planet = VALUES(unlocks_planet),
  atmosphere_theme = VALUES(atmosphere_theme),
  reward_label = VALUES(reward_label);

INSERT INTO campaign_state (id, total_trees, current_stage, unlocked_planets)
VALUES (1, 0, 1, JSON_ARRAY(1))
ON DUPLICATE KEY UPDATE id = id;

-- ============================================================
-- پنل مدیریت پورتفولیو (/admin) — جدا و بدون Foreign Key به جداول کمپین
-- این جداول هنگام اولین ورود مدیر به پنل نیز با CREATE TABLE IF NOT EXISTS به‌صورت خودکار ساخته می‌شوند.
-- ============================================================

CREATE TABLE IF NOT EXISTS portfolio_projects (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL,
  title VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Web',
  image_url VARCHAR(1024) NOT NULL DEFAULT '',
  full_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  scroll_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  video_url VARCHAR(1024) NOT NULL DEFAULT '',
  hover_start FLOAT NULL,
  hover_end FLOAT NULL,
  client VARCHAR(160) NOT NULL DEFAULT '',
  year VARCHAR(20) NOT NULL DEFAULT '',
  services TEXT NOT NULL,
  description TEXT NOT NULL,
  tags TEXT NOT NULL,
  external_url VARCHAR(1024) NOT NULL DEFAULT '',
  placeholder TINYINT(1) NOT NULL DEFAULT 0,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_portfolio_projects_slug (slug),
  KEY idx_portfolio_projects_pub_order (is_published, sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS portfolio_meta (
  meta_key VARCHAR(96) PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  rl_key VARCHAR(64) PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  reset_at BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- پنل مدیریت پورتفولیو (/admin) — جدا و بدون Foreign Key به جداول کمپین
-- این جداول هنگام اولین ورود مدیر به پنل نیز با CREATE TABLE IF NOT EXISTS به‌صورت خودکار ساخته می‌شوند.
-- ============================================================

CREATE TABLE IF NOT EXISTS portfolio_projects (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL,
  title VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Web',
  image_url VARCHAR(1024) NOT NULL DEFAULT '',
  full_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  scroll_image_url VARCHAR(1024) NOT NULL DEFAULT '',
  video_url VARCHAR(1024) NOT NULL DEFAULT '',
  hover_start FLOAT NULL,
  hover_end FLOAT NULL,
  client VARCHAR(160) NOT NULL DEFAULT '',
  year VARCHAR(20) NOT NULL DEFAULT '',
  services TEXT NOT NULL,
  description TEXT NOT NULL,
  tags TEXT NOT NULL,
  external_url VARCHAR(1024) NOT NULL DEFAULT '',
  placeholder TINYINT(1) NOT NULL DEFAULT 0,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_portfolio_projects_slug (slug),
  KEY idx_portfolio_projects_pub_order (is_published, sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS portfolio_meta (
  meta_key VARCHAR(96) PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  rl_key VARCHAR(64) PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  reset_at BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
