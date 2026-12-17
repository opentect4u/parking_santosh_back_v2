// Run: node --test utils/fare.test.js   (Node 18+, no packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fare = require('./fare');

// Real md_rate_dtls rows (mysql2 returns DECIMAL as text, so vehicle_rate is a string like the API)
const r = (sl_no, from_hour, to_hour, vehicle_rate, night_day_flag, rate_flag = 'F') =>
  ({ sl_no, rate_type: 'H', from_hour, to_hour, vehicle_rate: vehicle_rate.toFixed(2), rate_flag, night_day_flag });
const RATES = {
  // customer 1, vehicle 3 (CAR): O slabs 0-24, one-day N rate from 24h
  c1_car: [r(11, 0, 2, 18, 'O'), r(12, 2, 6, 17, 'O'), r(13, 6, 12, 12, 'O'), r(14, 12, 24, 24, 'O'), r(15, 24, 9999, 142, 'N')],
  // customer 2, vehicle 8: O slabs 0-48, N rate from 48h
  c2_v8: [r(32, 0, 2, 24, 'O'), r(33, 2, 6, 11, 'O'), r(34, 6, 12, 12, 'O'), r(35, 12, 24, 24, 'O'), r(1260, 24, 48, 71, 'O'), r(36, 24, 9999, 142, 'N')],
  // customer 3, vehicle 10
  c3_v10: [r(38, 0, 2, 6, 'O'), r(39, 2, 6, 4, 'O'), r(40, 6, 12, 2, 'O'), r(41, 12, 24, 12, 'O'), r(42, 24, 48, 47, 'O'), r(1262, 48, 9999, 47, 'N')],
  // per-hour slabs (not used in the DB today, but supported by the code)
  perHour: [r(1, 0, 2, 10, 'O', 'F'), r(2, 2, 6, 5, 'O', 'P'), r(3, 6, 24, 3, 'O', 'P'), r(4, 24, 9999, 50, 'C', 'F')],
  // custom one-day rate instead of night rate
  custom: [r(1, 0, 2, 6, 'O'), r(2, 2, 24, 4, 'O'), r(3, 24, 9999, 40, 'C')],
};
const NO_GRACE = { grace_value: '00:00:00', start_grace_value: '00:00:00' };
const IN = '2026-12-12 10:00:00';
const plus = (min) => fare.formatIst(fare.parseIst(IN) + min * 60000);
const fee = (rates, daywise, minutes, setting = NO_GRACE) =>
  fare.parkingFee({ allRates: rates, daywise, inTime: IN, outTime: plus(minutes), setting }).price;

// ---------- time helpers ----------
test('IST text round-trips and does not depend on the machine time zone', () => {
  assert.equal(fare.formatIst(fare.parseIst('2026-12-12 23:50:00')), '2026-12-12 23:50:00');
  assert.equal(fare.parseIst('2026-12-12 05:30:00'), Date.UTC(2026, 11, 12, 0, 0, 0));
  assert.equal(fare.parseIst('2026-12-12T00:00:00.000Z'), Date.UTC(2026, 11, 12, 0, 0, 0));
});

// ---------- normal mode (day_wise_rate = N) ----------
test('normal mode: under 1 hour, slab boundaries, multi-day', () => {
  const R = RATES.c3_v10;
  assert.equal(fee(R, 'N', 1), 6);           // 1 min -> 1 h -> first slab
  assert.equal(fee(R, 'N', 120), 6);         // exactly 2 h
  assert.equal(fee(R, 'N', 121), 10);        // 3 h -> 6 + 4
  assert.equal(fee(R, 'N', 6 * 60), 10);
  assert.equal(fee(R, 'N', 6 * 60 + 1), 12); // 7 h
  assert.equal(fee(R, 'N', 24 * 60), 24);
  assert.equal(fee(R, 'N', 47 * 60), 71);
  assert.equal(fee(R, 'N', 0), 0);           // 0 min: IN == OUT -> free (QUIRKS)
});

test('normal mode: past the last slab wraps around (calculatePrice recursion)', () => {
  const R = [r(1, 0, 2, 10, 'O'), r(2, 2, 24, 20, 'O')];
  assert.equal(fee(R, 'N', 30 * 60), (10 + 20) + (10 + 20)); // 30 h = 6 h again + full 24 h (same as the app)
});

test('per-hour (P) slabs', () => {
  assert.equal(fee(RATES.perHour, 'N', 5 * 60), 10 + 3 * 5);
  assert.equal(fee(RATES.perHour, 'N', 8 * 60), 10 + 4 * 5 + 2 * 3);
});

