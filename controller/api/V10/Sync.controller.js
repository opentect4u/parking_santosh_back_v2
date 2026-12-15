// v10 offline sync: POST /v10/api/sync/pull and POST /v10/api/sync/push
// Plan: doc/Santosh_Parking_Offline_Plan.md sections 3, 5 and 6.
const crypto = require('crypto');
const Joi = require('joi');
const { q, one, withTransaction, addException, DT, D } = require('../../../model/Sync.model');
const fare = require('../../../utils/fare');

const RECEIPT_BASE = 1e12; // receipt_no = setting_id * 1e12 + ms since 2026-01-01 IST
const MAX_RECORDS = 200;
const OUT_TIME_TOLERANCE_S = 120; // a resent OUT within ±2 min is the same checkout
const DTS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const DS = /^\d{4}-\d{2}-\d{2}$/;

const ok = (data) => ({ status: true, message: 'Success', data });
const fail = (code, message) => ({ status: false, code, message });

class SyncException extends Error {
  constructor(code, message, extra) { super(message); this.code = code; this.extra = extra || {}; }
}

// ---------------------------------------------------------------- pull
async function loadMasters(customer_id, device_id) {
  const setting = await one(null, `SELECT * FROM md_setting WHERE customer_id=? AND app_id=? LIMIT 1`, [customer_id, device_id]);
  if (!setting) return null;
  const [vehicles, rates, rates_monthly, gst, receipt_setting, shifts] = await Promise.all([
    q(null, `SELECT * FROM md_vehicle WHERE customer_id=? ORDER BY vehicle_id`, [customer_id]),
    q(null, `SELECT sl_no, vehicle_id, rate_type, from_hour, to_hour, vehicle_rate, rate_flag, night_day_flag
             FROM md_rate_dtls WHERE customer_id=? ORDER BY vehicle_id, night_day_flag, from_hour, sl_no`, [customer_id]),
    q(null, `SELECT sl_no, vehicle_id, no_of_days, vehicle_rate FROM md_rate_dtls_monthly WHERE customer_id=? ORDER BY sl_no`, [customer_id]),
    one(null, `SELECT gst_mode, gst_number, cgst, sgst, igst FROM md_gst WHERE customer_id=? AND gst_flag='Y' LIMIT 1`, [customer_id]),
    q(null, `SELECT * FROM md_receipt_setting WHERE customer_id=?`, [customer_id]),
    q(null, `SELECT shift_id, shift_name, f_time, t_time FROM md_shift WHERE customer_id=? ORDER BY f_time`, [customer_id]),
  ]);
  if (gst) ['cgst', 'sgst', 'igst'].forEach((k) => { gst[k] = Number(gst[k]); });
  // report password hash goes to the device for the offline report check; the rest of the setting as-is
  const masters = { setting, vehicles, rates, rates_monthly, gst, receipt_setting, shifts };
  const version = crypto.createHash('sha1').update(JSON.stringify(masters)).digest('hex');
  return { masters, version };
}

function serialPrefix(setting_id, now = new Date()) {
  // '1' + setting_id(4) + YYMM  (IST month)
  const ist = fare.formatIst(now.getTime()); // 'YYYY-MM-DD ...'
  const yymm = ist.slice(2, 4) + ist.slice(5, 7);
  return '1' + String(setting_id).padStart(4, '0') + yymm;
}

