-- ============================================================
--  LIVE DATABASE UPDATE FOR v10 (offline app)
--  Works on MySQL 8 and MariaDB 10. Safe to run again.
-- ============================================================
--  Only ADDS things. No existing row, value, column or table is changed or deleted:
--    1. td_vehicle_in           : 4 new empty columns
--    2. td_sync_exception       : 1 new table
--    3. td_vehicle_subscription : 1 unique key on receipt_no
--
--  BEFORE: take a backup of the live database, and SELECT THE LIVE DATABASE in your SQL tool.
--  Run this file BEFORE uploading the new backend, at a quiet time.
-- ============================================================

-- Check: this must show your LIVE database name.
SELECT DATABASE() AS database_name, VERSION() AS server_version;

-- 1. New columns in td_vehicle_in (each one is added only if it is missing)
SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_in' AND COLUMN_NAME = 'date_time_out') = 0,
  'ALTER TABLE td_vehicle_in ADD COLUMN date_time_out DATETIME NULL AFTER car_out_flag', 'SELECT ''date_time_out already exists'' AS info');
PREPARE st FROM @s;
EXECUTE st;
DEALLOCATE PREPARE st;

SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_in' AND COLUMN_NAME = 'user_id_out') = 0,
  'ALTER TABLE td_vehicle_in ADD COLUMN user_id_out INT NULL AFTER date_time_out', 'SELECT ''user_id_out already exists'' AS info');
PREPARE st FROM @s;
EXECUTE st;
DEALLOCATE PREPARE st;

SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_in' AND COLUMN_NAME = 'device_id_out') = 0,
  'ALTER TABLE td_vehicle_in ADD COLUMN device_id_out VARCHAR(155) NULL AFTER user_id_out', 'SELECT ''device_id_out already exists'' AS info');
PREPARE st FROM @s;
EXECUTE st;
DEALLOCATE PREPARE st;

SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_in' AND COLUMN_NAME = 'synced_at') = 0,
  'ALTER TABLE td_vehicle_in ADD COLUMN synced_at DATETIME NULL AFTER device_id_out', 'SELECT ''synced_at already exists'' AS info');
PREPARE st FROM @s;
EXECUTE st;
DEALLOCATE PREPARE st;

-- 2. New table for the "Sync Exceptions" page (starts empty)
CREATE TABLE IF NOT EXISTS td_sync_exception (
  id            BIGINT NOT NULL AUTO_INCREMENT,
  customer_id   INT NOT NULL,
  trans_id      VARCHAR(36) NOT NULL,
  table_name    VARCHAR(50) NOT NULL,
  payload       LONGTEXT NOT NULL,
  reason        VARCHAR(255) NOT NULL,
  user_id       INT NULL,
  device_id     VARCHAR(100) NULL,
  resolved_flag CHAR(1) NOT NULL DEFAULT 'N',
  resolved_by   VARCHAR(100) NULL,
  resolved_at   DATETIME NULL,
  created_at    DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_cust_resolved (customer_id, resolved_flag),
  KEY idx_trans (trans_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 3. A subscription receipt number can be saved only once.
--    Added only if it is missing AND live has no duplicate receipt numbers.
SET @has_key = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_subscription' AND INDEX_NAME = 'uq_sub_receipt_no');
SET @dups = (SELECT COUNT(*) FROM (SELECT receipt_no FROM td_vehicle_subscription WHERE receipt_no IS NOT NULL GROUP BY receipt_no HAVING COUNT(*) > 1) x);
SET @s = IF(@has_key > 0, 'SELECT ''uq_sub_receipt_no already exists'' AS info',
  IF(@dups > 0, 'SELECT ''NOT ADDED: duplicate subscription receipt numbers found'' AS info',
  'ALTER TABLE td_vehicle_subscription ADD UNIQUE KEY uq_sub_receipt_no (receipt_no)'));
PREPARE st FROM @s;
EXECUTE st;
DEALLOCATE PREPARE st;

-- 4. Result: must show 4, 1, 1
SELECT
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_in'
     AND COLUMN_NAME IN ('date_time_out', 'user_id_out', 'device_id_out', 'synced_at')) AS new_columns_must_be_4,
  (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_sync_exception') AS new_table_must_be_1,
  (SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'td_vehicle_subscription'
     AND INDEX_NAME = 'uq_sub_receipt_no') AS unique_key_must_be_1;