// ---------- day-wise ----------
test('day-wise with night (N) rate: <=48 h uses slabs, >48 h adds days', () => {
  const R = RATES.c2_v8;
  assert.equal(fee(R, 'Y', 90), 24);
  assert.equal(fee(R, 'Y', 25 * 60), 24 + 11 + 12 + 24 + 71);
  assert.equal(fee(R, 'Y', 48 * 60), 142);
  // 48 h + 1 min: base(all O slabs) + last rate (F)
  assert.equal(fee(R, 'Y', 48 * 60 + 1), (24 + 11 + 12 + 24 + 71) + 142);
  // 3 days + 1 min: + 1 full day
  assert.equal(fee(R, 'Y', 72 * 60 + 1), (24 + 11 + 12 + 24 + 71) + 142 + 142);
});

test('day-wise with custom (C) rate: >24 h charges the custom rate twice', () => {
  const R = RATES.custom;
  assert.equal(fee(R, 'Y', 10 * 60), 6 + 4);
  assert.equal(fee(R, 'Y', 24 * 60 + 1), 80);
  assert.equal(fee(R, 'Y', 48 * 60 + 1), 40 + 80);
});

test('day-wise ON but setting has no N/C rate -> reported, not NaN', () => {
  const out = fare.parkingFee({ allRates: [r(1, 0, 24, 5, 'O')], daywise: 'Y', inTime: IN, outTime: plus(50 * 60), setting: NO_GRACE });
  assert.equal(out.error, 'NO_DAY_RATE');
});

test('across midnight 23:50 -> 00:20 is 30 minutes', () => {
  const out = fare.parkingFee({ allRates: RATES.c3_v10, daywise: 'N', inTime: '2026-12-12 23:50:00', outTime: '2026-12-13 00:20:00', setting: NO_GRACE });
  assert.equal(out.price, 6);
});

// ---------- grace ----------
test('grace: inside grace is free, after grace shifts IN time', () => {
  const g = { grace_value: '00:15:00', start_grace_value: '00:00:00' };
  assert.equal(fee(RATES.c3_v10, 'N', 10, g), 0);        // 10 min < 15 min grace -> free
  assert.equal(fee(RATES.c3_v10, 'N', 2 * 60 + 10, g), 6); // 2h10 - 15 = 1h55 -> 2 h
  const g2 = { grace_value: '00:15:00', start_grace_value: '00:30:00' };
  assert.equal(fee(RATES.c3_v10, 'N', 20, g2), 6);       // stay not over start grace -> no grace
  assert.equal(fee(RATES.c3_v10, 'N', 40, g2), 6);
  assert.equal(fee(RATES.c3_v10, 'N', 2 * 60 + 10, { grace_value: null }), 10); // no grace configured
});

// ---------- GST ----------
test('GST CS inclusive: shown values and stored back-split', () => {
  const gst = { gst_mode: 'CS', cgst: 2.5, sgst: 2.5, igst: 0 };
  const g = fare.gstInclusive(gst, 24);
  assert.equal(g.CGST, 0.57); assert.equal(g.SGST, 0.57); assert.equal(g.totalPrice, 24);
  const b = fare.outBill({ allRates: RATES.c1_car, setting: { day_wise_rate: 'N', gst_flag: 'Y', adv_pay: 'N', ...NO_GRACE }, gst, inTime: IN, outTime: plus(90) });
  assert.equal(b.totalRate, 18);
  assert.deepEqual(b.receipt, { trans_flag: 'P', base_amt: 18 - 0.86, advance_amt: 0, cgst: 0.43, sgst: 0.43, igst: 0, paid_amt: 18, gst_flag: 'Y' });
});

test('GST I inclusive', () => {
  const gst = { gst_mode: 'I', igst: 18 };
  const b = fare.outBill({ allRates: RATES.c1_car, setting: { day_wise_rate: 'N', gst_flag: 'Y', adv_pay: 'N', ...NO_GRACE }, gst, inTime: IN, outTime: plus(90) });
  assert.equal(b.receipt.igst, 2.75); assert.equal(b.receipt.paid_amt, 18); assert.equal(b.receipt.base_amt, 18 - 2.75);
});

test('GST flag Y but no md_gst row: no tax, like the app', () => {
  const b = fare.outBill({ allRates: RATES.c3_v10, setting: { day_wise_rate: 'N', gst_flag: 'Y', adv_pay: 'N', ...NO_GRACE }, gst: null, inTime: IN, outTime: plus(90) });
  assert.equal(b.totalRate, 6); assert.equal(b.receipt.cgst, 0); assert.equal(b.receipt.paid_amt, 6);
});

test('subscription back-split matches insert_receipt', () => {
  assert.deepEqual(fare.receiptSplit(295, 2.5, 2.5, 0), { base_amt: 280.94, cgst: 7.03, sgst: 7.03, igst: 0 });
  assert.deepEqual(fare.receiptSplit(295, 0, 0, 0), { base_amt: 295, cgst: 0, sgst: 0, igst: 0 });
});

