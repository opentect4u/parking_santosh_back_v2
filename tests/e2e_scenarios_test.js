// K6: end-to-end scenarios of the offline spec (section 10), server side, plus the admin Sync Exceptions page.
// The phones are simulated with their real tokens and the /v10/api/sync/push records the Kotlin app sends
// (same shapes as SyncRepository.kt). LOCAL DB ONLY: writes ZZE test rows (vehicle numbers start with ZZE).
// Usage (from Backend, server running on :3004): node tests/e2e_scenarios_test.js .
const path = require('path');
const B = process.argv[2] || '.';
const { createToken } = require(path.join(path.resolve(B), 'utils/jwt.util'));
const db = require(path.join(path.resolve(B), 'config/Db.config'));
const fare = require(path.join(path.resolve(B), 'utils/fare'));
const admin = require(path.join(path.resolve(B), 'controller/superadmin/sync_exception.controller'));
const URL = 'http://localhost:3004/v10/api';
const pool = db.promise();
// a fresh set of vehicle numbers per run, so the duplicate checks do not see the previous run
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const V = (n) => `ZZE${RUN}${n}`;

const sel = `a.user_type, a.id, a.device_id, a.user_id,b.no_device,c.*,b.customer_id,b.seller_id, b.customer_name,b.location_id,b.mobile_no,b.email,b.cust_addr,b.dev_mod,b.no_device,b.device_type,d.*,e.*`;
async function token(userId, deviceId) {
  const [rows] = await pool.query(
    `SELECT ${sel} FROM md_user a,md_customer b,md_seller c,md_operator d,md_setting e
      WHERE a.customer_id=b.customer_id AND a.seller_id=c.seller_id AND a.user_id=d.user_id AND e.customer_id=a.customer_id
        AND e.app_id=? AND a.id=?`, [deviceId, userId]);
  if (rows.length !== 1) throw new Error(`token rows ${rows.length} for ${userId}/${deviceId}`);
  delete rows[0].password;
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
const iso = (ist) => new Date(ist.replace(' ', 'T') + '+05:30').toISOString(); // the app sends report ranges as ISO UTC

let pass = 0, failN = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  PASS', name); } else { failN++; console.log('  FAIL', name, JSON.stringify(info)); }
}
const res1 = (r) => r && r.results && r.results[0];
const exceptionsOf = async (key) => (await pool.query(`SELECT id, reason, resolved_flag, resolved_by FROM td_sync_exception WHERE trans_id=?`, [String(key)]))[0];
async function snapshot(key) {
  const [a] = await pool.query(`SELECT * FROM td_vehicle_in WHERE receipt_no=?`, [key]);
  const [b] = await pool.query(`SELECT * FROM td_vehicle_out WHERE receipt_no=?`, [key]);
  const [c] = await pool.query(`SELECT * FROM td_receipt WHERE receipt_no=?`, [key]);
  return JSON.stringify([a, b, c]);
}
async function detailReport(tok, userId, intype = 'R') {
  const r = await call(tok, '/report/detail_report', { customerUserName: String(userId), from_date: iso(nowIst(-2 * 1440)), to_date: iso(nowIst(60)), intype });
  return (r && r.data && r.data.msg) || [];
}
// fake express req/res for the admin page functions
async function adminCall(fn, user, body) {
  let out;
  await fn({ session: { user: { userData: user } }, body }, { send: (x) => { out = x; }, render: () => {}, redirect: () => {} });
  return out;
}

