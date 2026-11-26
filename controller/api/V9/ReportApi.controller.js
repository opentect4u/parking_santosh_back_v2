const Joi = require("joi");
const { db_Select } = require("../../../model/Master.model");
const { sendOkResponce, sendErrorResponce } = require("response-json-format");
const dateFormat = require("dateformat");

function convertUTCToIST(dateString) {
  const date = new Date(dateString);

  const pad = (n) => String(n).padStart(2, "0");

  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    " " +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes()) +
    ":" +
    pad(date.getSeconds())
  );
}

const vehicle_wise = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      intype: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;

    const from_date = convertUTCToIST(value.from_date);
    const to_date = convertUTCToIST(value.to_date);
    var select = `d.vehicle_name vehicleType, COUNT(b.receipt_no) tot_vehi, SUM(c.paid_amt) tot_amt, SUM(c.advance_amt) advance_amt, c.pay_mode`,
      table_name =
        "td_vehicle_in a, td_vehicle_out b, td_receipt c, md_vehicle d",
      whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.car_out_flag = 'Y' AND a.intype = '${value.intype}' AND b.date_time_out BETWEEN '${from_date}' AND '${to_date}' AND a.customer_id = '${userData.customer_id}' AND b.user_id = '${value.customerUserName}'`,
      order = "GROUP BY a.vehicle_id, d.vehicle_name,c.pay_mode";
    var res_dt = await db_Select(select, table_name, whr, order);

    // ✅ convert inside msg
    if (res_dt && res_dt.msg) {
      res_dt.msg = res_dt.msg.map((row) => ({
        ...row,
        tot_amt: Number(row.tot_amt),
        advance_amt: Number(row.advance_amt),
      }));
    }
    res.json(sendOkResponce(res_dt, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const unbilled = async (req, res) => {
  try {
    const schema = Joi.object({
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      intype: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    console.log(value, "tytyt");
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;

    const from_date = convertUTCToIST(value.from_date);
    const to_date = convertUTCToIST(value.to_date);
    console.log(from_date, to_date, "from_date, to_date");

    var select = `a.receipt_no, a.date_time_in, a.device_id, d.vehicle_name, a.vehicle_no, f.operator_name, g.advance_amt`,
      table_name = `td_vehicle_in a JOIN  md_vehicle d ON  a.vehicle_id=d.vehicle_id
            JOIN md_user e  ON a.user_id_in=e.id 
            JOIN md_operator f ON e.user_id=f.user_id  
            LEFT JOIN td_receipt g ON a.receipt_no = g.receipt_no`,
      whr = `a.car_out_flag = 'N' AND a.intype = '${value.intype}' AND a.date_time_in BETWEEN '${from_date}' AND '${to_date}' AND a.customer_id = '${userData.customer_id}'`,
      order = "ORDER BY a.receipt_no";
    var res_dt = await db_Select(select, table_name, whr, order);

    res.json(sendOkResponce(data, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const dashboard = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
    });
    const { error, value } = schema.validate(req.query, { abortEarly: false });
    console.log(value, "value");

    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    // console.log(userData,'123');

    let datetime = dateFormat(new Date(), "yyyy-mm-dd");

    var select = `IFNULL(SUM(a.paid_amt),0) as paid_amt, a.pay_mode`,
      // table_name = 'td_vehicle_in a, td_receipt b',
      table_name = "td_receipt a, td_vehicle_out b",
      // whr = `a.receipt_no=b.receipt_no AND DATE(a.date_time_in)='${datetime}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`
      whr = `a.receipt_no=b.receipt_no AND DATE(b.date_time_out)='${datetime}' AND b.user_id = '${value.customerUserName}'`;
    order = `GROUP BY a.pay_mode`;
    var paid_amt = await db_Select(select, table_name, whr, order);

    var select2 = `count(*) as vehicle_out`,
      table_name2 = "td_vehicle_out a, td_vehicle_in b",
      whr2 = `a.receipt_no=b.receipt_no AND DATE(a.date_time_out)='${datetime}' AND b.customer_id = '${userData.customer_id}' AND a.user_id = '${value.customerUserName}'`;
    var vehicle_out = await db_Select(select2, table_name2, whr2, null);

    var select3 = `count(*) as vehicle_in`,
      table_name3 = "td_vehicle_in a",
      whr3 = `DATE(a.date_time_in)='${datetime}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`;
    var vehicle_in = await db_Select(select3, table_name3, whr3, null);

    let data = {
      paid_amt,
      vehicle_in,
      vehicle_out,
    };
    res.json(sendOkResponce(data, null));
  } catch (err) {
    console.error("Dashboard Error:", err);
    res.json(sendErrorResponce(err));
  }
};

