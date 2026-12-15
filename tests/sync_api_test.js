// Phase 1 API test for /v10/api/sync (local DB only). Test vehicles start with ZZT.
// Usage (from Backend): node tests/sync_api_test.js .   -- LOCAL DB ONLY, writes ZZT test rows
const path = require('path');
const B = process.argv[2];
const { createToken } = require(path.join(B, 'utils/jwt.util'));
const db = require(path.join(B, 'config/Db.config'));
const fare = require(path.join(B, 'utils/fare'));
const URL = 'http://localhost:3004/v10/api';
// a fresh set of vehicle numbers per run, so the duplicate checks do not see the previous run
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const V = (n) => `ZZT${RUN}${n}`;

const sel = `a.user_type, a.id, a.device_id, a.user_id,b.no_device,c.*,b.customer_id,b.seller_id, b.customer_name,b.location_id,b.mobile_no,b.email,b.cust_addr,b.dev_mod,b.no_device,b.device_type,d.*,e.*`;
async function token(userId, deviceId) {
  const [rows] = await db.promise().query(
    `SELECT ${sel} FROM md_user a,md_customer b,md_seller c,md_operator d,md_setting e
      WHERE a.customer_id=b.customer_id AND a.seller_id=c.seller_id AND a.user_id=d.user_id AND e.customer_id=a.customer_id
        AND e.app_id=? AND a.id=?`, [deviceId, userId]);
  if (rows.length !== 1) throw new Error(`token rows ${rows.length} for ${userId}/${deviceId}`);
  delete rows[0].password;
  // device_id in the token = the phone (as after a real login on that phone)
  rows[0].device_id = deviceId;
  return createToken({ time: Date(), userdata: { msg: rows } });
}
async function call(tok, route, body) {
  const r = await fetch(URL + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tok }, body: JSON.stringify(body) });
  return r.json();
}
const EPOCH = Date.UTC(2026, 0, 1) - 330 * 60000;
let lastMs = 0;
const receipt = (setting) => { let ms = Date.now() - EPOCH; if (ms <= lastMs) ms = lastMs + 1; lastMs = ms; return setting * 1e12 + ms; };
const nowIst = (minOffset = 0) => fare.formatIst(Date.now() + minOffset * 60000);

let pass = 0, failN = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  PASS', name); } else { failN++; console.log('  FAIL', name, JSON.stringify(info)); }
}
const res1 = (r) => r && r.results && r.results[0];

