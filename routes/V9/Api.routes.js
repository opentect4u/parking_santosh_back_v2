const express = require("express");

const {
  register,
  login,
  test,
  change_password,
  check_report_password,
  logout,
} = require("../../controller/api/V9/Auth.controller");
const { checkedToken } = require("../../middleware/ApiAuthChecked.middleware");
const { vehicle_list } = require("../../controller/api/V9/Vehicle.controller");
const {
  general_settings,
  receipt_setting,
  rate_dtls_list,
  rate_dtls_list_monthly,
  gst_list,
  fixed_rate_dtls_list,
  my_shift,
} = require("../../controller/api/V9/Master.controller");
const {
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
} = require("../../controller/api/V9/CarInCarOut.controller");
const {
  vehicle_wise,
  detail_report,
  shift_wise,
  operator_wise,
  unbilled,
  dashboard,
  shift_wise_report,
  monthly_subscription_report,
  monthly_subsc_expiry_report,
} = require("../../controller/api/V9/ReportApi.controller");
const { app_update } = require("../../controller/api/V9/AppUpdate");
const Api = express.Router();

Api.post("/auth/register", register);
Api.post("/auth/login", login);
Api.post("/auth/logout", logout);
Api.post("/auth/change_password", checkedToken, change_password);
Api.post("/auth/testtoken", checkedToken, test);
Api.post("/auth/check_report_password", checkedToken, check_report_password);

Api.post("/vehicle/list", checkedToken, vehicle_list);

Api.post("/master/general_settings", checkedToken, general_settings);
Api.post("/master/receipt_setting", checkedToken, receipt_setting);
Api.post("/master/rate_dtls_list", checkedToken, rate_dtls_list);
Api.post(
  "/master/rate_dtls_list_monthly",
  checkedToken,
  rate_dtls_list_monthly,
);
Api.post("/master/fixed_rate_dtls_list", checkedToken, fixed_rate_dtls_list);
Api.post("/master/gst_list", checkedToken, gst_list);
Api.post("/master/my_shift", checkedToken, my_shift);

Api.post("/car/car_in", checkedToken, car_in);
Api.post("/car/car_in_fixed", checkedToken, car_in_fixed);
Api.post("/car/search_car", checkedToken, search_car);

//  ****  Start Subscription and Payment Apis   //
Api.post("/car/car_subscription", checkedToken, car_subscription);
Api.post("/car/monthly_car_in", checkedToken, monthly_car_in);
Api.post("/car/monthly_out_pass", checkedToken, monthly_out_pass);
Api.post("/car/duplicate_car_subscription", checkedToken, duplicate_car_subscription);

//  ****  End Subscription and Payment Apis    //

// add new api only for scan 03.11.2025
Api.post("/car/search_car_scan", checkedToken, search_car_scan);

Api.post("/car/car_advance_amount", checkedToken, car_advance_amount);

Api.post("/car/out_pass", checkedToken, out_pass);

Api.post("/car/car_in_out", checkedToken, car_in_out);

//   *********  This is report section   *******  //

Api.get("/report/dashboard", checkedToken, dashboard);
Api.post("/report/unbilled", checkedToken, unbilled);
Api.post("/report/vehicle_wise", checkedToken, vehicle_wise);
Api.post("/report/detail_report", checkedToken, detail_report);
// Api.post('/report/shift_wise',checkedToken, shift_wise);
Api.post("/report/shift_wise", checkedToken, shift_wise_report);
Api.post("/report/operator_wise", checkedToken, operator_wise);
Api.post("/report/shift_wise_report", checkedToken, shift_wise_report);

///  **********  Report for monthly subscription   ****  //
Api.post(
  "/report/monthly_subscription_report",
  checkedToken,
  monthly_subscription_report,
);
Api.post(
  "/report/monthly_subsc_expiry_report",
  checkedToken,
  monthly_subsc_expiry_report,
);
//  Api.post("/report/monthly_subscription", checkedToken, monthly_subscription);

// Api.post('/auth/testtoken',checkedToken, test);

Api.post("/appupdate", app_update);

module.exports = { Api };