const detail_report = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      intype: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    console.log(value, "tytyt");

    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    const from_date = convertUTCToIST(value.from_date);
    const to_date = convertUTCToIST(value.to_date);
    var select = `a.receipt_no, a.date_time_in, a.device_id, d.vehicle_name, a.vehicle_no, b.date_time_out, b.device_id device_id_out, c.base_amt, c.cgst, c.sgst, c.igst, c.paid_amt, c.advance_amt, c.pay_mode, f.operator_name`,
      table_name =
        "td_vehicle_in a, td_vehicle_out b, td_receipt c, md_vehicle d, md_user e, md_operator f",
      whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND a.intype = '${value.intype}' AND b.date_time_out BETWEEN '${from_date}' AND '${to_date}' AND a.customer_id = '${userData.customer_id}' ${value.customerUserName ? `AND b.user_id = '${value.customerUserName}'` : ""}`,
      order = "ORDER BY a.receipt_no";
    var data = await db_Select(select, table_name, whr, order);

    // ✅ convert inside msg
    if (data && data.msg) {
      data.msg = data.msg.map((row) => ({
        ...row,
        base_amt: Number(row.base_amt),
        cgst: Number(row.cgst),
        sgst: Number(row.sgst),
        igst: Number(row.igst),
        paid_amt: Number(row.paid_amt),
        advance_amt: Number(row.advance_amt),
      }));
    }

    // 1) Total car in on that time and user from td_vehicle_in
    const user_whr_in = value.customerUserName ? `AND user_id_in = '${value.customerUserName}'` : "";
    const user_whr_out = value.customerUserName ? `AND b.user_id = '${value.customerUserName}'` : "";
    const intype_whr = value.intype ? `AND intype = '${value.intype}'` : "";

    const [car_in_res, car_out_res, parking_res] = await Promise.all([
      db_Select(
        "COUNT(*) as total_car_in",
        "td_vehicle_in",
        `customer_id = '${userData.customer_id}' AND date_time_in BETWEEN '${from_date}' AND '${to_date}' ${user_whr_in} ${intype_whr}`,
        null
      ),
      db_Select(
        "COUNT(b.receipt_no) as total_car_out",
        "td_vehicle_out b, td_vehicle_in a",
        `a.receipt_no=b.receipt_no AND a.car_out_flag = 'Y' AND b.date_time_out BETWEEN '${from_date}' AND '${to_date}' AND a.customer_id = '${userData.customer_id}' ${user_whr_out} ${value.intype ? `AND a.intype = '${value.intype}'` : ""}`,
        null
      ),
      db_Select(
        "COUNT(*) as total_vehicle_in_parking",
        "td_vehicle_in",
        `customer_id = '${userData.customer_id}' AND car_out_flag = 'N' AND date_time_in BETWEEN '${from_date}' AND '${to_date}' ${intype_whr}`,
        null
      ),
    ]);

    const total_car_in =
      car_in_res && car_in_res.msg && car_in_res.msg.length > 0
        ? Number(car_in_res.msg[0].total_car_in) || 0
        : 0;

    const total_car_out =
      car_out_res && car_out_res.msg && car_out_res.msg.length > 0
        ? Number(car_out_res.msg[0].total_car_out) || 0
        : (data && data.msg ? data.msg.length : 0);

    // 3) Total collection on that time and user from paid_amt from td_receipt table
    let total_collection = 0;
    if (data && data.msg && Array.isArray(data.msg)) {
      total_collection = data.msg.reduce(
        (acc, row) => acc + (Number(row.paid_amt) || 0),
        0
      );
    }
    total_collection = Number(total_collection.toFixed(2));

    // 4) Total vehicle in parking
    const total_vehicle_in_parking =
      parking_res && parking_res.msg && parking_res.msg.length > 0
        ? Number(parking_res.msg[0].total_vehicle_in_parking) || 0
        : 0;

    // 5) Total vehicle = total_car_out + total_vehicle_in_parking
    // const total_vehicle = total_car_out + total_vehicle_in_parking;

    const finalData = {
      suc: data && data.suc !== undefined ? data.suc : 1,
      msg: data && data.msg ? data.msg : [],
      summary_data: [
        {
          total_car_in: total_car_in,
          total_car_out: total_car_out,
          total_collection: total_collection,
          total_vehicle_in_parking: total_vehicle_in_parking,
          // vehicle_in_parking: total_vehicle_in_parking,
          // total_vehicle: total_vehicle,
        },
      ],
      sql: data && data.sql ? data.sql : "",
    };

    res.json(sendOkResponce(finalData, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const shift_wise = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    const select = `a.shift_name, (SELECT COUNT(*) FROM td_vehicle_in AS b, td_receipt AS e WHERE e.sl_no = b.vehicle_in_id AND date (b.date_time_in) >= '${value.from_date}' AND date(b.date_time_in) <= '${value.to_date}' AND time(b.date_time_in) >= a.f_time AND time(b.date_time_in) <= a.t_time) AS quantity, (SELECT SUM(f.paid_amt) FROM td_vehicle_in AS c, td_receipt AS f WHERE f.sl_no = c.vehicle_in_id AND f.trans_flag = 'P' AND date(c.date_time_in) >= '${value.from_date}' AND date(c.date_time_in) <= '${value.to_date}' AND time(c.date_time_in) >= a.f_time AND time(c.date_time_in) <= a.t_time) AS totalAmount, (SELECT SUM(g.advance_amt) FROM td_vehicle_in AS d, td_receipt AS g WHERE g.sl_no = d.vehicle_in_id AND g.trans_flag = 'A' AND date(d.date_time_in) >= '${value.from_date}' AND date(d.date_time_in) <= '${value.to_date}' AND time(d.date_time_in) >= a.f_time AND time(d.date_time_in) <= a.t_time) AS TotalAdvance , h.operator_name,h.user_id`,
      tablename = `md_shift AS a, md_operator AS h, td_receipt AS i`,
      where = `h.customer_id=a.customer_id AND h.customer_id='${userData.customer_id}' AND i.user_id = '${value.customerUserName}'`;
    var data = await db_Select(select, tablename, where, null);
    console.log(data, "lalalalalalalal");
    res.json(sendOkResponce(data, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

// const operator_wise = async (req, res) => {
//     try {
//         const schema = Joi.object({
//             customerUserName: Joi.optional(),
//             from_date: Joi.string().required(),
//             to_date: Joi.string().required()
//         });
//         const { error, value } = schema.validate(req.body, { abortEarly: false });
//         if (error) {
//             const errors = {};
//             error.details.forEach(detail => {
//                 errors[detail.context.key] = detail.message;
//             });
//             return res.json(sendErrorResponce(null, errors));
//         }

//         const userData = req.user;

//         var select = `b.device_id mc_srl_no_out, d.vehicle_name vehicleType, COUNT(b.receipt_no) tot_vehi, SUM(c.paid_amt) tot_amt, SUM(c.advance_amt) as adv_amt, c.pay_mode, f.operator_name opratorName`,
//             table_name = 'td_vehicle_in a, td_vehicle_out b, td_receipt c, md_vehicle d, md_user e, md_operator f',
//             // whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND DATE(b.date_time_out) BETWEEN '${value.from_date}' AND '${value.to_date}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`,
//             // whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND b.date_time_out BETWEEN '${dateFormat(new Date(value.from_date), "yyyy-mm-dd HH:MM:ss")}' AND '${dateFormat(new Date(value.to_date), "yyyy-mm-dd HH:MM:ss")}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`,
//             whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND DATE(b.date_time_out) BETWEEN '${value.from_date}' AND '${value.to_date}' AND a.customer_id = '${userData.customer_id}' AND b.user_id = '${value.customerUserName}'`,
//             order = 'GROUP BY b.user_id, d.vehicle_name';
//         var data = await db_Select(select, table_name, whr, order)