const pull = async (req, res) => {
  try {
    const t = req.user; // login snapshot from the token
    const body = req.body || {};
    const user = await one(null, `SELECT id, user_id, customer_id, device_id, allow_flag FROM md_user WHERE id=?`, [t.id]);
    if (!user || user.allow_flag !== 'Y') return res.json(fail('USER_BLOCKED', 'User is not allowed'));
    if (user.device_id !== t.device_id) return res.json(fail('DEVICE_CHANGED', 'This user has logged in on another device. Please log in again.'));

    const m = await loadMasters(user.customer_id, t.device_id);
    if (!m) return res.json(fail('NO_SETTING', 'Please set general setting'));
    const { setting } = m.masters;

    const profile = await one(null,
      `SELECT a.id, a.user_id, a.customer_id, d.operator_name, b.customer_name, b.location_id, b.mobile_no, b.cust_addr,
              IF(b.customer_type = 'P', 'Rs.', IF(b.customer_type = 'T', 'Toll Fare', '')) customer_type, b.customer_type customer_type_id
         FROM md_user a JOIN md_customer b ON b.customer_id=a.customer_id JOIN md_operator d ON d.user_id=a.user_id
        WHERE a.id=?`, [user.id]);

    const subscriptions = await q(null,
      `SELECT receipt_no, vehicle_id, vehicle_no, ${D('start_date')}, ${D('end_date')}, no_of_days
         FROM td_vehicle_subscription
        WHERE customer_id=? AND status='A' AND end_date >= CURDATE() ORDER BY end_date`, [user.customer_id]);

    const prefix = serialPrefix(setting.setting_id);
    const counters = await one(null,
      `SELECT (SELECT MAX(serial_no) FROM td_vehicle_in WHERE serial_no BETWEEN ? AND ?) AS serial_last,
              (SELECT MAX(receipt_no) FROM td_vehicle_in WHERE receipt_no BETWEEN ? AND ?) AS receipt_last`,
      [Number(prefix) * 1e5, Number(prefix) * 1e5 + 99999, setting.setting_id * RECEIPT_BASE, (setting.setting_id + 1) * RECEIPT_BASE - 1]);
    const now = await one(null, `SELECT ${DT('NOW()', 'server_time')}`);

    const changed = body.master_version !== m.version;
    res.json(ok({
      server_time: now.server_time,
      master_version: m.version,
      changed,
      device: { setting_id: setting.setting_id, app_id: setting.app_id, customer_id: setting.customer_id, device_type: setting.device_type },
      user: profile,
      ...(changed ? m.masters : { setting }),
      subscriptions,
      counters: {
        serial_prefix: prefix,
        serial_last: counters.serial_last ? String(counters.serial_last) : null,
        receipt_last: counters.receipt_last ? String(counters.receipt_last) : null,
      },
    }));
  } catch (e) {
    console.log('sync/pull', e);
    res.json(fail('SERVER_ERROR', e.message));
  }
};

// ---------------------------------------------------------------- push: validation
const money = Joi.number().precision(2).required();
const inRowSchema = Joi.object({
  customer_id: Joi.number().integer().required(),
  serial_no: Joi.alternatives(Joi.number(), Joi.string().pattern(/^\d+$/)).allow(null),
  vehicle_id: Joi.number().integer().required(),
  vehicle_no: Joi.string().trim().max(50).required(),
  date_time_in: Joi.string().pattern(DTS).required(),
  user_id_in: Joi.number().integer().required(),
  device_id: Joi.string().max(155).allow(null, ''),
  intype: Joi.string().valid('R', 'M').default('R'),
  monthly_bill_no: Joi.string().max(150).allow(null, ''),
  receipt_type: Joi.string().valid('S', 'M').allow(null),
  oprn_mode: Joi.string().max(255).allow(null),
  advance: Joi.object({
    advance_amt: money, cgst: Joi.number().default(0), sgst: Joi.number().default(0), igst: Joi.number().default(0),
    gst_flag: Joi.string().valid('Y', 'N').default('N'), created_at: Joi.string().pattern(DTS),
  }).allow(null),
}).unknown(true);

const outRowSchema = Joi.object({
  date_time_out: Joi.string().pattern(DTS).required(),
  user_id_out: Joi.number().integer().required(),
  device_id_out: Joi.string().max(155).required(),
  base_amt: money, cgst: money, sgst: money, igst: money, paid_amt: money,
  advance_amt: Joi.number().default(0),
  gst_flag: Joi.string().valid('Y', 'N').required(),
  trans_flag: Joi.string().valid('A', 'P').required(),
  pay_mode: Joi.string().valid('C', 'U').default('C'),
}).unknown(true);

