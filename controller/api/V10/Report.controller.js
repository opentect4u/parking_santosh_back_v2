// v10-only report fixes. The v9 routes stay as they are (the online app still uses them).
const Joi = require('joi');
const { sendOkResponce, sendErrorResponce } = require('response-json-format');
const { q } = require('../../../model/Sync.model');

// Same IST conversion as v9 ReportApi.controller convertUTCToIST: the app sends ISO UTC times.
function toIst(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// POST /v10/api/report/unbilled
// v9 /report/unbilled always failed (it answered with an undefined variable). Same query, fixed,
// with parameters, and the times as IST text. Envelope as v9: data.msg = rows.
const unbilled = async (req, res) => {
  try {
    const schema = Joi.object({
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      intype: Joi.string().valid('R', 'M').required(),
    }).unknown(true);
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) return res.json(sendErrorResponce(null, error.details.map((d) => d.message).join(', ')));

    const rows = await q(
      null,
      `SELECT a.receipt_no, DATE_FORMAT(a.date_time_in, '%Y-%m-%d %H:%i:%s') date_time_in, a.device_id, d.vehicle_name,
              a.vehicle_no, f.operator_name, COALESCE(g.advance_amt, 0) advance_amt
         FROM td_vehicle_in a
         JOIN md_vehicle d ON a.vehicle_id = d.vehicle_id
         LEFT JOIN md_user e ON a.user_id_in = e.id
         LEFT JOIN md_operator f ON e.user_id = f.user_id
         LEFT JOIN td_receipt g ON a.receipt_no = g.receipt_no
        WHERE a.car_out_flag = 'N' AND a.intype = ? AND a.date_time_in BETWEEN ? AND ? AND a.customer_id = ?
        ORDER BY a.date_time_in`,
      [value.intype, toIst(value.from_date), toIst(value.to_date), req.user.customer_id],
    );
    rows.forEach((r) => { r.receipt_no = String(r.receipt_no); r.advance_amt = Number(r.advance_amt); });
    res.json(sendOkResponce({ suc: 1, msg: rows }, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

module.exports = { unbilled };