//         // select adv_amt

//         // const tablename=`td_vehicle_in a,td_receipt b,md_vehicle c, md_user d, md_operator e `,
//         // where=`b.vehicle_in_id=a.vehicle_in_id AND c.vehicle_id=a.vehicle_id AND d.id=a.user_id_in AND e.user_id=d.user_id AND a.customer_id=${userData.customer_id} AND date(a.created_at) BETWEEN '${value.from_date}' AND '${value.to_date}' `,
//         // orderby=`GROUP BY e.user_id_in`;
//         // var data=await db_Select('a.*,SUM(b.paid_amt) AS paid_amt,c.*,e.*',tablename,where,orderby)
//         // console.log(data)
//         res.json(sendOkResponce(data, null));
//     } catch (err) {
//         res.json(sendErrorResponce(err));
//     }
// }

const operator_wise = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      intype: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    const from_date = convertUTCToIST(value.from_date);
    const to_date = convertUTCToIST(value.to_date);
    var select = `a.device_id mc_srl_no_out,e.operator_name opratorName,g.vehicle_name vehicleType,COUNT(a.receipt_no) tot_vehi,SUM(b.paid_amt) tot_amt,SUM(b.advance_amt) AS adv_amt`,
      table_name =
        "td_vehicle_out a,td_receipt b,md_user d,md_operator e,td_vehicle_in f,md_vehicle g",
      whr = `a.receipt_no = b.receipt_no
                   AND a.user_id    = d.id
                   AND d.user_id    = e.user_id
                   AND a.receipt_no = f.receipt_no
                   AND f.vehicle_id = g.vehicle_id
                   AND f.intype = '${value.intype}'
                   AND a.date_time_out BETWEEN '${from_date}' AND '${to_date}' 
                   AND a.user_id = '${value.customerUserName}'`,
      order = "GROUP BY a.device_id,e.operator_name,g.vehicle_name";
    var data = await db_Select(select, table_name, whr, order);

    if (data && data.msg) {
      data.msg = data.msg.map((row) => ({
        ...row,
        tot_amt: Number(row.tot_amt),
        adv_amt: Number(row.adv_amt),
      }));
    }
    res.json(sendOkResponce(data, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const unbilled_report = async (req, res) => {
  try {
    const schema = Joi.object({
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    const tablename = `td_vehicle_in a,td_receipt b`,
      where = `b.vehicle_in_id=a.vehicle_in_id AND a.customer_id=${userData.customer_id} AND a.device_id='${userData.device_id}' AND a.user_id_in=${userData.id}  AND date(a.created_at) BETWEEN '${value.from_date}' AND '${value.to_date}'`;
    var data = await db_Select("a.*,b.*", tablename, where, null);
    console.log(data);
    res.json(sendOkResponce(data, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const shift_wise_report = async (req, res) => {
  try {
    var custId = req.user.customer_id,
      userType = req.user.user_type;

    var data = req.body;
    console.log(data, "Shift");
    let shift_time = await db_Select(
      "f_time, t_time",
      "md_shift",
      `shift_id=${data.shift_id}`,
      null,
    );
    let ftime = shift_time.msg[0].f_time;
    let ttime = shift_time.msg[0].t_time;
    console.log(shift_time.msg[0], "shift_time.msg[0]");
    // console.log(whr, "------------shift where");
    var select = `b.device_id mc_srl_no_out, d.vehicle_name vehicleType, COUNT(b.receipt_no) tot_vehi, SUM(c.paid_amt) tot_amt, SUM(c.advance_amt) advance_amt, c.pay_mode, f.operator_name opratorName`,
      table_name =
        "td_vehicle_in a, td_vehicle_out b, td_receipt c, md_vehicle d, md_user e, md_operator f",
      whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND a.intype = '${data.intype}' AND DATE(b.date_time_out) BETWEEN '${data.frm_dt}' AND '${data.to_dt}' AND TIME(b.date_time_out) BETWEEN '${ftime}' AND '${ttime}' AND a.customer_id = '${custId}'`,
      order =
        "GROUP BY a.user_id_in,b.device_id,d.vehicle_name,c.pay_mode, f.operator_name";

    var res_dt = await db_Select(select, table_name, whr, order);
    // res.send(res_dt)

    if (res_dt && res_dt.msg) {
      res_dt.msg = res_dt.msg.map((row) => ({
        ...row,
        tot_amt: Number(row.tot_amt),
        advance_amt: Number(row.advance_amt),
      }));
    }

    res.json(sendOkResponce(res_dt, null));
  } catch (e) {
    res.json(sendErrorResponce(e));
  }
};

const monthly_subscription_report = async (req, res) => {
  try {
    var custId = req.user.customer_id;
    var user_id_in = req.user.id;
    var data = req.body;
    var select =
      "receipt_no,vehicle_no,start_date,end_date,paid_amt,cgst,sgst,igst";
    var table_name = "td_vehicle_subscription";
    var whr = `DATE(created_at) >= '${data.from_date}' AND DATE(created_at) <= '${data.to_date}' AND status = 'A' AND customer_id = '${custId}' AND user_id_in = '${user_id_in}'`;

    var order = "";

    var res_dt = await db_Select(select, table_name, whr, order);

    if (res_dt && res_dt.msg) {
      res_dt.msg = res_dt.msg.map((row) => ({
        ...row,
        // ,tot_amt: Number(row.paid_amt),
      }));
    }

    res.json(sendOkResponce(res_dt, null));
  } catch (e) {
    res.json(sendErrorResponce(e));
  }
};
const monthly_subsc_expiry_report = async (req, res) => {
  try {
    const schema = Joi.object({
      exp_type: Joi.string().required(),
    });

    const { error, value } = schema.validate(req.body, { abortEarly: false });
    console.log("ERRRRRRRRRRRRRRRRRR");
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    var custId = req.user.customer_id;
    var user_id_in = req.user.id;
    var data = req.body;
    var select = "receipt_no,vehicle_no,start_date,end_date,paid_amt";
    var table_name = "td_vehicle_subscription";

    if (value.exp_type == "1") {
      var whr = `end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY) AND customer_id = '${custId}' AND user_id_in = '${user_id_in}'`;
    } else {
      var whr = `end_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) AND customer_id = '${custId}' AND user_id_in = '${user_id_in}' AND STATUS ='E' `;
    }

    var order = "order by end_date ASC";
    var res_dt = await db_Select(select, table_name, whr, order);

    if (res_dt && res_dt.msg) {
      res_dt.msg = res_dt.msg.map((row) => ({
        ...row,
      }));
    }

    res.json(sendOkResponce(res_dt, null));
  } catch (e) {
    res.json(sendErrorResponce(e));
  }
};

module.exports = {
  vehicle_wise,
  shift_wise,
  detail_report,
  operator_wise,
  unbilled_report,
  unbilled,
  dashboard,
  shift_wise_report,
  monthly_subscription_report,
  monthly_subsc_expiry_report,
};