(async () => {
  // Khurda (customer 3): D1 = phone fc2a.. (user 5), D2 = the test phone bb85.. (user 318), D3 = phone 6a09.. (user 6)
  const D1 = 'fc2a3888a4dcd8ca', D2 = 'bb85df4bc18b23e1', D3 = '6a0901f7ab081ea3';
  const t1 = await token(5, D1), t2 = await token(318, D2), t3 = await token(6, D3);
  // Bhubaneswar (customer 1): advance on, GST off (setting 1)
  const DB1 = '87fcbee697374605';
  const tAdv = await token(1, DB1);

  const pull = await call(t2, '/sync/pull', {});
  const set2 = pull.data.setting, gst3 = pull.data.gst;
  const veh = pull.data.vehicles.find((v) => v.vehicle_id === 10) || pull.data.vehicles[0];
  const ratesOf = (p, vid) => p.data.rates.filter((r) => r.vehicle_id === vid);
  const inRow = (no, user, minAgo, extra = {}) => ({ customer_id: 3, vehicle_id: veh.vehicle_id, vehicle_no: no, date_time_in: nowIst(-minAgo),
    user_id_in: user, intype: 'R', receipt_type: 'S', oprn_mode: 'D', ...extra });
  const outRow = (inR, user, dev, outTime = nowIst()) => ({ date_time_out: outTime, user_id_out: user, device_id_out: dev,
    ...fare.outBill({ allRates: ratesOf(pull, inR.vehicle_id), setting: set2, gst: gst3, inTime: inR.date_time_in, outTime }).receipt, pay_mode: 'C' });

  console.log('1. Online, same device: IN -> OUT, both sync, the report shows it');
  const k1 = receipt(271);
  const in1 = inRow(V('001'), 318, 95, { serial_no: 10271261200901 });
  const out1 = outRow(in1, 318, D2);
  let r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k1, row: in1 }] });
  check('IN OK', res1(r).result === 'OK', r);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'OUT', key: k1, in: in1, row: out1 }] });
  check('OUT OK, no exception', res1(r).result === 'OK' && !res1(r).code, r);
  let rep = (await detailReport(t2, 318)).find((x) => String(x.receipt_no) === String(k1));
  check('detail report: IN/OUT/receipt', rep && rep.vehicle_no === V('001') && Number(rep.paid_amt) === out1.paid_amt && rep.pay_mode === 'C', rep);

  console.log('2. IN with advance (GST off) -> OUT with the balance');
  const pAdv = await call(tAdv, '/sync/pull', {});
  const setAdv = pAdv.data.setting;
  const vAdv = pAdv.data.vehicles[0];
  const k2 = receipt(1);
  const in2 = { customer_id: 1, vehicle_id: vAdv.vehicle_id, vehicle_no: V('002'), date_time_in: nowIst(-200), user_id_in: 1, intype: 'R',
    advance: { advance_amt: 20, cgst: 0, sgst: 0, igst: 0, gst_flag: 'N', created_at: nowIst(-200) } };
  const outT2 = nowIst();
  const bill2 = fare.outBill({ allRates: ratesOf(pAdv, vAdv.vehicle_id), setting: setAdv, gst: pAdv.data.gst, advanceAmt: 20, inTime: in2.date_time_in, outTime: outT2 });
  r = await call(tAdv, '/sync/push', { device_id: DB1, records: [{ kind: 'IN', key: k2, row: in2 },
    { kind: 'OUT', key: k2, in: in2, row: { date_time_out: outT2, user_id_out: 1, device_id_out: DB1, ...bill2.receipt, pay_mode: 'C' } }] });
  check('IN + OUT OK, no exception', r.results.every((x) => x.result === 'OK' && !x.code), r.results);
  const [[rc2]] = await pool.query(`SELECT trans_flag, base_amt, advance_amt, paid_amt FROM td_receipt WHERE receipt_no=?`, [k2]);
  check('one A-row: advance 20, fee and balance as fare.js', rc2 && rc2.trans_flag === 'A' && Number(rc2.advance_amt) === 20 &&
    Number(rc2.base_amt) === bill2.receipt.base_amt && Number(rc2.paid_amt) === bill2.receipt.paid_amt, { rc2, bill: bill2.receipt });

  console.log('3. D1 offline IN -> D2 offline OUT by QR -> D2 syncs first -> then D1');
  const k3 = receipt(5);
  const in3 = inRow(V('003'), 5, 40);
  const qr3 = { ...in3 }; // what the P1 QR carries
  const out3 = outRow(in3, 318, D2);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'OUT', key: k3, in: qr3, row: out3 }] });
  check('D2 OUT first: OK', res1(r).result === 'OK' && res1(r).code !== 'DUPLICATE_CHECKOUT', r);
  rep = (await detailReport(t2, 318)).find((x) => String(x.receipt_no) === String(k3));
  check('report already shows IN + OUT', rep && rep.vehicle_no === V('003') && Number(rep.paid_amt) === out3.paid_amt, rep);
  r = await call(t1, '/sync/push', { device_id: D1, records: [{ kind: 'IN', key: k3, row: { ...in3, serial_no: 10005261200901 } }] });
  check('D1 IN later: OK', res1(r).result === 'OK', r);
  let [[c3]] = await pool.query(`SELECT a.car_out_flag, a.device_id, (SELECT COUNT(*) FROM td_vehicle_in WHERE receipt_no=?) n_in,
      (SELECT COUNT(*) FROM td_vehicle_out WHERE receipt_no=?) n_out, (SELECT COUNT(*) FROM td_receipt WHERE receipt_no=?) n_rc
      FROM td_vehicle_in a WHERE a.receipt_no=?`, [k3, k3, k3, k3]);
  check('no duplicate, car_out_flag stays Y, IN device = D1', c3.car_out_flag === 'Y' && c3.n_in == 1 && c3.n_out == 1 && c3.n_rc == 1 && c3.device_id === D1, c3);
  check('no exception', (await exceptionsOf(k3)).length === 0, await exceptionsOf(k3));

  console.log('4. Same as 3, but D1 syncs first');
  const k4 = receipt(5);
  const in4 = inRow(V('004'), 5, 40, { serial_no: 10005261200902 });
  r = await call(t1, '/sync/push', { device_id: D1, records: [{ kind: 'IN', key: k4, row: in4 }] });
  check('D1 IN OK', res1(r).result === 'OK', r);
  const out4 = outRow(in4, 318, D2);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'OUT', key: k4, in: { ...in4, serial_no: undefined }, row: out4 }] });
  check('D2 OUT OK', res1(r).result === 'OK' && !res1(r).code, r);
  [[c3]] = await pool.query(`SELECT a.car_out_flag, (SELECT COUNT(*) FROM td_vehicle_out WHERE receipt_no=?) n_out FROM td_vehicle_in a WHERE a.receipt_no=?`, [k4, k4]);
  check('out once, flag Y', c3.car_out_flag === 'Y' && c3.n_out == 1, c3);

  console.log('5. D3 checks out the same QR again');
  const before = await snapshot(k3);
  const out5 = outRow(in3, 6, D3, nowIst(2));
  r = await call(t3, '/sync/push', { device_id: D3, records: [{ kind: 'OUT', key: k3, in: qr3, row: out5 }] });
  check('DUPLICATE_CHECKOUT, not saved', res1(r).result === 'EXCEPTION' && res1(r).code === 'DUPLICATE_CHECKOUT' && res1(r).saved === false, r);
  r = await call(t3, '/sync/push', { device_id: D3, records: [{ kind: 'OUT', key: k3, in: qr3, row: out5 }] });
  const ex5 = await exceptionsOf(k3);
  check('exactly one exception (resend does not add one)', ex5.length === 1 && ex5[0].reason.startsWith('DUPLICATE_CHECKOUT:'), ex5);
  check('main tables unchanged', (await snapshot(k3)) === before);

  console.log('6. The same batch sent twice (network dropped after the commit)');
  const k6 = receipt(271);
  const in6 = inRow(V('006'), 318, 30, { serial_no: 10271261200906 });
  const batch = { device_id: D2, records: [{ kind: 'IN', key: k6, row: in6 }, { kind: 'OUT', key: k6, in: in6, row: outRow(in6, 318, D2) }] };
  r = await call(t2, '/sync/push', batch);
  check('first send OK', r.results.every((x) => x.result === 'OK'), r.results);
  const snap6 = await snapshot(k6);
  r = await call(t2, '/sync/push', batch);
  check('second send: all ALREADY_SYNCED', r.results.every((x) => x.result === 'ALREADY_SYNCED'), r.results);
  check('no exception, no duplicate rows', (await exceptionsOf(k6)).length === 0 && (await snapshot(k6)) === snap6);

  console.log('7. Monthly: SUB offline on D1 -> D2 monthly IN by QR -> OUT; D2 syncs before D1');
  const slab = pull.data.rates_monthly[0];
  const today = nowIst().slice(0, 10);
  const subKey = 'M' + receipt(5);
  const paid = Number(slab.vehicle_rate);
  const g = gst3 && gst3.gst_mode === 'CS' ? gst3 : null;
  const sub7 = { customer_id: 3, vehicle_id: slab.vehicle_id, vehicle_no: V('007'), mst_id: slab.sl_no, no_of_days: slab.no_of_days,
    start_date: today, end_date: fare.formatIst(Date.now() + slab.no_of_days * 86400000).slice(0, 10),
    ...fare.receiptSplit(paid, g ? g.cgst : 0, g ? g.sgst : 0, gst3 && gst3.gst_mode === 'I' ? gst3.igst : 0), paid_amt: paid, pay_mode: 'C',
    user_id_in: 5, created_at: nowIst(-5) };
  const k7 = receipt(271);
  const in7 = { customer_id: 3, vehicle_id: slab.vehicle_id, vehicle_no: V('007'), date_time_in: nowIst(-3), user_id_in: 318, intype: 'M',
    monthly_bill_no: subKey, serial_no: 10271261200907 };
  const out7 = { date_time_out: nowIst(), user_id_out: 318, device_id_out: D2, ...fare.monthlyOutBill(set2).receipt, pay_mode: 'C' };
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k7, row: in7 }, { kind: 'OUT', key: k7, in: in7, row: out7 }] });
  check('D2 monthly IN + OUT saved (subscription not on the server yet)', r.results.every((x) => x.result === 'OK' || (x.result === 'EXCEPTION' && x.saved)), r.results);
  r = await call(t1, '/sync/push', { device_id: D1, records: [{ kind: 'SUB', key: subKey, row: sub7 }] });
  check('D1 SUB OK', res1(r).result === 'OK', r);
  const ex7 = await exceptionsOf(k7);
  check('the "not found" note is closed once the subscription arrives', ex7.every((e) => e.resolved_flag === 'Y' && /^SYSTEM/.test(e.resolved_by)), ex7);
  const [[m7]] = await pool.query(`SELECT a.intype, a.monthly_bill_no, a.car_out_flag, c.paid_amt FROM td_vehicle_in a JOIN td_receipt c ON c.receipt_no=a.receipt_no WHERE a.receipt_no=?`, [k7]);
  check("rows intype='M', linked to the SUB, out, 0 paid", m7.intype === 'M' && m7.monthly_bill_no === subKey && m7.car_out_flag === 'Y' && Number(m7.paid_amt) === 0, m7);
  console.log('7b. D1 syncs first: the server validates at once, no exception');
  const subKey7b = 'M' + receipt(5);
  r = await call(t1, '/sync/push', { device_id: D1, records: [{ kind: 'SUB', key: subKey7b, row: { ...sub7, vehicle_no: V('071') } }] });
  const k7b = receipt(271);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k7b, row: { ...in7, vehicle_no: V('071'), monthly_bill_no: subKey7b } }] });
  check('monthly IN OK, no note', res1(r).result === 'OK' && !res1(r).code, r);

  console.log('8. Expired or unknown subscription, operator proceeded anyway');
  const subOld = 'M' + receipt(5);
  r = await call(t1, '/sync/push', { device_id: D1, records: [{ kind: 'SUB', key: subOld, row: { ...sub7, vehicle_no: V('008'),
    start_date: fare.formatIst(Date.now() - 40 * 86400000).slice(0, 10), end_date: fare.formatIst(Date.now() - 10 * 86400000).slice(0, 10) } }] });
  const k8 = receipt(271);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k8, row: { ...in7, vehicle_no: V('008'), monthly_bill_no: subOld } }] });
  check('expired: saved + INVALID_SUBSCRIPTION', res1(r).code === 'INVALID_SUBSCRIPTION' && res1(r).saved === true && /not active/.test(res1(r).message), r);
  const k8b = receipt(271);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k8b, row: { ...in7, vehicle_no: V('081'), monthly_bill_no: null } }] });
  check('unknown (no QR number): saved + INVALID_SUBSCRIPTION', res1(r).code === 'INVALID_SUBSCRIPTION' && res1(r).saved === true, r);
  const ex8 = await exceptionsOf(k8);
  check('expired one stays open for the admin', ex8.length === 1 && ex8[0].resolved_flag === 'N', ex8);

  console.log('10. Fare: the server re-calculates (same fare.js as FareParityTest on the phone)');
  for (const [label, mins] of [['under 1 hr', 35], ['slab boundary 60 min', 60], ['61 min', 61], ['multi-day', 2 * 1440 + 75]]) {
    const k = receipt(271);
    const i = inRow(V('10' + mins), 318, mins, { serial_no: 10271261200910 + mins });
    const o = outRow(i, 318, D2);
    r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k, row: i }, { kind: 'OUT', key: k, in: i, row: o }] });
    check(`${label}: device bill accepted (paid ${o.paid_amt})`, r.results.every((x) => x.result === 'OK' && !x.code), r.results);
  }
  const kWrong = receipt(271);
  const iW = inRow(V('109'), 318, 61, { serial_no: 10271261200999 });
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: kWrong, row: iW }, { kind: 'OUT', key: kWrong, in: iW, row: { ...outRow(iW, 318, D2), paid_amt: 1, base_amt: 1 } }] });
  check('a wrong amount is saved + AMOUNT_MISMATCH with the expected bill', r.results[1].code === 'AMOUNT_MISMATCH' && r.results[1].saved === true, r.results);

  console.log('11. Times: IN 23:50 IST, OUT 00:20 IST next day');
  const y = fare.formatIst(Date.now() - 86400000).slice(0, 10);
  const k11 = receipt(271);
  const in11 = inRow(V('011'), 318, 0, { date_time_in: `${y} 23:50:00`, serial_no: 10271261200911 });
  const out11 = outRow(in11, 318, D2, `${today} 00:20:00`);
  r = await call(t2, '/sync/push', { device_id: D2, records: [{ kind: 'IN', key: k11, row: in11 }, { kind: 'OUT', key: k11, in: in11, row: out11 }] });
  check('saved', r.results.every((x) => x.result === 'OK' && !x.code), r.results);
  const [[t11]] = await pool.query(`SELECT DATE_FORMAT(a.date_time_in,'%Y-%m-%d %H:%i:%s') i, DATE_FORMAT(a.date_time_out,'%Y-%m-%d %H:%i:%s') o,
      DATE_FORMAT(b.date_time_out,'%Y-%m-%d %H:%i:%s') bo FROM td_vehicle_in a JOIN td_vehicle_out b ON b.receipt_no=a.receipt_no WHERE a.receipt_no=?`, [k11]);
  check('stored exactly as IST text', t11.i === `${y} 23:50:00` && t11.o === `${today} 00:20:00` && t11.bo === `${today} 00:20:00`, t11);
  check('30 minutes billed as under 1 hour', out11.paid_amt === outRow(inRow('x', 318, 30), 318, D2).paid_amt, out11);
  rep = (await detailReport(t2, 318)).find((x) => String(x.receipt_no) === String(k11));
  const shown = rep && [rep.date_time_in, rep.date_time_out].map((v) => fare.formatIst(new Date(v).getTime()));
  check('report shows 23:50 / 00:20 (no 5h30m shift)', shown && shown[0] === `${y} 23:50:00` && shown[1] === `${today} 00:20:00`, { rep, shown });

  console.log('Admin: Sync Exceptions page');
  const S = { user_type: 'S', customer_id: 0, user_id: 'santosh_parking', user_name: 'Santosh Kumar Jena' };
  const A1 = { user_type: 'A', customer_id: 1, user_id: 'bbsr_admin', user_name: 'BBSR admin' };
  let l = await adminCall(admin.sync_exception_list, S, { cust_id: 3, reason: 'DUPLICATE_CHECKOUT', resolved: 'N' });
  const dup = l.msg.find((x) => x.trans_id === String(k3));
  check('S: filter by location + reason + open finds scenario 5', l.suc === 1 && dup && l.msg.every((x) => x.code === 'DUPLICATE_CHECKOUT' && x.resolved_flag === 'N'), l);
  check('side by side: incoming / existing filled', dup && dup.incoming.row && dup.incoming.row.device_id_out === D3 && dup.existing && dup.existing.device_id_out === D2, dup);
  l = await adminCall(admin.sync_exception_list, S, { cust_id: 3, frm_dt: today, to_dt: today, reason: 'AMOUNT_MISMATCH' });
  const am = l.msg.find((x) => x.trans_id === String(kWrong));
  check('AMOUNT_MISMATCH shows the expected bill', am && am.expected && Number(am.expected.paid_amt) > 1 && Number(am.incoming.row.paid_amt) === 1, am);
  l = await adminCall(admin.sync_exception_list, A1, { cust_id: 3 });
  check('A admin of another location sees none of Khurda', l.suc === 1 && l.msg.every((x) => x.customer_id === 1), l.msg.slice(0, 2));
  r = await adminCall(admin.sync_exception_resolve, A1, { id: dup.id });
  check('A admin of another location cannot resolve', r.suc === 0, r);
  r = await adminCall(admin.sync_exception_resolve, S, { id: dup.id });
  const [[dr]] = await pool.query(`SELECT resolved_flag, resolved_by, resolved_at IS NOT NULL t FROM td_sync_exception WHERE id=?`, [dup.id]);
  check('S resolves: flag Y, resolved_by = admin, time set', r.suc === 1 && dr.resolved_flag === 'Y' && dr.resolved_by === 'santosh_parking' && dr.t == 1, { r, dr });
  r = await adminCall(admin.sync_exception_resolve, S, { id: dup.id });
  check('resolving twice is refused', r.suc === 0, r);
  l = await adminCall(admin.sync_exception_list, S, { cust_id: 3, resolved: 'Y', reason: 'DUPLICATE_CHECKOUT' });
  check('resolved filter', l.msg.some((x) => x.id === dup.id), l.msg.length);

  console.log(`\nRESULT: ${pass} passed, ${failN} failed`);
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