(async () => {
  const DEV_A = 'bb85df4bc18b23e1', DEV_B = 'fc2a3888a4dcd8ca';
  const tA = await token(318, DEV_A);         // Khurda, setting 271 (adv N, gst Y)
  const tB = await token(5, DEV_B);           // Khurda, setting 5 (adv Y, day-wise Y)
  const tA2 = await token(313, DEV_A);        // Berahampur user on the same phone (setting 265)

  console.log('1. pull');
  const p = await call(tA, '/sync/pull', {});
  check('pull ok', p.status === true && p.data.device.setting_id === 271, p);
  check('masters present', p.data && p.data.changed === true && Array.isArray(p.data.vehicles) && p.data.vehicles.length > 0, p.data && Object.keys(p.data));
  check('counters', p.data && p.data.counters.serial_prefix === '10271' + nowIst().slice(2, 4) + nowIst().slice(5, 7), p.data && p.data.counters);
  const p2 = await call(tA, '/sync/pull', { master_version: p.data.master_version });
  check('pull unchanged -> no masters', p2.data.changed === false && !p2.data.vehicles, Object.keys(p2.data));
  const pB = await call(await token(320, DEV_B), '/sync/pull', {});
  check('pull refused when user moved to another phone', pB.status === false && pB.code === 'DEVICE_CHANGED', pB);

  const setA = p.data.setting;
  const ratesFor = (vid) => p.data.rates.filter((r) => r.vehicle_id === vid);
  const veh = p.data.vehicles.find((v) => v.vehicle_id === 10) || p.data.vehicles[0];

  console.log('2. IN on device A, resend');
  const r1 = receipt(271);
  const in1 = { customer_id: 3, serial_no: Number(p.data.counters.serial_prefix + '00001'), vehicle_id: veh.vehicle_id, vehicle_no: V('001'),
    date_time_in: nowIst(-125), user_id_in: 318, intype: 'R', receipt_type: 'S', oprn_mode: 'D' };
  let r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: r1, row: in1 }] });
  check('IN ok', res1(r).result === 'OK', r);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: r1, row: in1 }] });
  check('IN resend -> ALREADY_SYNCED', res1(r).result === 'ALREADY_SYNCED', r);

  console.log('3. OUT on device A with the correct bill, resend');
  const outTime = nowIst();
  const bill = fare.outBill({ allRates: ratesFor(in1.vehicle_id), setting: setA, gst: p.data.gst, inTime: in1.date_time_in, outTime });
  const out1 = { date_time_out: outTime, user_id_out: 318, device_id_out: DEV_A, ...bill.receipt, pay_mode: 'C' };
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r1, in: in1, row: out1 }] });
  check('OUT ok', res1(r).result === 'OK', r);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r1, in: in1, row: out1 }] });
  check('OUT resend -> ALREADY_SYNCED', res1(r).result === 'ALREADY_SYNCED', r);
  const [[row1]] = await db.promise().query(
    `SELECT a.car_out_flag, DATE_FORMAT(a.date_time_out,'%Y-%m-%d %H:%i:%s') o, a.user_id_out, a.device_id_out, a.synced_at IS NOT NULL s,
            DATE_FORMAT(b.date_time_out,'%Y-%m-%d %H:%i:%s') bo, c.paid_amt, c.trans_flag, DATE_FORMAT(a.date_time_in,'%Y-%m-%d %H:%i:%s') i
       FROM td_vehicle_in a JOIN td_vehicle_out b ON b.receipt_no=a.receipt_no JOIN td_receipt c ON c.receipt_no=a.receipt_no WHERE a.receipt_no=?`, [r1]);
  check('stored: out columns, times exactly as sent (IST)', row1 && row1.car_out_flag === 'Y' && row1.o === outTime && row1.bo === outTime && row1.i === in1.date_time_in && row1.user_id_out === 318 && row1.s == 1, row1);
  check('stored: receipt P with paid_amt', row1 && row1.trans_flag === 'P' && Number(row1.paid_amt) === bill.receipt.paid_amt, row1);

  console.log('4. duplicate checkout from device B');
  const out1b = { ...out1, user_id_out: 5, device_id_out: DEV_B, date_time_out: nowIst(1) };
  r = await call(tB, '/sync/push', { device_id: DEV_B, records: [{ kind: 'OUT', key: r1, in: in1, row: out1b }] });
  check('DUPLICATE_CHECKOUT exception, not saved', res1(r).result === 'EXCEPTION' && res1(r).code === 'DUPLICATE_CHECKOUT' && res1(r).saved === false, r);
  r = await call(tB, '/sync/push', { device_id: DEV_B, records: [{ kind: 'OUT', key: r1, in: in1, row: out1b }] });
  check('same exception not written twice', res1(r).result === 'ALREADY_SYNCED', r);

  console.log('5. cross-phone: IN on device B (advance), OUT on device A from QR before B syncs');
  const r2 = receipt(5);
  const in2 = { customer_id: 3, vehicle_id: veh.vehicle_id, vehicle_no: V('002'), date_time_in: nowIst(-30), user_id_in: 5, intype: 'R',
    advance: { advance_amt: 20, gst_flag: 'N', created_at: nowIst(-30) } };
  const qrIn = { ...in2 }; // what the QR carries (no serial / device)
  const outT2 = nowIst();
  const bill2 = fare.outBill({ allRates: ratesFor(in2.vehicle_id), setting: setA, gst: p.data.gst, inTime: in2.date_time_in, outTime: outT2 });
  const out2 = { date_time_out: outT2, user_id_out: 318, device_id_out: DEV_A, ...bill2.receipt, pay_mode: 'C' };
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r2, in: qrIn, row: out2 }] });
  check('OUT first (device 2 syncs before device 1) ok', ['OK', 'EXCEPTION'].includes(res1(r).result) && res1(r).code !== 'DUPLICATE_CHECKOUT', r);
  r = await call(tB, '/sync/push', { device_id: DEV_B, records: [{ kind: 'IN', key: r2, row: { ...in2, serial_no: 10005261200001 } }] });
  check('device 1 IN later -> OK (fills serial), car stays out', res1(r).result === 'OK', r);
  const [[row2]] = await db.promise().query(`SELECT car_out_flag, device_id, serial_no FROM td_vehicle_in WHERE receipt_no=?`, [r2]);
  check('IN device from receipt prefix, still out', row2.car_out_flag === 'Y' && row2.device_id === DEV_B && String(row2.serial_no) === '10005261200001', row2);

  console.log('6. amount mismatch is accepted + exception');
  const r3 = receipt(271);
  const in3 = { ...in1, vehicle_no: V('003'), date_time_in: nowIst(-60) };
  const out3 = { ...out1, date_time_out: nowIst(), paid_amt: 999, base_amt: 999, cgst: 0, sgst: 0, igst: 0 };
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r3, in: in3, row: out3 }, { kind: 'IN', key: r3, row: in3 }] });
  const rr = r.results;
  check('IN sorted before OUT', rr[0].kind === 'IN' && rr[1].kind === 'OUT', rr);
  check('AMOUNT_MISMATCH saved', rr[1].result === 'EXCEPTION' && rr[1].code === 'AMOUNT_MISMATCH' && rr[1].saved === true, rr);

  console.log('7. location rule');
  const r4 = receipt(265);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r4,
    in: { customer_id: 2, vehicle_id: 8, vehicle_no: V('004'), date_time_in: nowIst(-20), user_id_in: 313 }, row: { ...out1, date_time_out: nowIst() } }] });
  check('Khurda user cannot check out a Berahampur ticket', res1(r).code === 'CUSTOMER_MISMATCH' && res1(r).saved === false, r);
  const r5 = receipt(271);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: r5, row: { ...in1, vehicle_no: V('005'), user_id_in: 313 } }] });
  check('Berahampur user cannot write a Khurda IN', res1(r).code === 'CUSTOMER_MISMATCH', r);
  r = await call(tA2, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: receipt(265), row: { customer_id: 2, vehicle_id: 8, vehicle_no: V('006'), date_time_in: nowIst(), user_id_in: 313 } }] });
  check('unsent row of the other location on the same phone is accepted', res1(r).result === 'OK', r);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: receipt(271), row: { ...in1, vehicle_id: 8, vehicle_no: V('007') } }] });
  check('vehicle of another location -> INVALID_REFERENCE', res1(r).code === 'INVALID_REFERENCE', r);
  r = await call(tA, '/sync/push', { device_id: DEV_B, records: [] });
  check('body device must match token', r.status === false && r.code === 'DEVICE_MISMATCH', r);

  console.log('8. subscription + monthly IN/OUT');
  const slab = p.data.rates_monthly[0];
  const subKey = 'M' + receipt(271);
  const paid = Number(slab.vehicle_rate);
  const g = p.data.gst; // Khurda GST is on now (CS 2.5 + 2.5)
  const split = fare.receiptSplit(paid, g && g.gst_mode === 'CS' ? g.cgst : 0, g && g.gst_mode === 'CS' ? g.sgst : 0, g && g.gst_mode === 'I' ? g.igst : 0);
  const today = nowIst().slice(0, 10);
  const end = fare.formatIst(Date.now() + slab.no_of_days * 86400000).slice(0, 10);
  const sub = { customer_id: 3, vehicle_id: slab.vehicle_id, vehicle_no: V('008'), mst_id: slab.sl_no, no_of_days: slab.no_of_days,
    start_date: today, end_date: end, ...split, paid_amt: paid, pay_mode: 'C', user_id_in: 318, created_at: nowIst() };
  const r8 = receipt(271);
  const in8 = { customer_id: 3, vehicle_id: slab.vehicle_id, vehicle_no: V('008'), date_time_in: nowIst(), user_id_in: 318, intype: 'M', monthly_bill_no: subKey };
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: r8, row: in8 }, { kind: 'SUB', key: subKey, row: sub }] });
  check('SUB then monthly IN ok', r.results[0].kind === 'SUB' && r.results[0].result === 'OK' && r.results[1].result === 'OK', r.results);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'SUB', key: subKey, row: sub }] });
  check('SUB resend -> ALREADY_SYNCED', res1(r).result === 'ALREADY_SYNCED', r);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'SUB', key: 'M' + receipt(271), row: sub }] });
  check('second active subscription saved + DUPLICATE_SUBSCRIPTION', res1(r).code === 'DUPLICATE_SUBSCRIPTION' && res1(r).saved === true, r);
  const mout = { date_time_out: nowIst(1), user_id_out: 318, device_id_out: DEV_A, ...fare.monthlyOutBill(setA).receipt, pay_mode: 'C' };
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'OUT', key: r8, in: in8, row: mout }] });
  check('monthly OUT with zeros ok', res1(r).result === 'OK', r);
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: receipt(271), row: { ...in8, vehicle_no: V('009'), monthly_bill_no: 'M123' } }] });
  check('monthly IN with unknown subscription saved + INVALID_SUBSCRIPTION', res1(r).code === 'INVALID_SUBSCRIPTION' && res1(r).saved === true, r);

  console.log('9. bad payload');
  r = await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: receipt(271), row: { ...in1, vehicle_no: V('010'), date_time_in: '2026-12-12T10:00:00Z' } }] });
  check('UTC/ISO time rejected as INVALID_PAYLOAD', res1(r).code === 'INVALID_PAYLOAD', r);

  console.log('10. v9 checkout still fills the new columns (trigger)');
  const r11 = receipt(271);
  await call(tA, '/sync/push', { device_id: DEV_A, records: [{ kind: 'IN', key: r11, row: { ...in1, vehicle_no: V('011'), date_time_in: nowIst(-10) } }] });
  const v9 = await fetch('http://localhost:3004/v9/api/car/out_pass', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tA },
    body: JSON.stringify({ device_id: DEV_A, date_time_out: new Date().toISOString(), receipt_no: r11, base_amt: 6, cgst: 0, sgst: 0, igst: 0, paid_amt: 6,
      gst_flag: 'N', vehicle_id: in1.vehicle_id, vehicle_no: V('011'), date_time_in: in1.date_time_in, paymode: 'C' }) }).then((x) => x.json());
  const [[row11]] = await db.promise().query(`SELECT car_out_flag, date_time_out IS NOT NULL o, user_id_out FROM td_vehicle_in WHERE receipt_no=?`, [r11]);
  check('v9 out_pass ok and trigger filled out columns', v9.status === true && row11.car_out_flag === 'Y' && row11.o == 1 && row11.user_id_out === 318, { v9, row11 });

  console.log(`\nRESULT: ${pass} passed, ${failN} failed`);
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