// ---------- advance ----------
test('advance: balance due and refund (negative paid_amt)', () => {
  const s = { day_wise_rate: 'Y', gst_flag: 'N', adv_pay: 'Y', ...NO_GRACE };
  const due = fare.outBill({ allRates: RATES.c1_car, setting: s, gst: null, advanceAmt: 27, inTime: IN, outTime: plus(5 * 60) });
  assert.deepEqual(due.receipt, { trans_flag: 'A', base_amt: 35, advance_amt: 27, cgst: 0, sgst: 0, igst: 0, paid_amt: 8, gst_flag: 'N' });
  const refund = fare.outBill({ allRates: RATES.c1_car, setting: s, gst: null, advanceAmt: 27, inTime: IN, outTime: plus(60) });
  assert.equal(refund.receipt.paid_amt, 18 - 27);
});

test('advance: nothing due -> RN stored the fee as paid_amt (quirk kept)', () => {
  const s = { day_wise_rate: 'Y', gst_flag: 'N', adv_pay: 'Y', ...NO_GRACE };
  const even = fare.outBill({ allRates: RATES.c1_car, setting: s, gst: null, advanceAmt: 18, inTime: IN, outTime: plus(60) });
  assert.equal(even.receipt.paid_amt, 18);
});

test('monthly out stores zeros', () => {
  assert.deepEqual(fare.monthlyOutBill({ adv_pay: 'N', gst_flag: 'N' }).receipt,
    { trans_flag: 'P', base_amt: 0, advance_amt: 0, cgst: 0, sgst: 0, igst: 0, paid_amt: 0, gst_flag: 'N' });
});

test('sameMoney compares to the paisa', () => {
  assert.ok(fare.sameMoney({ base_amt: '17.14', cgst: 0.43, sgst: 0.43, igst: 0, paid_amt: 18 }, { base_amt: 17.14, cgst: 0.43, sgst: 0.43, igst: 0, paid_amt: '18.00' }));
  assert.ok(!fare.sameMoney({ paid_amt: 18 }, { paid_amt: 18.01 }));
});

// ---------- whole minutes (owner's rule, 2026-12-16) ----------
test('leftover seconds are not charged: 24h 0m 18s = 44, 24h 1m = 91', () => {
  const R = [r(38, 0, 2, 6, 'O'), r(39, 2, 6, 4, 'O'), r(40, 6, 12, 2, 'O'), r(42, 12, 20, 20, 'O'), r(41, 20, 24, 12, 'O'), r(1262, 24, 9999, 47, 'N')];
  const at = (daywise, outTime) => fare.parkingFee({ allRates: R, daywise, inTime: '2026-12-15 12:25:41', outTime, setting: NO_GRACE }).price;
  assert.equal(at('Y', '2026-12-16 12:25:59'), 44);
  assert.equal(at('Y', '2026-12-16 12:26:40'), 44);
  assert.equal(at('Y', '2026-12-16 12:26:41'), 91);
  assert.equal(at('Y', '2026-12-17 12:25:59'), 91);  // 48h 0m
  assert.equal(at('Y', '2026-12-17 12:26:41'), 138); // 48h 1m
  assert.equal(at('N', '2026-12-15 14:25:59'), 6);   // 2h 0m, normal mode
  assert.equal(at('N', '2026-12-15 14:26:41'), 10);  // 2h 1m
  assert.equal(at('Y', '2026-12-15 12:25:50'), 6);   // under 1 minute: first slab, as before
});

// ---------- differential test against the ORIGINAL app code ----------
test('same price as the original app HourlyPriceCalculate on 20,000 random stays', () => {
  const appFile = path.join(__dirname, '../../SANTHOS_PARK_PARKING_DUAL/src/hooks/useHourlyPriceCalculate.js');
  if (!fs.existsSync(appFile)) return; // backend deployed without the app folder
  const src = fs.readFileSync(appFile, 'utf8')
    .replace(/^import .*$/m, '')
    .replace('export default HourlyPriceCalculate', 'module.exports = HourlyPriceCalculate');
  const mod = { exports: {} };
  const quiet = { log() {} };
  new Function('module', 'console', src)(mod, quiet);
  const original = mod.exports;

  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const sets = [RATES.c1_car, RATES.c2_v8, RATES.c3_v10, RATES.perHour, RATES.custom];
  for (let i = 0; i < 20000; i++) {
    const all = sets[i % sets.length];
    const daywise = rnd(2) ? 'Y' : 'N';
    const inMs = fare.parseIst(IN) + rnd(86400) * 1000;
    const outMs = inMs + rnd(5 * 24 * 60) * 60000 + rnd(60000);
    const wholeMs = inMs + Math.max(1, Math.floor((outMs - inMs) / 60000)) * 60000; // seconds are not charged (2026-12-16)
    const { rates, oneDayRate, rateFlag } = fare.pickRates(all, daywise);
    const want = original(rates, new Date(inMs), new Date(wholeMs).toISOString(), daywise, oneDayRate, rateFlag);
    const got = fare.hourlyPrice(rates, inMs, outMs, daywise, oneDayRate, rateFlag);
    assert.equal(got, want, `case ${i}: daywise=${daywise} minutes=${(outMs - inMs) / 60000}`);
  }
});
