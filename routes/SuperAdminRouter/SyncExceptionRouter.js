const { sync_exceptions, sync_exception_list, sync_exception_resolve } = require('../../controller/superadmin/sync_exception.controller');
const { AuthSuperCheckedMW } = require('../../middleware/AuthChecked.middleware');

const SyncExceptionRouter = require('express').Router();

SyncExceptionRouter.get('/sync_exceptions', AuthSuperCheckedMW, sync_exceptions);
SyncExceptionRouter.post('/sync_exceptions/list', AuthSuperCheckedMW, sync_exception_list);
SyncExceptionRouter.post('/sync_exceptions/resolve', AuthSuperCheckedMW, sync_exception_resolve);

module.exports = { SyncExceptionRouter };
