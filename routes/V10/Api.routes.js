// /v10/api = every /v9/api route unchanged (same controllers) + the offline sync routes.
const express = require("express");
const { checkedToken } = require("../../middleware/ApiAuthChecked.middleware");
const { Api: v9Api } = require("../V9/Api.routes");
const { pull, push } = require("../../controller/api/V10/Sync.controller");
const { unbilled } = require("../../controller/api/V10/Report.controller");

const Api = express.Router();

Api.post("/sync/pull", checkedToken, pull);
Api.post("/sync/push", express.json({ limit: "5mb" }), checkedToken, push);
// v9 /report/unbilled always fails; v10 answers this one itself (registered before the v9 routes).
Api.post("/report/unbilled", checkedToken, unbilled);

Api.use("/", v9Api);

module.exports = { Api };
