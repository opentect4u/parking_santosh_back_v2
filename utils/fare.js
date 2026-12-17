/*
 * Shared fare module: the SAME file is used by the app (src/shared/fare.js)
 * and the backend (Backend/utils/fare.js). Keep both copies identical.
 *
 * It is an exact port of today's app logic, so offline and online give the same amounts:
 *   - hooks/useHourlyPriceCalculate.js   (calculatePrice, calculatePrice_Daywise, calculateCustomePrice_Daywise)
 *   - screens/OutpassScreen.jsx           (grace period, advance / due / refund)
 *   - hooks/useGstPriceCalculator.js      (inclusive GST shown on the out-pass)
 *   - Backend module/V12/car_in_out_receipt.js insert_receipt (GST back-split stored in td_receipt)
 * Known quirks are kept on purpose (see QUIRKS). Do not "fix" money logic here without the owner's OK.
 *
 * Plain JavaScript, no dependencies, works in Node and React Native (Hermes).
 * All times are numbers in milliseconds, or IST text 'YYYY-MM-DD HH:mm:ss' (see parseIst).
 */

const QUIRKS = [
  'Rates use parseInt(vehicle_rate): paise are dropped (12.50 -> 12).',
  'Normal (non day-wise) mode rounds the stay UP to whole hours; 0 minutes counts as 0 hours.',
  'Grace: if the stay is longer than start_grace_value, the IN time is moved forward by grace_value.',
  'Grace: if the shifted IN time equals the OUT time to the millisecond, the app had no price (undefined); here it is 0.',
  'GST back-split rounds CGST and SGST separately, so their sum can be 0.01 more than the tax (295 -> 7.03 + 7.03, base 280.94).',
  'Only rate_type H is priced; any other rate_type gives no price in the app; here it is 0.',
  'Day-wise with no N/C one-day rate gives NaN after 24/48 h in the app; here it is reported as error NO_DAY_RATE.',
  'Advance: when the fee equals the advance (nothing due), the app sends paid_amt = base_amt (the fee) instead of 0.',
];

// ---------- time helpers (IST, no dependence on the phone/server time zone) ----------
const IST_OFFSET_MS = 330 * 60 * 1000;

// 'YYYY-MM-DD HH:mm:ss' (IST) -> epoch ms. Also accepts a number (ms) or an ISO string with zone.
function parseIst(v) {
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(v).trim());
  if (m) {
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - IST_OFFSET_MS;
  }
  const t = new Date(v).getTime(); // ISO with Z or offset
  if (isNaN(t)) throw new Error('Bad date: ' + v);
  return t;
}

// epoch ms -> 'YYYY-MM-DD HH:mm:ss' (IST)
function formatIst(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' +
    p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}

function hmsToMs(v) {
  const [h, m, s] = String(v || '0:0:0').split(':').map(Number);
  return ((h || 0) * 3600 + (m || 0) * 60 + (s || 0)) * 1000;
}

// ---------- rate slabs (port of useHourlyPriceCalculate.js) ----------
function getSlabPriceFor24Hours(slab) {
  const hours = slab.to_hour - slab.from_hour;
  const rate = parseInt(slab.vehicle_rate);
  return slab.rate_flag === 'F' ? rate : hours * rate;
}

function calculateBase24HourPrice(heyData) {
  let total = 0;
  for (const item of heyData) {
    const hours = item.to_hour - item.from_hour;
    const rate = parseInt(item.vehicle_rate);
    total += item.rate_flag === 'F' ? rate : hours * rate;
  }
  return total;
}

function slabLoop(minutes, heyData) {
  let price = 0;
  let currentHour = Math.ceil(minutes / 60);
  for (const item of heyData) {
    const slabHours = item.to_hour - item.from_hour;
    const applicableHours = Math.min(currentHour, slabHours);
    const rate = parseInt(item.vehicle_rate);
    if (item.rate_flag === 'F') price += rate;
    else if (item.rate_flag === 'P') price += applicableHours * rate;
    currentHour -= applicableHours;
    if (currentHour <= 0) break;
  }
  return price;
}

