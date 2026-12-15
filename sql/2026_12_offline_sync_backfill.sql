-- Optional backfill: fills only the new, empty out columns of cars already out.
-- No existing value changes. Safe to re-run.
UPDATE td_vehicle_in a
JOIN td_vehicle_out b ON b.receipt_no = a.receipt_no
SET a.date_time_out = b.date_time_out, a.user_id_out = b.user_id, a.device_id_out = b.device_id
WHERE a.car_out_flag = 'Y' AND a.date_time_out IS NULL;
