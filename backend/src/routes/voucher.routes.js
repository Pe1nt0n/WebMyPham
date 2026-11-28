const express = require('express');
const voucherController = require('../controllers/voucher.controller');

const router = express.Router();

// Tra cứu & kiểm tra mã giảm giá công khai
router.get('/public', voucherController.getPublicVouchers);
router.post('/validate', voucherController.validateVoucher);

module.exports = router;
