-- Santosh Parking: offline sync migration (plan section 2)
-- Additive only: no rename, no drop, no change to existing values. Safe to re-run.
-- Safe to run while the v9 app is live.

-- 2.1 Out data on the IN row + sync time (NULL synced_at = row created online through v9)
ALTER TABLE td_vehicle_in
  ADD COLUMN IF NOT EXISTS date_time_out  DATETIME     NULL AFTER car_out_flag,
  ADD COLUMN IF NOT EXISTS user_id_out    INT(11)      NULL AFTER date_time_out,
  ADD COLUMN IF NOT EXISTS device_id_out  VARCHAR(155) NULL AFTER user_id_out,
  ADD COLUMN IF NOT EXISTS synced_at      DATETIME     NULL AFTER device_id_out;

-- 2.2 Subscription receipt must be unique
ALTER TABLE td_vehicle_subscription
  ADD UNIQUE KEY IF NOT EXISTS uq_sub_receipt_no (receipt_no);

-- 2.3 Sync exceptions
CREATE TABLE IF NOT EXISTS td_sync_exception (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  customer_id   INT NOT NULL,
  trans_id      VARCHAR(36) NOT NULL,
  table_name    VARCHAR(50) NOT NULL,
  payload       LONGTEXT NOT NULL CHECK (JSON_VALID(payload)),
  reason        VARCHAR(255) NOT NULL,
  user_id       INT NULL,
  device_id     VARCHAR(100) NULL,
  resolved_flag CHAR(1) NOT NULL DEFAULT 'N',
  resolved_by   VARCHAR(100) NULL,
  resolved_at   DATETIME NULL,
  created_at    DATETIME NOT NULL,
  KEY idx_cust_resolved (customer_id, resolved_flag),
  KEY idx_trans (trans_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2.4 Keep the new columns filled when v9 checks a car out
CREATE TRIGGER IF NOT EXISTS trg_vehicle_out_fill_in AFTER INSERT ON td_vehicle_out FOR EACH ROW
  UPDATE td_vehicle_in
     SET date_time_out = NEW.date_time_out, user_id_out = NEW.user_id, device_id_out = NEW.device_id
   WHERE receipt_no = NEW.receipt_no AND date_time_out IS NULL;
