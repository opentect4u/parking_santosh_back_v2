// Admin panel: "Sync Exceptions" page (offline spec section 7).
// Lists td_sync_exception rows written by /v10/api/sync/push, shows the incoming / existing / expected
// data side by side, and lets the admin mark a row resolved (resolved_by = the admin's login id).
// Type 'A' admins see only their own location (customer_id); type 'S' sees all.
const { q, one } = require("../../model/Sync.model");
const { getAllCustomerList } = require("./customer.controller");
const logger = require("../../model/LoggerModel");

// Every code the sync push can write (Sync.controller.js). Shown in the "Reason" filter.
const REASON_CODES = [
  "DUPLICATE_CHECKOUT",
  "AMOUNT_MISMATCH",
  "INVALID_SUBSCRIPTION",
  "INVALID_REFERENCE",
  "CUSTOMER_MISMATCH",
  "DATA_CONFLICT",
  "DUPLICATE_IN",
  "DUPLICATE_SUBSCRIPTION",
  "INVALID_PAYLOAD",
];

const adminOf = (req) => req.session.user.userData;
const isLocalAdmin = (req) => adminOf(req).user_type === "A";

// GET /superadmin/sync_exceptions
const sync_exceptions = async (req, res) => {
  try {
    const cust = await getAllCustomerList();
    let customers = cust.suc > 0 ? cust.msg : [];
    if (isLocalAdmin(req)) customers = customers.filter((c) => String(c.customer_id) === String(adminOf(req).customer_id));
    res.render("common/layouts/main", {
      title: "Sync Exceptions",
      page_path: "super_admin/sync_exception/sync_exception",
      customer: customers,
      reason_codes: REASON_CODES,
      local_admin: isLocalAdmin(req),
    });
  } catch (err) {
    logger.error(err);
    res.redirect("/superadmin_login");
  }
};

// The driver may hand the JSON column back already parsed, or as text.
function parsePayload(v) {
  if (v && typeof v === "object" && !Buffer.isBuffer(v)) return v;
  try {
    return JSON.parse(String(v || "{}"));
  } catch (_) {
    return { raw: String(v) };
  }
}

// DUPLICATE_CHECKOUT stores the earlier checkout as user_id / device_id: show them on the same lines as the
// incoming user_id_out / device_id_out, so the two checkouts sit side by side.
function sameNames(code, existing) {
  if (!existing || code !== "DUPLICATE_CHECKOUT") return existing;
  const { user_id, device_id, diff_s, ...rest } = existing;
  return { ...rest, user_id_out: user_id, device_id_out: device_id, seconds_apart: diff_s };
}

// POST /superadmin/sync_exceptions/list  { cust_id, frm_dt, to_dt, reason, resolved }
// frm_dt / to_dt: yyyy-mm-dd (IST dates, created_at is IST server time). resolved: '', 'N' or 'Y'.
const sync_exception_list = async (req, res) => {
  try {
    const b = req.body || {};
    const where = [];
    const params = [];
    if (isLocalAdmin(req)) {
      where.push("e.customer_id = ?");
      params.push(adminOf(req).customer_id);
    } else if (b.cust_id) {
      where.push("e.customer_id = ?");
      params.push(b.cust_id);
    }
    if (b.frm_dt) {
      where.push("e.created_at >= ?");
      params.push(`${b.frm_dt} 00:00:00`);
    }
    if (b.to_dt) {
      where.push("e.created_at <= ?");
      params.push(`${b.to_dt} 23:59:59`);
    }
    if (b.reason && REASON_CODES.includes(b.reason)) {
      where.push("e.reason LIKE ?");
      params.push(`${b.reason}:%`);
    }
    if (b.resolved === "Y" || b.resolved === "N") {
      where.push("e.resolved_flag = ?");
      params.push(b.resolved);
    }
    const rows = await q(
      null,
      `SELECT e.id, e.customer_id, c.customer_name, e.trans_id, e.table_name, e.payload, e.reason,
              e.user_id, o.operator_name, u.user_id AS operator_mobile, e.device_id, e.resolved_flag, e.resolved_by,
              DATE_FORMAT(e.resolved_at, '%Y-%m-%d %H:%i:%s') AS resolved_at,
              DATE_FORMAT(e.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM td_sync_exception e
         LEFT JOIN md_customer c ON c.customer_id = e.customer_id
         LEFT JOIN md_user u ON u.id = e.user_id
         LEFT JOIN md_operator o ON o.user_id = u.user_id
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ORDER BY e.resolved_flag ASC, e.created_at DESC, e.id DESC
        LIMIT 1000`,
      params
    );
    const msg = rows.map((r) => {
      const p = parsePayload(r.payload);
      const code = String(r.reason || "").split(":")[0];
      return {
        ...r,
        payload: undefined,
        code,
        message: String(r.reason || "").slice(code.length + 1).trim(),
        kind: p.kind || null,
        // side by side: what the phone sent / what the server already had / what the server computed
        incoming: { row: p.row || null, in: p.in || null },
        existing: sameNames(code, p.existing || p.subscription || null),
        expected: p.expected || null,
      };
    });
    res.send({ suc: 1, msg });
  } catch (err) {
    logger.error(err);
    res.send({ suc: 0, msg: "Could not load the sync exceptions." });
  }
};

// POST /superadmin/sync_exceptions/resolve  { id }
const sync_exception_resolve = async (req, res) => {
  try {
    const id = parseInt((req.body || {}).id, 10);
    if (!id) return res.send({ suc: 0, msg: "Missing exception id." });
    const row = await one(null, "SELECT id, customer_id, resolved_flag FROM td_sync_exception WHERE id = ?", [id]);
    if (!row) return res.send({ suc: 0, msg: "Exception not found." });
    if (isLocalAdmin(req) && String(row.customer_id) !== String(adminOf(req).customer_id)) {
      return res.send({ suc: 0, msg: "This exception belongs to another location." });
    }
    if (row.resolved_flag === "Y") return res.send({ suc: 0, msg: "Already resolved." });
    const by = String(adminOf(req).user_id || adminOf(req).user_name || "admin").slice(0, 100);
    await q(
      null,
      "UPDATE td_sync_exception SET resolved_flag = 'Y', resolved_by = ?, resolved_at = NOW() WHERE id = ? AND resolved_flag = 'N'",
      [by, id]
    );
    res.send({ suc: 1, msg: "Marked resolved." });
  } catch (err) {
    logger.error(err);
    res.send({ suc: 0, msg: "Could not mark it resolved." });
  }
};

module.exports = { sync_exceptions, sync_exception_list, sync_exception_resolve, REASON_CODES };