function calculatePrice_Daywise(minutes, heyData, oneDay) {
  let price = 0;
  // Owner's rule (2026-12-14), flat (F) one-day rate: the first 24 h are priced by the slabs, then every
  // started 24 h costs the one-day rate. CYCLE 36 + 30: 25h = 66, 48h01m = 96, 72h34m = 126.
  // (The old app left the 2nd day free: 25h..48h = 36, 72h34m = 96.) Per-hour (P) one-day rates are unchanged.
  if (oneDay && oneDay.rate_flag === 'F' && minutes > 24 * 60) {
    const startedDays = Math.ceil((minutes - 24 * 60) / (24 * 60));
    return calculateBase24HourPrice(heyData) + startedDays * parseInt(oneDay.vehicle_rate);
  }
  if (minutes > 48 * 60) {
    const extra = minutes - 48 * 60;
    const fullDays = Math.floor(extra / (24 * 60));
    const remaining = extra % (24 * 60);
    price += fullDays * getSlabPriceFor24Hours(oneDay);
    price += calculateBase24HourPrice(heyData);
    const lastRate = parseInt(oneDay.vehicle_rate);
    if (oneDay.rate_flag === 'F') price += lastRate;
    else if (oneDay.rate_flag === 'P') price += lastRate * remaining;
    return price;
  }
  return slabLoop(minutes, heyData);
}

function calculateCustomePrice_Daywise(minutes, heyData, oneDay) {
  let price = 0;
  if (minutes > 24 * 60) {
    const extra = minutes - 24 * 60;
    const fullDays = Math.floor(extra / (24 * 60));
    const remaining = extra % (24 * 60);
    price += fullDays * getSlabPriceFor24Hours(oneDay);
    const lastRate = parseInt(oneDay.vehicle_rate);
    if (oneDay.rate_flag === 'F') price += lastRate + lastRate;
    else if (oneDay.rate_flag === 'P') price += lastRate * remaining;
    return price;
  }
  return slabLoop(minutes, heyData);
}

function calculatePrice(hours, heyData) {
  let price = 0;
  const index = heyData.findIndex((r) => hours >= r.from_hour && hours <= r.to_hour);
  if (index === -1) {
    price += calculatePrice(hours - parseInt(heyData[heyData.length - 1].to_hour), heyData);
  }
  let currentHour = hours;
  for (const [i, item] of heyData.entries()) {
    if (item.rate_flag == 'F') price += parseInt(item.vehicle_rate);
    if (item.rate_flag == 'P') {
      let thisHour = currentHour;
      if (currentHour > item.to_hour - item.from_hour) thisHour = item.to_hour - item.from_hour;
      price += thisHour * parseInt(item.vehicle_rate);
    }
    if (i == index) break;
    currentHour -= item.to_hour - item.from_hour;
  }
  return price;
}

/**
 * Same as HourlyPriceCalculate(data, in, out, daywise, oneDayRate, rateFlag).
 * rates: all slabs of the vehicle (night_day_flag O rows; N rows are filtered out like the app does).
 */
function hourlyPrice(rates, inMs, outMs, daywise, oneDayRate, rateFlag) {
  // Owner's rule (2026-12-16): leftover seconds are not charged; the fee uses the same whole minutes as DURATION.
  // 24h 0m 18s = 24 h (44), 24h 1m = next day (91). A stay under 1 minute still counts as 1 minute.
  const minutes = Math.max(1, Math.floor((outMs - inMs) / (1000 * 60)));
  const hoursNormal = Math.ceil(minutes / 60);
  const onlyHourly = rates.filter((r) => r.night_day_flag !== 'N');
  if (daywise == 'Y' && rateFlag == 'newRate') return calculatePrice_Daywise(minutes, onlyHourly, oneDayRate);
  if (daywise == 'Y' && rateFlag == 'customeRate') return calculateCustomePrice_Daywise(minutes, onlyHourly, oneDayRate);
  return calculatePrice(hoursNormal, onlyHourly);
}