const subRowSchema = Joi.object({
  customer_id: Joi.number().integer().required(),
  vehicle_id: Joi.number().integer().required(),
  vehicle_no: Joi.string().trim().max(20).required(),
  mst_id: Joi.number().integer().required(),
  no_of_days: Joi.number().integer().min(1).required(),
  start_date: Joi.string().pattern(DS).required(),
  end_date: Joi.string().pattern(DS).required(),
  base_amt: money, cgst: money, sgst: money, igst: money, paid_amt: money,
  pay_mode: Joi.string().valid('C', 'U').default('C'),
  user_id_in: Joi.number().integer().required(),
  created_at: Joi.string().pattern(DTS).required(),
}).unknown(true);

const recordSchema = Joi.object({
  kind: Joi.string().valid('SUB', 'IN', 'OUT').required(),
  key: Joi.alternatives(Joi.number().integer().positive(), Joi.string().max(36)).required(),
  local_version: Joi.number().integer().default(1),
  row: Joi.object().required(),
  in: Joi.object(),
}).unknown(true);

function validate(schema, value, what) {
  const { error, value: v } = schema.validate(value, { abortEarly: false, convert: true });
  if (error) throw new SyncException('INVALID_PAYLOAD', `${what}: ${error.details.map((d) => d.message).join('; ')}`);
  return v;
}

// ---------------------------------------------------------------- push: shared checks
async function userOfCustomer(conn, user_id, customer_id) {
  const u = await one(conn, `SELECT id, customer_id FROM md_user WHERE id=?`, [user_id]);
  if (!u) throw new SyncException('INVALID_REFERENCE', `user ${user_id} not found`);
  if (u.customer_id !== customer_id) throw new SyncException('CUSTOMER_MISMATCH', `user ${user_id} belongs to another location`);
}

async function vehicleOfCustomer(conn, vehicle_id, customer_id) {
  const v = await one(conn, `SELECT vehicle_id FROM md_vehicle WHERE vehicle_id=? AND customer_id=?`, [vehicle_id, customer_id]);
  if (!v) throw new SyncException('INVALID_REFERENCE', `vehicle ${vehicle_id} is not a vehicle of this location`);
}

async function settingOf(conn, customer_id, app_id) {
  return one(conn, `SELECT * FROM md_setting WHERE customer_id=? AND app_id=? LIMIT 1`, [customer_id, app_id]);
}

// The device that made an IN: given, or from the receipt number (setting_id prefix)
async function inDevice(conn, receipt_no, customer_id, given) {
  if (given) return given;
  const setting_id = Math.floor(Number(receipt_no) / RECEIPT_BASE);
  const s = await one(conn, `SELECT app_id, customer_id FROM md_setting WHERE setting_id=?`, [setting_id]);
  if (!s) throw new SyncException('INVALID_REFERENCE', `unknown device for receipt ${receipt_no}`);
  if (s.customer_id !== customer_id) throw new SyncException('CUSTOMER_MISMATCH', `receipt ${receipt_no} belongs to another location`);
  return s.app_id;
}

// ---------------------------------------------------------------- push: IN upsert (used by IN and OUT step 1)
const IN_COLS = ['user_id_in', 'vehicle_id', 'device_id', 'vehicle_no', 'date_time_in', 'oprn_mode', 'receipt_type', 'serial_no', 'intype', 'monthly_bill_no'];

