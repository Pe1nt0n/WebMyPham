const express = require('express');
const voucherController = require('../controllers/voucher.controller');
const { optionalAuth } = require('../middlewares/auth.middleware');
const { voucherValidateRateLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Tra cứu & kiểm tra mã giảm giá công khai
router.get('/public', voucherController.getPublicVouchers);
router.post('/validate', voucherValidateRateLimiter, optionalAuth, voucherController.validateVoucher);

module.exports = router;