/**
 * Pick the rate lists the way useOutpass.calculateTotalPrice does.
 * allRates: every md_rate_dtls row of this customer+vehicle (any night_day_flag), ordered by from_hour.
 */
function pickRates(allRates, daywise) {
  const byFlag = (f) => allRates.filter((r) => r.night_day_flag === f).sort((a, b) => a.from_hour - b.from_hour);
  const rates = byFlag('O');
  const night = daywise === 'Y' ? byFlag('N') : [];
  const custom = daywise === 'Y' ? byFlag('C') : [];
  const rateFlag = night.length > 0 ? 'newRate' : 'customeRate';
  const oneDayRate = night.length > 0 ? night[0] : custom.length > 0 ? custom[0] : 0;
  return { rates, oneDayRate, rateFlag };
}

// ---------- grace (port of OutpassScreen.handleUploadOutPassData*) ----------
function applyGrace(inMs, outMs, setting) {
  let effIn = inMs;
  if (setting && setting.grace_value !== null && setting.grace_value !== undefined && String(setting.grace_value).length) {
    const startGraceMs = hmsToMs(setting.start_grace_value);
    const graceMs = hmsToMs(setting.grace_value);
    if (outMs - inMs > startGraceMs) effIn = inMs + graceMs;
  }
  return { effIn, free: effIn >= outMs };
}

/**
 * Parking fee before GST, exactly like the out-pass screen.
 * @returns {{price:number, error?:string}}
 */
function parkingFee({ allRates, daywise, inTime, outTime, setting }) {
  const inMs = parseIst(inTime);
  const outMs = parseIst(outTime);
  const { effIn, free } = applyGrace(inMs, outMs, setting);
  if (free) return { price: 0 };
  const { rates, oneDayRate, rateFlag } = pickRates(allRates || [], daywise);
  if (!rates.length || rates[0].rate_type != 'H') return { price: 0, error: 'NO_HOURLY_RATE' };
  const price = hourlyPrice(rates, effIn, outMs, daywise, oneDayRate, rateFlag);
  if (!Number.isFinite(price)) return { price: 0, error: 'NO_DAY_RATE' };
  return { price };
}

// ---------- GST shown on the out-pass (port of useGstPriceCalculator, inclusive mode) ----------
function gstInclusive(gst, fee) {
  if (!gst) return { price: fee, CGST: 0, SGST: 0, IGST: 0, totalPrice: fee };
  let price = 0, CGST = 0, SGST = 0, IGST = 0, totalPrice = 0;
  if (gst.gst_mode == 'CS') {
    price = fee / (1 + (Number(gst.cgst) + Number(gst.sgst)) / 100);
    const half = (fee - price) / 2;
    CGST = parseFloat(half.toFixed(2));
    SGST = parseFloat(half.toFixed(2));
    totalPrice = Math.round(price + CGST + SGST);
  } else if (gst.gst_mode === 'I') {
    price = fee / (1 + Number(gst.igst) / 100);
    IGST = parseFloat((fee - price).toFixed(2));
    totalPrice = Math.round(price + IGST);
  }
  return { price, CGST, SGST, IGST, totalPrice };
}

// ---------- GST back-split stored in td_receipt (port of insert_receipt / vehicle_subscription_in) ----------
function receiptSplit(paid_amt, cgstRate, sgstRate, igstRate) {
  let cgst = 0, sgst = 0, igst = 0, base_amt;
  if (parseFloat(igstRate) > 0) {
    const pv = parseFloat((paid_amt / (1 + parseFloat(igstRate) / 100)).toFixed(2));
    igst = parseFloat((parseFloat(paid_amt) - pv).toFixed(2));
    base_amt = parseFloat(paid_amt) - igst;
  } else {
    const price = 1 + (parseFloat(cgstRate || 0) + parseFloat(sgstRate || 0)) / 100;
    const pv = parseFloat((paid_amt / price).toFixed(2));
    const tax = parseFloat(paid_amt) - pv;
    cgst = parseFloat((tax / 2).toFixed(2));
    sgst = parseFloat((tax / 2).toFixed(2));
    base_amt = parseFloat(paid_amt) - (cgst + sgst);
  }
  return { base_amt, cgst, sgst, igst };
}