async function upsertIn(conn, receipt_no, r, ctx) {
  const notes = []; // exceptions that do NOT block saving: { code, message, extra }
  await userOfCustomer(conn, r.user_id_in, r.customer_id);
  await vehicleOfCustomer(conn, r.vehicle_id, r.customer_id);

  const existing = await one(conn,
    `SELECT vehicle_in_id, user_id_in, vehicle_id, customer_id, device_id, vehicle_no, ${DT('date_time_in')}, oprn_mode, receipt_type,
            serial_no, intype, monthly_bill_no, car_out_flag
       FROM td_vehicle_in WHERE receipt_no=? FOR UPDATE`, [receipt_no]);

  let status;
  if (existing) {
    if (existing.customer_id !== r.customer_id) throw new SyncException('CUSTOMER_MISMATCH', `receipt ${receipt_no} belongs to another location`);
    // fill only empty IN fields; never touch car_out_flag or the out columns
    const sets = [], vals = [], conflicts = {};
    for (const c of IN_COLS) {
      const incoming = r[c];
      if (incoming === undefined || incoming === null || incoming === '') continue;
      const cur = existing[c];
      const empty = cur === null || cur === '' || (c === 'serial_no' && Number(cur) === 0);
      if (empty) { sets.push(`${c}=?`); vals.push(incoming); }
      else if (String(cur).trim().toUpperCase() !== String(incoming).trim().toUpperCase()) conflicts[c] = { server: cur, device: incoming };
    }
    if (sets.length) await q(conn, `UPDATE td_vehicle_in SET ${sets.join(', ')} WHERE receipt_no=?`, [...vals, receipt_no]);
    if (Object.keys(conflicts).length) notes.push({ code: 'DATA_CONFLICT', message: `IN differs from the server copy: ${Object.keys(conflicts).join(', ')}`, extra: { conflicts } });
    status = sets.length ? 'OK' : 'ALREADY_SYNCED';
  } else {
    const device_id = await inDevice(conn, receipt_no, r.customer_id, r.device_id);
    const s = await settingOf(conn, r.customer_id, device_id);
    const row = {
      user_id_in: r.user_id_in, vehicle_id: r.vehicle_id, customer_id: r.customer_id, device_id,
      vehicle_no: r.vehicle_no, date_time_in: r.date_time_in,
      oprn_mode: r.oprn_mode || (s && s.dev_mod) || null,
      receipt_type: r.receipt_type || (s && s.parking_entry_type) || 'S',
      receipt_no, serial_no: r.serial_no || 0, intype: r.intype || 'R', monthly_bill_no: r.monthly_bill_no || null,
      car_out_flag: 'N', created_at: r.date_time_in,
    };
    const cols = Object.keys(row);
    try {
      await q(conn, `INSERT INTO td_vehicle_in (${cols.join(',')}, synced_at) VALUES (${cols.map(() => '?').join(',')}, NOW())`, cols.map((c) => row[c]));
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw new SyncException('DUPLICATE_IN', `same vehicle, device and IN time already saved with another receipt`);
      throw e;
    }
    status = 'OK';
  }

  // advance taken at IN -> one td_receipt A-row (exactly like v9 car_in)
  if (r.advance && Number(r.advance.advance_amt) > 0) {
    const rc = await one(conn, `SELECT sl_no FROM td_receipt WHERE receipt_no=?`, [receipt_no]);
    if (!rc) {
      const a = r.advance;
      await q(conn,
        `INSERT INTO td_receipt (receipt_no, user_id, base_amt, advance_amt, cgst, sgst, igst, paid_amt, gst_flag, trans_flag, created_at)
         VALUES (?,?,0,?,?,?,?,0,?,'A',?)`,
        [receipt_no, r.user_id_in, a.advance_amt, a.cgst || 0, a.sgst || 0, a.igst || 0, a.gst_flag || 'N', a.created_at || r.date_time_in]);
      status = 'OK';
    }
  }

  // monthly IN: the car really was there, so save it; flag a bad subscription for the admin
  if (r.intype === 'M') {
    const sub = r.monthly_bill_no
      ? await one(conn, `SELECT vehicle_no, customer_id, ${D('start_date')}, ${D('end_date')}, status FROM td_vehicle_subscription WHERE receipt_no=?`, [r.monthly_bill_no])
      : null;
    const day = r.date_time_in.slice(0, 10);
    let why = null;
    if (!sub) why = `subscription ${r.monthly_bill_no || '(none)'} not found`;
    else if (sub.customer_id !== r.customer_id) why = 'subscription of another location';
    else if (sub.vehicle_no.trim().toUpperCase() !== r.vehicle_no.trim().toUpperCase()) why = `subscription is for ${sub.vehicle_no}`;
    else if (sub.status !== 'A' || day < sub.start_date || day > sub.end_date) why = `subscription not active on ${day} (${sub.start_date}..${sub.end_date})`;
    if (why) notes.push({ code: 'INVALID_SUBSCRIPTION', message: why, extra: { subscription: sub } });
  }
  return { status, notes };
}

