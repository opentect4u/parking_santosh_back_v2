const Joi = require("joi");
const dateFormat = require("dateformat");
const {
  sendOkResponce,
  sendErrorResponce,
} = require("../../../utils/ResponceAssets");
const { db_Select } = require("../../../model/Master.model");
// const { vehicle_in, insert_receipt, insert_vehicle_outpass, update_car_in_flag, insert_advance_receipt_update, outpass_advance_receipt_update } = require("../../../module/car_in_out_receipt");
const {
  vehicle_in,
  vehicle_in_monthly,
  vehicle_subscription_in,
  insert_receipt,
  insert_vehicle_outpass,
  update_car_in_flag,
  insert_advance_receipt_update,
  outpass_advance_receipt_update,
} = require("../../../module/V12/car_in_out_receipt");

// const car_in = async (req, res) => {
//   try {
//     const schema = Joi.object({
//       vehicle_id: Joi.required(),
//       vehicle_no: Joi.string().required(),
//       base_amt: Joi.required(),
//       cgst: Joi.required(),
//       sgst: Joi.required(),
//       igst: Joi.required(),
//       paid_amt: Joi.required(),
//       gst_flag: Joi.string().valid("Y", "N").required(),
//     });
//     const { error, value } = schema.validate(req.body, { abortEarly: false });

//     if (error) {
//       const errors = {};
//       error.details.forEach((detail) => {
//         errors[detail.context.key] = detail.message;
//       });
//       return res.json(sendErrorResponce(null, errors));
//     }

//     const userData = req.user;

//     let device_id = userData.device_id;
//     let customer_id = userData.customer_id;
//     let user_id = userData.id;
//     let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");
//     let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
//     const md_setting = await db_Select("*", "md_setting", where, null);
//     // console.log("-------------------", md_setting);
//     if (md_setting.msg.length != 0) {
//       let md_setting_data = md_setting.msg[0];
//       let receipt_number = 1;

//       const check_payment = await db_Select(
//         "b.*,a.paid_amt",
//         "td_vehicle_in b LEFT JOIN td_receipt a ON b.receipt_no = a.receipt_no",
//         `b.vehicle_no = '${value.vehicle_no}'`,
//         `ORDER BY b.receipt_no DESC LIMIT 1`,
//       );
//       console.log("check_payment", check_payment);
//       if (
//         check_payment.msg.length > 0 &&
//         check_payment.msg[0].paid_amt == null
//       ) {
//         return res.json({
//           status: false,
//           message: `Vehicle No. ${value.vehicle_no} has an unpaid parking receipt. Please clear the previous payment before allowing a new Vehicle In.`,
//           data: check_payment.msg[0],
//         });
//       }
//       if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
//         console.log("🚗 Device Mode:", md_setting_data.dev_mod);
//         let td_vehicle_in = await vehicle_in(
//           userData,
//           value.vehicle_id,
//           value.vehicle_no,
//           md_setting_data.dev_mod,
//           md_setting_data.parking_entry_type,
//         );

//         console.log(td_vehicle_in.receipt_number, "***********");
//         if (md_setting_data.adv_pay == "Y") {
//           let receipt = await insert_advance_receipt_update(
//             userData,
//             td_vehicle_in.receipt_number,
//             0,
//             value.base_amt,
//             value.cgst,
//             value.sgst,
//             value.igst,
//             value.paid_amt,
//             value.gst_flag,
//             "A",
//           );
//         }

//         if (td_vehicle_in.td_vehicle_in.suc == 1) {
//           res.json(sendOkResponce({ td_vehicle_in, receipt_number }, null));
//         } else {
//           res.json(sendErrorResponce(null, { message: td_vehicle_in }));
//         }
//       }
//     } else {
//       return res.json(
//         sendErrorResponce(null, { message: "Please set general setting" }),
//       );
//     }
//   } catch (error) {
//     res.json(sendErrorResponce(error));
//   }
// };