/**
 * The whole regular (intype R) check-out bill, as the app computes it today, plus the exact
 * td_receipt values v9 would store.
 * @param p.allRates   md_rate_dtls rows of the vehicle
 * @param p.setting    md_setting row (day_wise_rate, gst_flag, adv_pay, grace_value, start_grace_value)
 * @param p.gst        md_gst row of the customer (gst_mode, cgst, sgst, igst) or null
 * @param p.advanceAmt advance taken at IN (adv_pay=Y), else 0
 * @param p.inTime, p.outTime  IST text or ms
 */
function outBill(p) {
  const s = p.setting || {};
  const fee = parkingFee({ allRates: p.allRates, daywise: s.day_wise_rate, inTime: p.inTime, outTime: p.outTime, setting: s });
  const price = fee.price;
  let totalRate = price;
  let shown = { CGST: 0, SGST: 0, IGST: 0 };
  if (s.gst_flag === 'Y') {
    const g = gstInclusive(p.gst, price);
    totalRate = g.totalPrice || price;
    shown = { CGST: g.CGST, SGST: g.SGST, IGST: g.IGST };
  }
  const gstMode = s.gst_flag === 'Y' && p.gst ? p.gst.gst_mode : null;
  const cgstRate = gstMode === 'CS' ? Number(p.gst.cgst) : 0;
  const sgstRate = gstMode === 'CS' ? Number(p.gst.sgst) : 0;
  const igstRate = gstMode === 'I' ? Number(p.gst.igst) : 0;

  let receipt;
  if (s.adv_pay === 'Y') {
    const adv = Number(p.advanceAmt || 0);
    // RN CreateOutpassScreen sends `paid_amt ? paid_amt : base_amt`: when the fee equals the advance (0 due),
    // the gross fee is stored as paid_amt (QUIRK, kept on the owner's instruction, kotline/docs/RN_BUGS_TO_REVIEW.md #11)
    const paid = (totalRate - adv) || price;
    // outpass_advance_receipt_update stores what the app sends: the GST *rates*, not amounts
    receipt = { trans_flag: 'A', base_amt: price, advance_amt: adv, cgst: cgstRate, sgst: sgstRate, igst: igstRate, paid_amt: paid };
  } else {
    const split = receiptSplit(totalRate, cgstRate, sgstRate, igstRate);
    receipt = { trans_flag: 'P', base_amt: split.base_amt, advance_amt: 0, cgst: split.cgst, sgst: split.sgst, igst: split.igst, paid_amt: totalRate };
  }
  receipt.gst_flag = s.gst_flag === 'Y' ? 'Y' : 'N';
  return { price, totalRate, shown, receipt, error: fee.error };
}

/** Monthly (intype M) check-out: v9 always stores zeros. */
function monthlyOutBill(setting) {
  const s = setting || {};
  return {
    price: 0, totalRate: 0,
    receipt: { trans_flag: s.adv_pay === 'Y' ? 'A' : 'P', base_amt: 0, advance_amt: 0, cgst: 0, sgst: 0, igst: 0, paid_amt: 0, gst_flag: s.gst_flag === 'Y' ? 'Y' : 'N' },
  };
}

/** Compare a stored/pushed receipt with the expected one (money compared to the paisa). */
function sameMoney(a, b) {
  const keys = ['base_amt', 'cgst', 'sgst', 'igst', 'paid_amt'];
  return keys.every((k) => Math.round(Number(a[k] || 0) * 100) === Math.round(Number(b[k] || 0) * 100));
}

module.exports = {
  QUIRKS, parseIst, formatIst, hmsToMs,
  hourlyPrice, pickRates, applyGrace, parkingFee, gstInclusive, receiptSplit, outBill, monthlyOutBill, sameMoney,
};