// ---------------------------------------------------------------- push: record handlers
async function handleIn(conn, rec, ctx) {
  const r = validate(inRowSchema, rec.row, 'IN');
  if (r.device_id && r.device_id !== ctx.device_id) throw new SyncException('INVALID_REFERENCE', 'IN was not made on this device');
  r.device_id = ctx.device_id;
  if (!(await settingOf(conn, r.customer_id, ctx.device_id))) throw new SyncException('CUSTOMER_MISMATCH', 'this device has no setting for that location');
  const { status, notes } = await upsertIn(conn, rec.key, r, ctx);
  return { status, notes, customer_id: r.customer_id, table: 'td_vehicle_in', user_id: r.user_id_in };
}

async function handleOut(conn, rec, ctx) {
  const o = validate(outRowSchema, rec.row, 'OUT');
  const inRow = validate(inRowSchema, rec.in || {}, 'OUT.in');
  if (o.device_id_out !== ctx.device_id) throw new SyncException('INVALID_REFERENCE', 'OUT was not made on this device');
  // location rule: the OUT user, this device and the ticket must be the same location
  const outUser = await one(conn, `SELECT customer_id FROM md_user WHERE id=?`, [o.user_id_out]);
  if (!outUser) throw new SyncException('INVALID_REFERENCE', `user ${o.user_id_out} not found`);
  if (outUser.customer_id !== inRow.customer_id) throw new SyncException('CUSTOMER_MISMATCH', 'ticket belongs to another location');
  const outSetting = await settingOf(conn, inRow.customer_id, ctx.device_id);
  if (!outSetting) throw new SyncException('CUSTOMER_MISMATCH', 'this device has no setting for that location');

  // step 1: make sure the IN exists (fixes "device 2 syncs before device 1")
  const step1 = await upsertIn(conn, rec.key, inRow, ctx);
  const notes = [...step1.notes];

  // step 2: already out?
  const prev = await one(conn,
    `SELECT user_id, device_id, ${DT('date_time_out')}, ABS(TIMESTAMPDIFF(SECOND, date_time_out, ?)) AS diff_s
       FROM td_vehicle_out WHERE receipt_no=? FOR UPDATE`, [o.date_time_out, rec.key]);
  if (prev) {
    if (prev.device_id === o.device_id_out && prev.user_id === o.user_id_out && prev.diff_s <= OUT_TIME_TOLERANCE_S) {
      return { status: 'ALREADY_SYNCED', notes, customer_id: inRow.customer_id, table: 'td_vehicle_out', user_id: o.user_id_out };
    }
    throw new SyncException('DUPLICATE_CHECKOUT', `already checked out at ${prev.date_time_out} by user ${prev.user_id} on ${prev.device_id}`, { existing: prev });
  }

  // step 3: write the checkout exactly like v9 out_pass
  await q(conn, `INSERT INTO td_vehicle_out (user_id, device_id, date_time_out, receipt_no, created_at, updated_at) VALUES (?,?,?,?,?,?)`,
    [o.user_id_out, o.device_id_out, o.date_time_out, rec.key, o.date_time_out, o.date_time_out]);

  const rc = await one(conn, `SELECT sl_no, trans_flag, advance_amt FROM td_receipt WHERE receipt_no=? FOR UPDATE`, [rec.key]);
  // an existing receipt row can only be the advance A-row from IN (td_vehicle_out did not exist): update it like v9
  if (o.trans_flag === 'A' || rc) {
    if (rc) {
      await q(conn,
        `UPDATE td_receipt SET user_id=?, base_amt=?, cgst=?, sgst=?, igst=?, paid_amt=?, gst_flag=?, trans_flag='A', pay_mode=?, updated_at=? WHERE receipt_no=?`,
        [o.user_id_out, o.base_amt, o.cgst, o.sgst, o.igst, o.paid_amt, o.gst_flag, o.pay_mode, o.date_time_out, rec.key]);
    } else {
      await q(conn,
        `INSERT INTO td_receipt (receipt_no, user_id, base_amt, advance_amt, cgst, sgst, igst, paid_amt, gst_flag, trans_flag, pay_mode, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,'A',?,?,?)`,
        [rec.key, o.user_id_out, o.base_amt, o.advance_amt || 0, o.cgst, o.sgst, o.igst, o.paid_amt, o.gst_flag, o.pay_mode, inRow.date_time_in, o.date_time_out]);
    }
  } else {
    await q(conn,
      `INSERT INTO td_receipt (receipt_no, user_id, base_amt, cgst, sgst, igst, paid_amt, gst_flag, trans_flag, pay_mode, created_at)
       VALUES (?,?,?,?,?,?,?,?,'P',?,?)`,
      [rec.key, o.user_id_out, o.base_amt, o.cgst, o.sgst, o.igst, o.paid_amt, o.gst_flag, o.pay_mode, o.date_time_out]);
  }

  await q(conn,
    `UPDATE td_vehicle_in SET car_out_flag='Y', date_time_out=?, user_id_out=?, device_id_out=?, synced_at=NOW() WHERE receipt_no=?`,
    [o.date_time_out, o.user_id_out, o.device_id_out, rec.key]);

  // step 4: recheck the money with the shared fare module (accepted either way)
  const expected = await expectedOut(conn, rec.key, inRow, o, outSetting);
  if (expected && !fare.sameMoney(o, expected.receipt)) {
    notes.push({ code: 'AMOUNT_MISMATCH', message: `device paid_amt ${o.paid_amt}, expected ${expected.receipt.paid_amt}`, extra: { expected: expected.receipt } });
  }
  return { status: 'OK', notes, customer_id: inRow.customer_id, table: 'td_vehicle_out', user_id: o.user_id_out };
}