const car_in = async (req, res) => {
  try {
    const schema = Joi.object({
      vehicle_id: Joi.required(),
      vehicle_no: Joi.string().required(),
      base_amt: Joi.required(),
      cgst: Joi.required(),
      sgst: Joi.required(),
      igst: Joi.required(),
      paid_amt: Joi.required(),
      gst_flag: Joi.string().valid("Y", "N").required(),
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

    let device_id = userData.device_id;
    let customer_id = userData.customer_id;
    let user_id = userData.id;
    let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");
    let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
    const md_setting = await db_Select("*", "md_setting", where, null);
    // console.log("-------------------", md_setting);
    if (md_setting.msg.length != 0) {
      let md_setting_data = md_setting.msg[0];
      let receipt_number = 1;

      const check_payment = await db_Select(
        "b.*,a.paid_amt",
        "td_vehicle_in b LEFT JOIN td_receipt a ON b.receipt_no = a.receipt_no",
        `b.customer_id = ${customer_id} AND b.vehicle_no = '${value.vehicle_no}' AND b.intype = 'R'`,
        `ORDER BY b.receipt_no DESC LIMIT 1`,
      );
      console.log("check_payment", check_payment);
      if (
        check_payment.msg.length > 0 &&
        check_payment.msg[0].paid_amt == null
      ) {
        return res.json({
          status: false,
          message: `Vehicle No. ${value.vehicle_no} has an unpaid parking receipt. Please clear the previous payment before allowing a new Vehicle In.`,
          data: check_payment.msg[0],
        });
      }
      if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
        console.log("🚗 Device Mode:", md_setting_data.dev_mod);
        let td_vehicle_in = await vehicle_in(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          md_setting_data.dev_mod,
          md_setting_data.parking_entry_type,
        );

        console.log(td_vehicle_in.receipt_number, "***********");
        if (md_setting_data.adv_pay == "Y") {
          let receipt = await insert_advance_receipt_update(
            userData,
            td_vehicle_in.receipt_number,
            0,
            value.base_amt,
            value.cgst,
            value.sgst,
            value.igst,
            value.paid_amt,
            value.gst_flag,
            "A",
          );
        }

        if (td_vehicle_in.td_vehicle_in.suc == 1) {
          res.json(sendOkResponce({ td_vehicle_in, receipt_number }, null));
        } else {
          res.json(sendErrorResponce(null, { message: td_vehicle_in }));
        }
      }
    } else {
      return res.json(
        sendErrorResponce(null, { message: "Please set general setting" }),
      );
    }
  } catch (error) {
    res.json(sendErrorResponce(error));
  }
};

// const car_subscription = async (req, res) => {
//   try {
//     const schema = Joi.object({
//       vehicle_id: Joi.required(),
//       vehicle_no: Joi.string().required(),
//       mst_id: Joi.required(),
//       no_of_days: Joi.required(),
//       base_amt: Joi.required(),
//       cgst: Joi.required(),
//       sgst: Joi.required(),
//       igst: Joi.required(),
//       paid_amt: Joi.required(),
//       paymode: Joi.required(),
//       gst_flag: Joi.string().valid("Y", "N").required(),
//     });
//     const { error, value } = schema.validate(req.body, { abortEarly: false });

//     if (error) {
//       const errors = {};
//       error.details.forEach((detail) => {
//         errors[detail.context.key] = detail.message;
//       });
//       return res.json(sendErrorResponce(null, errors));
//     }

//     const userData = req.user;
//     let device_id = userData.device_id;
//     let customer_id = userData.customer_id;
//     let user_id = userData.id;
//     let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");
//     let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
//     const md_setting = await db_Select("*", "md_setting", where, null);

//     if (md_setting.msg.length != 0) {
//       let md_setting_data = md_setting.msg[0];
//       let receipt_number = 1;

//       if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
//         console.log("🚗 Device Mode:", md_setting_data.dev_mod);
//         let td_vehicle_in = await vehicle_subscription_in(
//           userData,
//           value.vehicle_id,
//           value.vehicle_no,
//           value.mst_id,
//           value.no_of_days,
//           value.base_amt,
//           value.cgst,
//           value.sgst,
//           value.igst,
//           value.paid_amt,
//           value.paymode,
//           md_setting_data.dev_mod,
//           md_setting_data.parking_entry_type,
//         );

//         if (td_vehicle_in.td_vehicle_in.suc == 1) {
//           const data = td_vehicle_in.result_data;
//           const status = td_vehicle_in.td_vehicle_in.suc;
//           const msg = td_vehicle_in.td_vehicle_in.msg;

//           //res.json(sendOkResponce({ status, msg, data }, null));
//           res.json({
//             status,
//             msg,
//             data,
//           });
//         } else {
//           res.json(sendErrorResponce(null, { message: td_vehicle_in }));
//         }
//       }
//     } else {
//       return res.json(
//         sendErrorResponce(null, { message: "Please set general setting" }),
//       );
//     }
//   } catch (error) {
//     res.json(sendErrorResponce(error));
//   }
// };

// const monthly_car_in = async (req, res) => {
//   try {
//     const schema = Joi.object({
//       vehicle_id: Joi.required(),
//       vehicle_no: Joi.string().required(),
//       base_amt: Joi.required(),
//       cgst: Joi.required(),
//       sgst: Joi.required(),
//       igst: Joi.required(),
//       paid_amt: Joi.required(),
//       gst_flag: Joi.string().valid("Y", "N").required(),
//     });

//     const { error, value } = schema.validate(req.body, { abortEarly: false });
//     console.log("check_monthly---------", error);
//     if (error) {
//       const errors = {};
//       error.details.forEach((detail) => {
//         errors[detail.context.key] = detail.message;
//       });
//       return res.json(sendErrorResponce(null, errors));
//     }

//     const userData = req.user;
//     // console.log("-------------------", userData);
//     let device_id = userData.device_id;
//     let customer_id = userData.customer_id;
//     let user_id = userData.id;
//     let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");
//     let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
//     const md_setting = await db_Select("*", "md_setting", where, null);
//     let subs_where = `vehicle_no = '${value.vehicle_no}' AND STATUS = 'A' AND end_date >= CURDATE()`;
//     const subscription_dtls = await db_Select(
//       "receipt_no,no_of_days,start_date, end_date,DATEDIFF(end_date, CURDATE()) AS remaining_days",
//       "td_vehicle_subscription",
//       subs_where,
//       null,
//     );
//     var monthly_bill_receipt = "";
//     var subscription_end_date = "";
//     var remaining_days = "";
//     if (subscription_dtls.msg.length == 0) {
//       return res.json({
//         status: false,
//         msg: "subscription Over",
//         data: subscription_dtls.msg[0],
//       });
//     } else {
//       monthly_bill_receipt = subscription_dtls.msg[0].receipt_no;
//       var subscription_end_date = subscription_dtls.msg[0].end_date;
//       var remaining_days = subscription_dtls.msg[0].remaining_days;
//     }

//     if (md_setting.msg.length != 0) {
//       let md_setting_data = md_setting.msg[0];
//       let receipt_number = 1;

//       if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
//         console.log("🚗 Device Mode:", md_setting_data.dev_mod);

//         let td_vehicle_in = await vehicle_in_monthly(
//           userData,
//           value.vehicle_id,
//           value.vehicle_no,
//           monthly_bill_receipt,
//           subscription_end_date,
//           md_setting_data.dev_mod,
//           md_setting_data.parking_entry_type,
//         );

//         console.log(td_vehicle_in.receipt_number, "***********");
//         if (md_setting_data.adv_pay == "Y") {
//           let receipt = await insert_advance_receipt_update(
//             userData,
//             td_vehicle_in.receipt_number,
//             0,
//             0,
//             0,
//             0,
//             0,
//             0,
//             value.gst_flag,
//             "A",
//           );
//         }

//         if (td_vehicle_in.td_vehicle_in.suc == 1) {
//           res.json(
//             sendOkResponce(
//               { td_vehicle_in, receipt_number, remaining_days },
//               null,
//             ),
//           );
//         } else {
//           res.json(sendErrorResponce(null, { message: td_vehicle_in }));
//         }
//       }
//     } else {
//       return res.json(
//         sendErrorResponce(null, { message: "Please set general setting" }),
//       );
//     }
//   } catch (error) {
//     res.json(sendErrorResponce(error));
//   }
// };


const car_subscription = async (req, res) => {
  try {
    const schema = Joi.object({
      vehicle_id: Joi.required(),
      vehicle_no: Joi.string().required(),
      mst_id: Joi.required(),
      no_of_days: Joi.required(),
      base_amt: Joi.required(),
      cgst: Joi.required(),
      sgst: Joi.required(),
      igst: Joi.required(),
      paid_amt: Joi.required(),
      paymode: Joi.required(),
      gst_flag: Joi.string().valid("Y", "N").required(),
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
    let device_id = userData.device_id;
    let customer_id = userData.customer_id;
    let user_id = userData.id;
    let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");

    let check_subs_where = `customer_id=${customer_id} AND vehicle_no='${value.vehicle_no}' AND end_date >= CURDATE()`;
    const check_subscription = await db_Select(
      "end_date",
      "td_vehicle_subscription",
      check_subs_where,
      "ORDER BY end_date DESC LIMIT 1"
    );

    if (check_subscription.msg && check_subscription.msg.length > 0) {
      let max_end_date = check_subscription.msg[0].end_date;
      return res.json({
        status: false,
        msg: `Your subscription for vehicle ${value.vehicle_no} is currently active until ${dateFormat(max_end_date, "dd.mm.yyyy")}.`,
        data: []
      });
    }

    let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
    const md_setting = await db_Select("*", "md_setting", where, null);

    if (md_setting.msg.length != 0) {
      let md_setting_data = md_setting.msg[0];
      let receipt_number = 1;

      if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
        console.log("🚗 Device Mode:", md_setting_data.dev_mod);
        let td_vehicle_in = await vehicle_subscription_in(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          value.mst_id,
          value.no_of_days,
          value.base_amt,
          value.cgst,
          value.sgst,
          value.igst,
          value.paid_amt,
          value.paymode,
          md_setting_data.dev_mod,
          md_setting_data.parking_entry_type,
        );

        if (td_vehicle_in.td_vehicle_in.suc == 1) {
          const data = td_vehicle_in.result_data;
          const status = td_vehicle_in.td_vehicle_in.suc;
          const msg = td_vehicle_in.td_vehicle_in.msg;

          //res.json(sendOkResponce({ status, msg, data }, null));
          res.json({
            status,
            msg,
            data,
          });
        } else {
          res.json(sendErrorResponce(null, { message: td_vehicle_in }));
        }
      }
    } else {
      return res.json(
        sendErrorResponce(null, { message: "Please set general setting" }),
      );
    }
  } catch (error) {
    res.json(sendErrorResponce(error));
  }
};

const monthly_car_in = async (req, res) => {
  try {
    const schema = Joi.object({
      vehicle_id: Joi.required(),
      vehicle_no: Joi.string().required(),
      base_amt: Joi.required(),
      cgst: Joi.required(),
      sgst: Joi.required(),
      igst: Joi.required(),
      paid_amt: Joi.required(),
      gst_flag: Joi.string().valid("Y", "N").required(),
    });

    const { error, value } = schema.validate(req.body, { abortEarly: false });
    console.log("check_monthly---------", error);
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    // console.log("-------------------", userData);
    let device_id = userData.device_id;
    let customer_id = userData.customer_id;
    let user_id = userData.id;
    let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");

    const check_already_in = await db_Select(
      "a.*",
      "td_vehicle_in a LEFT JOIN td_vehicle_out c ON a.receipt_no = c.receipt_no",
      `a.vehicle_no = '${value.vehicle_no}' AND a.customer_id = ${customer_id}  AND a.intype = 'M' AND c.receipt_no IS NULL`,
      `LIMIT 1`
    );

    if (check_already_in.msg && check_already_in.msg.length > 0) {
      return res.json({
        status: false,
        msg: `Vehicle No. ${value.vehicle_no} is currently checked in. A new entry cannot be created until the vehicle is checked out.`,
        data: check_already_in.msg[0],
      });
    }

    let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
    const md_setting = await db_Select("*", "md_setting", where, null);
    let subs_where = `vehicle_no = '${value.vehicle_no}' AND STATUS = 'A' AND end_date >= CURDATE()`;
    const subscription_dtls = await db_Select(
      "receipt_no,no_of_days,start_date, end_date,DATEDIFF(end_date, CURDATE()) AS remaining_days",
      "td_vehicle_subscription",
      subs_where,
      null,
    );
    var monthly_bill_receipt = "";
    var subscription_end_date = "";
    var remaining_days = "";
    if (subscription_dtls.msg.length == 0) {
      return res.json({
        status: false,
        msg: "subscription Over",
        data: "",
      });
    } else {
      monthly_bill_receipt = subscription_dtls.msg[0].receipt_no;
      var subscription_end_date = subscription_dtls.msg[0].end_date;
      var remaining_days = subscription_dtls.msg[0].remaining_days;
    }

    if (md_setting.msg.length != 0) {
      let md_setting_data = md_setting.msg[0];
      let receipt_number = 1;

      if (md_setting_data.dev_mod == "D" || md_setting_data.dev_mod == "R") {
        console.log("🚗 Device Mode:", md_setting_data.dev_mod);

        let td_vehicle_in = await vehicle_in_monthly(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          monthly_bill_receipt,
          subscription_end_date,
          md_setting_data.dev_mod,
          md_setting_data.parking_entry_type,
        );

        console.log(td_vehicle_in.receipt_number, "***********");
        if (md_setting_data.adv_pay == "Y") {
          let receipt = await insert_advance_receipt_update(
            userData,
            td_vehicle_in.receipt_number,
            0,
            0,
            0,
            0,
            0,
            0,
            value.gst_flag,
            "A",
          );
        }

        if (td_vehicle_in.td_vehicle_in.suc == 1) {
          res.json(
            sendOkResponce(
              { td_vehicle_in, receipt_number, remaining_days },
              null,
            ),
          );
        } else {
          res.json(sendErrorResponce(null, { message: td_vehicle_in }));
        }
      }
    } else {
      return res.json(
        sendErrorResponce(null, { message: "Please set general setting" }),
      );
    }
  } catch (error) {
    res.json(sendErrorResponce(error));
  }
};

const car_in_fixed = async (req, res) => {
  try {
    console.log("fixed Mode");
    const schema = Joi.object({
      vehicle_id: Joi.required(),
      vehicle_no: Joi.string().required(),
      base_amt: Joi.required(),
      cgst: Joi.required(),
      sgst: Joi.required(),
      paid_amt: Joi.required(),
      gst_flag: Joi.string().valid("Y", "N").required(),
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
    let device_id = userData.device_id;
    let customer_id = userData.customer_id;
    let user_id = userData.id;
    let datetime = dateFormat(new Date(), "yyyy-mm-dd HH:MM:ss");
    let where = `customer_id=${customer_id} AND app_id='${device_id}'`;
    const md_setting = await db_Select("*", "md_setting", where, null);
    // console.log(md_setting)
    if (md_setting.msg.length != 0) {
      let md_setting_data = md_setting.msg[0];
      let receipt_number = 1;
      if (md_setting_data.dev_mod == "F") {
        let td_vehicle_in = await vehicle_in(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          md_setting_data.dev_mod,
          md_setting_data.parking_entry_type,
        );
        console.log(td_vehicle_in);
        if (td_vehicle_in.td_vehicle_in.suc == 1) {
          let receipt_insert = await insert_receipt(
            userData,
            td_vehicle_in.receipt_number,
            value.base_amt,
            value.cgst,
            value.sgst,
            value.paid_amt,
            value.gst_flag,
            "P",
          );
          if (receipt_insert.suc == 1) {
            let vehicle_outpass = await insert_vehicle_outpass(
              userData,
              device_id,
              datetime,
              td_vehicle_in.receipt_number,
            );
            if (vehicle_outpass.suc == 1) {
              await update_car_in_flag(
                userData,
                value.vehicle_id,
                value.vehicle_no,
                td_vehicle_in.receipt_number,
              );
              res.json(
                sendOkResponce(
                  {
                    td_vehicle_in,
                    receipt_insert,
                    td_vehicle_in,
                    receipt_number: td_vehicle_in.receipt_number,
                    vehicle_outpass: vehicle_outpass,
                  },
                  null,
                ),
              );
            } else {
              res.json(
                sendErrorResponce(null, { message: "Not insert outpass" }),
              );
            }
          } else {
            res.json(sendErrorResponce(null, { message: "Not Inserted" }));
          }
        } else {
          res.json(sendErrorResponce(null, { message: "Not Inserted" }));
        }
      }
    } else {
      res.json(
        sendErrorResponce(null, { message: "Please set general setting" }),
      );
    }
  } catch (error) {
    res.json(sendErrorResponce(error));
  }
};

const search_car = async (req, res) => {
  const schema = Joi.object({
    vehicle_number: Joi.required(),
    intype: Joi.required(),
  });
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  //console.log(value, "value");
  //console.log("Lokesh", "Lokesh Test");

  if (error) {
    vehicle_number;
    const errors = {};
    error.details.forEach((detail) => {
      errors[detail.context.key] = detail.message;
    });
    return res.json(sendErrorResponce(null, errors));
  }
  console.log("🔍 Searching vehicle number:", value.vehicle_number);
  const userData = req.user;
  //console.log(userData);
  let dev_mod = userData.dev_mod;
  let searchResult;
  if (dev_mod == "D" || dev_mod == "B") {
    if (value.intype == "M") {
      let where = `a.vehicle_id = b.vehicle_id AND a.vehicle_no=c.vehicle_no AND a.customer_id = b.customer_id AND a.customer_id=${userData.customer_id} AND a.car_out_flag='N' AND a.intype='${value.intype}' AND (a.vehicle_no LIKE '%${value.vehicle_number}%' OR a.receipt_no LIKE '%${value.vehicle_number}')`;
      searchResult = await db_Select(
        "a.*,b.vehicle_name,DATEDIFF(c.end_date, CURDATE()) AS remaining_days,c.end_date",
        "td_vehicle_in a, md_vehicle b, td_vehicle_subscription c",
        where,
        `ORDER BY a.date_time_in DESC`,
      );
    } else {
      let where = `a.vehicle_id = b.vehicle_id AND a.customer_id = b.customer_id AND a.customer_id=${userData.customer_id} AND a.car_out_flag='N' AND a.intype='${value.intype}' AND (a.vehicle_no LIKE '%${value.vehicle_number}%' OR a.receipt_no LIKE '%${value.vehicle_number}')`;
      searchResult = await db_Select(
        "a.*,b.vehicle_name",
        "td_vehicle_in a, md_vehicle b",
        where,
        `ORDER BY a.date_time_in DESC`,
      );
    }
    res.json(sendOkResponce(searchResult, null));
    // console.log("Before response");
    // console.log(searchResult);

    // return res.json(searchResult);
  } else {
    res.json(sendErrorResponce("Car not Found", null));
  }
};

const search_car_scan = async (req, res) => {
  const schema = Joi.object({
    vehicle_number: Joi.required(),
    intype: Joi.required(),
  });
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  console.log(value, "value scan");

  if (error) {
    // vehicle_number;
    const errors = {};
    error.details.forEach((detail) => {
      errors[detail.context.key] = detail.message;
    });
    return res.json(sendErrorResponce(null, errors));
  }
  // console.log("🔍 Searching vehicle number:", value.vehicle_number);
  const userData = req.user;
  console.log(userData);
  let dev_mod = userData.dev_mod;
  let search_car_scan;
  if (dev_mod == "D" || dev_mod == "B") {
    if (value.intype == "M") {
      let where = `a.vehicle_id = b.vehicle_id AND a.vehicle_no=c.vehicle_no AND a.customer_id = b.customer_id AND a.customer_id=${userData.customer_id} AND a.car_out_flag='N' AND a.intype='${value.intype}' AND a.receipt_no = '${value.vehicle_number}'`;
      search_car_scan = await db_Select(
        "a.*,b.vehicle_name,DATEDIFF(c.end_date, CURDATE()) AS remaining_days,c.end_date",
        "td_vehicle_in a, md_vehicle b, td_vehicle_subscription c",
        where,
        `ORDER BY a.date_time_in DESC`,
      );
    } else {
      let where = `a.vehicle_id = b.vehicle_id AND a.customer_id = b.customer_id AND a.customer_id=${userData.customer_id} AND a.car_out_flag='N' AND a.intype='${value.intype}' AND a.receipt_no = '${value.vehicle_number}'`;
      search_car_scan = await db_Select(
        "a.*,b.vehicle_name",
        "td_vehicle_in a, md_vehicle b",
        where,
        `ORDER BY a.date_time_in DESC`,
      );
    }

    //console.log(search_car_scan, "scan");
    res.json(sendOkResponce(search_car_scan, null));
  } else {
    res.json(sendErrorResponce("Car not Found", null));
  }
};

const car_advance_amount = async (req, res) => {
  const schema = Joi.object({
    receipt_no: Joi.required(),
  });
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  if (error) {
    receipt_no;
    const errors = {};
    error.details.forEach((detail) => {
      errors[detail.context.key] = detail.message;
    });
    return res.json(sendErrorResponce(null, errors));
  }
  const userData = req.user;
  console.log(userData);
  let adv_pay = userData.adv_pay;

  // console.log("/////////////////",adv_pay);
  //   var custId = req.session.user.user_data.customer_id;

  if (adv_pay == "Y") {
    let where = `a.receipt_no = b.receipt_no
        AND a.receipt_no = '${value.receipt_no}'
        AND b.customer_id = ${userData.customer_id}`;
    let outpass_car = await db_Select(
      "a.*,b.*",
      "td_receipt a, td_vehicle_in b",
      where,
      null,
    );
    console.log(outpass_car);
    res.json(sendOkResponce(outpass_car, null));
  } else {
    res.json(sendErrorResponce("Car not Found", null));
  }
};

const out_pass = async (req, res) => {
  const schema = Joi.object({
    device_id: Joi.required(),
    date_time_out: Joi.required(),
    receipt_no: Joi.required(),

    base_amt: Joi.required(),
    cgst: Joi.optional(),
    sgst: Joi.optional(),
    igst: Joi.optional(),
    paid_amt: Joi.required(),
    gst_flag: Joi.optional(),

    vehicle_id: Joi.required(),
    vehicle_no: Joi.required(),
    date_time_in: Joi.required(),
    paymode: Joi.required(),
  });
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  console.log(value, "value");

  if (error) {
    const errors = {};
    error.details.forEach((detail) => {
      errors[detail.context.key] = detail.message;
    });
    return res.json(sendErrorResponce(null, errors));
  }
  const userData = req.user;
  console.log(userData, "uttt");
  let adv_pay = userData.adv_pay;

  let date_time_out = dateFormat(value.date_time_out, "yyyy-mm-dd HH:MM:ss");

  let where = `customer_id=${userData.customer_id} AND car_out_flag='N' AND vehicle_no LIKE '%${value.vehicle_no}%'`;
  let search_car = await db_Select("*", "td_vehicle_in", where, null);

  if (search_car.msg.length == 0) {
    return res.json(sendErrorResponce(null, { message: "Car not Found" }));
  } else {
    let vehicle_outpass = await insert_vehicle_outpass(
      userData,
      value.device_id,
      date_time_out,
      value.receipt_no,
    );

    console.log(vehicle_outpass, "vehicle_outpass");

    if (vehicle_outpass.suc == 1) {
      if (adv_pay == "Y") {
        var receipt = await outpass_advance_receipt_update(
          userData,
          value.receipt_no,
          value.base_amt,
          value.cgst,
          value.sgst,
          value.igst,
          value.paid_amt,
          value.gst_flag,
          "A",
          value.paymode,
        );
      } else {
        var receipt = await insert_receipt(
          userData,
          value.receipt_no,
          value.base_amt,
          value.cgst,
          value.sgst,
          value.igst,
          value.paid_amt,
          value.gst_flag,
          "P",
          value.paymode,
        );
      }

      if (receipt.suc == 1) {
        let update_car_in_flag_status = await update_car_in_flag(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          value.receipt_no,
        );
        console.log(update_car_in_flag_status);
        res.json(sendOkResponce({ update_car_in_flag_status }, null));
      } else {
        res.json(sendErrorResponce(null, { message: receipt }));
      }
    } else {
      res.json(sendErrorResponce(null, { message: vehicle_outpass }));
    }
  }
};

const monthly_out_pass = async (req, res) => {
  const schema = Joi.object({
    device_id: Joi.required(),
    date_time_out: Joi.required(),
    receipt_no: Joi.required(),
    base_amt: Joi.required(),
    cgst: Joi.optional(),
    sgst: Joi.optional(),
    igst: Joi.optional(),
    paid_amt: Joi.required(),
    gst_flag: Joi.optional(),
    vehicle_id: Joi.required(),
    vehicle_no: Joi.required(),
    date_time_in: Joi.required(),
    paymode: Joi.required(),
  });
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  console.log(value, "value");

  if (error) {
    const errors = {};
    error.details.forEach((detail) => {
      errors[detail.context.key] = detail.message;
    });
    return res.json(sendErrorResponce(null, errors));
  }
  const userData = req.user;

  let adv_pay = userData.adv_pay;
  let subs_where = `vehicle_no = '${value.vehicle_no}' AND STATUS = 'A' AND end_date >= CURDATE()`;
  const subscription_dtls = await db_Select(
    "receipt_no,no_of_days,start_date, end_date",
    "td_vehicle_subscription",
    subs_where,
    null,
  );
  var monthly_bill_receipt = "";
  var subscription_end_date = "";
  console.log("subscription message", subscription_dtls);
  if (subscription_dtls.msg.length == 0) {
    return res.json({
      status: false,
      msg: "subscription Over",
      data: subscription_dtls.msg[0],
    });
  } else {
    monthly_bill_receipt = subscription_dtls.msg[0].receipt_no;
    var subscription_end_date = subscription_dtls.msg[0].end_date;
  }
  console.log(userData, "uttt");

  let date_time_out = dateFormat(value.date_time_out, "yyyy-mm-dd HH:MM:ss");

  let where = `customer_id=${userData.customer_id} AND car_out_flag='N' AND vehicle_no LIKE '%${value.vehicle_no}%'`;
  let search_car = await db_Select("*", "td_vehicle_in", where, null);

  if (search_car.msg.length == 0) {
    return res.json(sendErrorResponce(null, { message: "Car not Found" }));
  } else {
    let vehicle_outpass = await insert_vehicle_outpass(
      userData,
      value.device_id,
      date_time_out,
      value.receipt_no,
    );

    console.log(vehicle_outpass, "vehicle_outpass");

    if (vehicle_outpass.suc == 1) {
      if (adv_pay == "Y") {
        var receipt = await outpass_advance_receipt_update(
          userData,
          value.receipt_no,
          "0",
          "0",
          "0",
          "0",
          "0",
          value.gst_flag,
          "A",
          value.paymode,
        );
      } else {
        var receipt = await insert_receipt(
          userData,
          value.receipt_no,
          "0",
          "0",
          "0",
          "0",
          "0",
          value.gst_flag,
          "P",
          value.paymode,
        );
      }

      if (receipt.suc == 1) {
        let update_car_in_flag_status = await update_car_in_flag(
          userData,
          value.vehicle_id,
          value.vehicle_no,
          value.receipt_no,
        );

        console.log(update_car_in_flag_status);
        res.json(
          sendOkResponce(
            { update_car_in_flag_status, subscription_end_date },
            null,
          ),
        );
      } else {
        res.json(sendErrorResponce(null, { message: receipt }));
      }
    } else {
      res.json(sendErrorResponce(null, { message: vehicle_outpass }));
    }
  }
};

const car_in_out = async (req, res) => {
  try {
    const schema = Joi.object({
      customerUserName: Joi.optional(),
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      car_flag: Joi.string().required(),
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    console.log(value, 9999);
    if (error) {
      const errors = {};
      error.details.forEach((detail) => {
        errors[detail.context.key] = detail.message;
      });
      return res.json(sendErrorResponce(null, errors));
    }

    const userData = req.user;
    var data = {};
    // console.log(userData,'123');

    if (value.car_flag == "IN") {
      if (userData.adv_pay != "N") {
        var select = `a.receipt_no, a.date_time_in, a.device_id, d.vehicle_name, a.vehicle_no, c.base_amt, c.cgst, c.sgst, c.paid_amt, c.advance_amt, c.pay_mode, f.operator_name`,
          table_name =
            "td_vehicle_in a, td_receipt c, md_vehicle d, md_user e, md_operator f",
          whr = `a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'N' AND DATE(a.date_time_in) BETWEEN '${value.from_date}' AND '${value.to_date}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`,
          order = null;
        data = await db_Select(select, table_name, whr, order);
      } else {
        var select = `a.receipt_no, a.date_time_in, a.device_id, d.vehicle_name, a.vehicle_no, 0 base_amt, 0 cgst, 0 sgst, 0 paid_amt, 0 advance_amt, f.operator_name`,
          table_name =
            "td_vehicle_in a, md_vehicle d, md_user e, md_operator f",
          whr = `a.vehicle_id=d.vehicle_id AND a.user_id_in=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'N' AND DATE(a.date_time_in) BETWEEN '${value.from_date}' AND '${value.to_date}' AND a.customer_id = '${userData.customer_id}' AND a.user_id_in = '${value.customerUserName}'`,
          order = null;
        data = await db_Select(select, table_name, whr, order);
      }
    } else {
      var select = `a.receipt_no, a.date_time_in, a.device_id, d.vehicle_name, a.vehicle_no, b.date_time_out, b.device_id device_id_out, c.base_amt, c.cgst, c.sgst, c.paid_amt, c.advance_amt, c.pay_mode, f.operator_name`,
        table_name =
          "td_vehicle_in a, td_vehicle_out b, td_receipt c, md_vehicle d, md_user e, md_operator f",
        whr = `a.receipt_no=b.receipt_no AND a.receipt_no=c.receipt_no AND a.vehicle_id=d.vehicle_id AND b.user_id=e.id AND e.user_id=f.user_id AND a.car_out_flag = 'Y' AND DATE(b.date_time_out) BETWEEN '${value.from_date}' AND '${value.to_date}' AND a.customer_id = '${userData.customer_id}' AND b.user_id = '${value.customerUserName}'`,
        order = null;
      data = await db_Select(select, table_name, whr, order);
    }
    res.json(sendOkResponce({ data }, null));
  } catch (err) {
    res.json(sendErrorResponce(err));
  }
};

const duplicate_car_subscription = async (req, res) => {
  try {
    const schema = Joi.object({
      from_date: Joi.string().required(),
      to_date: Joi.string().required(),
      user_id: Joi.string().required(),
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
    let customer_id = userData.customer_id;

    let select = `a.customer_id, a.vehicle_id, b.vehicle_name, a.device_id, a.vehicle_no, a.subscription_type, DATE_FORMAT(a.start_date, '%Y-%m-%d') as start_date, DATE_FORMAT(a.end_date, '%Y-%m-%d') as end_date, a.no_of_days, a.base_amt, a.cgst, a.sgst, a.igst, a.paid_amt, a.pay_mode, a.receipt_no as receipt_number, DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') as billing_datetime`;
    let table_name = "td_vehicle_subscription a, md_vehicle b";
    let whr = `a.vehicle_id = b.vehicle_id AND a.customer_id = ${customer_id} AND a.user_id_in = '${value.user_id}' AND DATE(a.created_at) BETWEEN '${value.from_date}' AND '${value.to_date}'`;

    let data = await db_Select(select, table_name, whr, null);
    if (data.suc === 0) {
      return res.json(sendErrorResponce(null, data.msg));
    }

    /*
    let gst_data = await db_Select(
      "cgst, sgst, igst",
      "md_gst",
      `customer_id=${customer_id}`,
      "ORDER BY gst_id DESC LIMIT 1"
    );
    console.log("GST DATA FETCHED:", gst_data);
    if (gst_data.suc === 0) {
      return res.json(sendErrorResponce(null, gst_data.msg));
    }

    let md_cgst = 0, md_sgst = 0, md_igst = 0;
    if (gst_data.msg && Array.isArray(gst_data.msg) && gst_data.msg.length > 0) {
      md_cgst = gst_data.msg[0].cgst || 0;
      md_sgst = gst_data.msg[0].sgst || 0;
      md_igst = gst_data.msg[0].igst || 0;
    }
    */

    if (data.msg && Array.isArray(data.msg) && data.msg.length > 0) {
      /*
      const formattedData = data.msg.map((item) => {
        let gst_flag = "N";
        let cgst_percent = 0;
        let sgst_percent = 0;
        let igst_percent = 0;
        
        if (Number(item.cgst) > 0 || Number(item.sgst) > 0 || Number(item.igst) > 0) {
          gst_flag = "Y";
          cgst_percent = md_cgst;
          sgst_percent = md_sgst;
          igst_percent = md_igst;
        }
        return {
          ...item,
          gst_flag: gst_flag,
          cgst_percent: cgst_percent,
          sgst_percent: sgst_percent,
          igst_percent: igst_percent,
        };
      });
      res.json(sendOkResponce(formattedData, null));
      */
      res.json(sendOkResponce(data.msg, null));
    } else {
      res.json(sendErrorResponce("Subscription not found", null));
    }
  } catch (err) {
    console.error("duplicate_car_subscription error: ", err);
    res.json(sendErrorResponce(err));
  }
};

module.exports = {
  car_in,
  car_subscription,
  monthly_car_in,
  search_car,
  out_pass,
  monthly_out_pass,
  car_in_fixed,
  car_advance_amount,
  car_in_out,
  search_car_scan,
  duplicate_car_subscription,
};
