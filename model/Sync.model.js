// Helpers for the v10 sync API: parameterised queries and one DB transaction per record.
// Uses the existing pool (config/Db.config.js); Master.model.js is not touched.
const db = require('../config/Db.config');

const pool = db.promise();

// Read datetime columns as IST text, never as JS Date (time zone rule, plan section 6)
const DT = (col, alias) => `DATE_FORMAT(${col}, '%Y-%m-%d %H:%i:%s') AS ${alias || col.split('.').pop()}`;
const D = (col, alias) => `DATE_FORMAT(${col}, '%Y-%m-%d') AS ${alias || col.split('.').pop()}`;

async function q(conn, sql, params = []) {
  const [rows] = await (conn || pool).query(sql, params);
  return rows;
}

async function one(conn, sql, params = []) {
  const rows = await q(conn, sql, params);
  return rows[0] || null;
}

// Run fn(conn) inside BEGIN/COMMIT; ROLLBACK on any error.
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/**
 * Write a sync exception unless the same one exists (same key, reason code and device).
 * @returns {boolean} true if a new row was written
 */
async function addException(conn, { customer_id, trans_id, table_name, code, message, payload, user_id, device_id }) {
  const reason = `${code}: ${message}`.slice(0, 255);
  const dup = await one(conn,
    `SELECT id FROM td_sync_exception WHERE trans_id=? AND table_name=? AND reason LIKE ? AND (device_id <=> ?) LIMIT 1`,
    [String(trans_id), table_name, `${code}:%`, device_id || null]);
  if (dup) return false;
  await q(conn,
    `INSERT INTO td_sync_exception (customer_id, trans_id, table_name, payload, reason, user_id, device_id, created_at)
     VALUES (?,?,?,?,?,?,?,NOW())`,
    [customer_id || 0, String(trans_id), table_name, JSON.stringify(payload || {}), reason, user_id || null, device_id || null]);
  return true;
}

module.exports = { pool, q, one, withTransaction, addException, DT, D };