async function expectedOut(conn, receipt_no, inRow, o, setting) {
  if (inRow.intype === 'M') return fare.monthlyOutBill(setting);
  const allRates = await q(conn,
    `SELECT sl_no, rate_type, from_hour, to_hour, vehicle_rate, rate_flag, night_day_flag FROM md_rate_dtls
      WHERE customer_id=? AND vehicle_id=? ORDER BY from_hour`, [inRow.customer_id, inRow.vehicle_id]);
  const gst = await one(conn, `SELECT gst_mode, cgst, sgst, igst FROM md_gst WHERE customer_id=? AND gst_flag='Y' LIMIT 1`, [inRow.customer_id]);
  const rc = await one(conn, `SELECT advance_amt FROM td_receipt WHERE receipt_no=?`, [receipt_no]);
  const advanceAmt = setting.adv_pay === 'Y' ? Number((rc && rc.advance_amt) || o.advance_amt || 0) : 0;
  return fare.outBill({ allRates, setting, gst, advanceAmt, inTime: inRow.date_time_in, outTime: o.date_time_out });
}

async function handleSub(conn, rec, ctx) {
  const s = validate(subRowSchema, rec.row, 'SUB');
  const receipt_no = String(rec.key);
  if (!/^M\d+$/.test(receipt_no)) throw new SyncException('INVALID_PAYLOAD', 'subscription receipt must be M + digits');
  await userOfCustomer(conn, s.user_id_in, s.customer_id);
  await vehicleOfCustomer(conn, s.vehicle_id, s.customer_id);
  const setting = await settingOf(conn, s.customer_id, ctx.device_id);
  if (!setting) throw new SyncException('CUSTOMER_MISMATCH', 'this device has no setting for that location');

  const existing = await one(conn, `SELECT customer_id, vehicle_no, paid_amt, ${D('start_date')}, ${D('end_date')} FROM td_vehicle_subscription WHERE receipt_no=?`, [receipt_no]);
  const notes = [];
  if (existing) {
    if (existing.customer_id !== s.customer_id) throw new SyncException('CUSTOMER_MISMATCH', `subscription ${receipt_no} belongs to another location`);
    const same = existing.vehicle_no.toUpperCase() === s.vehicle_no.toUpperCase() && existing.start_date === s.start_date &&
      existing.end_date === s.end_date && Math.round(existing.paid_amt * 100) === Math.round(s.paid_amt * 100);
    if (!same) notes.push({ code: 'DATA_CONFLICT', message: 'subscription differs from the server copy', extra: { existing } });
    return { status: 'ALREADY_SYNCED', notes, customer_id: s.customer_id, table: 'td_vehicle_subscription', user_id: s.user_id_in };
  }

  // money really changed hands, so save it; flag overlaps and wrong amounts for the admin
  const overlap = await one(conn,
    `SELECT receipt_no, ${D('end_date')} FROM td_vehicle_subscription
      WHERE customer_id=? AND vehicle_no=? AND status='A' AND end_date >= ? ORDER BY end_date DESC LIMIT 1`,
    [s.customer_id, s.vehicle_no, s.start_date]);
  if (overlap) notes.push({ code: 'DUPLICATE_SUBSCRIPTION', message: `vehicle already subscribed until ${overlap.end_date} (${overlap.receipt_no})`, extra: { existing: overlap } });

  const slab = await one(conn, `SELECT vehicle_rate, no_of_days FROM md_rate_dtls_monthly WHERE sl_no=? AND customer_id=?`, [s.mst_id, s.customer_id]);
  if (!slab) notes.push({ code: 'INVALID_REFERENCE', message: `monthly slab ${s.mst_id} not found` });
  else {
    const gst = setting.gst_flag === 'Y' ? await one(conn, `SELECT gst_mode, cgst, sgst, igst FROM md_gst WHERE customer_id=? AND gst_flag='Y' LIMIT 1`, [s.customer_id]) : null;
    const paid = Number(slab.vehicle_rate);
    const split = fare.receiptSplit(paid, gst && gst.gst_mode === 'CS' ? gst.cgst : 0, gst && gst.gst_mode === 'CS' ? gst.sgst : 0, gst && gst.gst_mode === 'I' ? gst.igst : 0);
    const exp = { ...split, paid_amt: paid };
    if (!fare.sameMoney(s, exp)) {
      const split = (m) => `${m.paid_amt} (base ${m.base_amt}, cgst ${m.cgst}, sgst ${m.sgst}, igst ${m.igst})`;
      notes.push({ code: 'AMOUNT_MISMATCH', message: `device ${split(s)}, expected ${split(exp)}`.slice(0, 230), extra: { expected: exp } });
    }
  }

  await q(conn,
    `INSERT INTO td_vehicle_subscription (user_id_in, vehicle_id, customer_id, device_id, vehicle_no, subscription_type, start_date, end_date,
       no_of_days, base_amt, cgst, sgst, igst, paid_amt, pay_mode, receipt_no, status, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'A',?,?)`,
    [s.user_id_in, s.vehicle_id, s.customer_id, ctx.device_id, s.vehicle_no, s.mst_id, s.start_date, s.end_date,
      s.no_of_days, s.base_amt, s.cgst, s.sgst, s.igst, s.paid_amt, s.pay_mode, receipt_no, s.user_id_in, s.created_at]);
  await resolveLateSubscription(conn, receipt_no, s);
  return { status: 'OK', notes, customer_id: s.customer_id, table: 'td_vehicle_subscription', user_id: s.user_id_in };
}

// Spec scenario 7: a monthly IN made on phone 2 by QR can reach the server before phone 1 sends the
// subscription. That IN got "INVALID_SUBSCRIPTION: subscription M... not found". When the subscription
// arrives and really covers that IN (same location, vehicle, date in range), close the exception.
async function resolveLateSubscription(conn, receipt_no, s) {
  const open = await q(conn,
    `SELECT id, payload FROM td_sync_exception
      WHERE customer_id=? AND table_name IN ('td_vehicle_in','td_vehicle_out') AND resolved_flag='N'
        AND reason LIKE 'INVALID_SUBSCRIPTION:%' AND payload LIKE ?`,
    [s.customer_id, `%${receipt_no}%`]);
  for (const e of open) {
    let p = e.payload;
    if (typeof p === 'string' || Buffer.isBuffer(p)) {
      try { p = JSON.parse(String(p)); } catch (_) { p = null; }
    }
    // the IN data: the row of an IN record, or the "in" part (from the QR) of an OUT record
    const row = p && (p.kind === 'OUT' ? p.in : p.row);
    if (!row || row.monthly_bill_no !== receipt_no) continue;
    const day = String(row.date_time_in || '').slice(0, 10);
    const covers = row.customer_id === s.customer_id && String(row.vehicle_no).trim().toUpperCase() === s.vehicle_no.trim().toUpperCase() &&
      day >= s.start_date && day <= s.end_date;
    if (covers) {
      await q(conn, `UPDATE td_sync_exception SET resolved_flag='Y', resolved_by='SYSTEM: subscription synced later', resolved_at=NOW() WHERE id=?`, [e.id]);
    }
  }
}

const HANDLERS = { IN: handleIn, OUT: handleOut, SUB: handleSub };
const TABLE_OF = { IN: 'td_vehicle_in', OUT: 'td_vehicle_out', SUB: 'td_vehicle_subscription' };

// One record = one DB transaction. Never throws.
async function processRecord(rec, ctx) {
  const base = { kind: rec && rec.kind, key: rec && rec.key };
  let v = rec || {};
  try {
    v = validate(recordSchema, rec, 'record');
    const out = await withTransaction(async (conn) => {
      const r = await HANDLERS[v.kind](conn, v, ctx);
      for (const n of r.notes) {
        await addException(conn, {
          customer_id: r.customer_id, trans_id: v.key, table_name: r.table, code: n.code, message: n.message,
          payload: { kind: v.kind, row: v.row, in: v.in, ...n.extra }, user_id: r.user_id, device_id: ctx.device_id,
        });
      }
      return r;
    });
    const first = out.notes[0];
    if (first) return { ...base, result: 'EXCEPTION', code: first.code, message: first.message, saved: true };
    return { ...base, result: out.status };
  } catch (e) {
    if (!(e instanceof SyncException)) {
      console.log('sync/push record', base, e);
      return { ...base, result: 'RETRY', message: e.code || e.message };
    }
    // rejected: main tables unchanged; keep the payload for the admin (own small transaction)
    try {
      const customer_id = (v.row && v.row.customer_id) || (v.in && v.in.customer_id) || ctx.customer_id;
      const isNew = await withTransaction((conn) => addException(conn, {
        customer_id, trans_id: v.key == null ? '?' : v.key, table_name: TABLE_OF[v.kind] || 'unknown', code: e.code, message: e.message,
        payload: { kind: v.kind, row: v.row, in: v.in, ...e.extra }, user_id: ctx.user_id, device_id: ctx.device_id,
      }));
      return { ...base, result: isNew ? 'EXCEPTION' : 'ALREADY_SYNCED', code: e.code, message: e.message, saved: false };
    } catch (e2) {
      console.log('sync/push exception log', e2);
      return { ...base, result: 'RETRY', message: e2.code || e2.message };
    }
  }
}

const ORDER = { SUB: 0, IN: 1, OUT: 2 };

const push = async (req, res) => {
  try {
    const t = req.user;
    const body = req.body || {};
    if (!body.device_id || body.device_id !== t.device_id) return res.json(fail('DEVICE_MISMATCH', 'device_id does not match the login'));
    if (!Array.isArray(body.records)) return res.json(fail('INVALID_PAYLOAD', 'records must be an array'));
    if (body.records.length > MAX_RECORDS) return res.json(fail('TOO_MANY', `send at most ${MAX_RECORDS} records`));

    const ctx = { device_id: t.device_id, user_id: t.id, customer_id: t.customer_id };
    // dependency order SUB -> IN -> OUT, stable inside a kind
    const records = body.records.map((r, i) => ({ r, i })).sort((a, b) =>
      ((ORDER[a.r && a.r.kind] ?? 9) - (ORDER[b.r && b.r.kind] ?? 9)) || a.i - b.i).map((x) => x.r);
    const results = [];
    for (const rec of records) {
      results.push(await processRecord(rec, ctx));
    }
    const now = await one(null, `SELECT ${DT('NOW()', 'server_time')}`);
    res.json({ status: true, message: 'Success', server_time: now.server_time, results });
  } catch (e) {
    console.log('sync/push', e);
    res.json(fail('SERVER_ERROR', e.message));
  }
};

module.exports = { pull, push, _test: { serialPrefix, processRecord } };
