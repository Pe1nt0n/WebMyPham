const express = require('express');
const { checkDatabaseConnection } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');

const authRoutes = require('./auth.routes');
const catalogRoutes = require('./catalog.routes');
const orderRoutes = require('./order.routes');
const staffRoutes = require('./staff.routes');
const adminRoutes = require('./admin.routes');
const voucherRoutes = require('./voucher.routes');
const wishlistRoutes = require('./wishlist.routes');
const cartRoutes = require('./cart.routes');

const router = express.Router();

/**
 * GET /api/health — Kiểm tra nhanh trạng thái hoạt động của Backend & Kết nối MySQL 8.0
 * Trả về 503 SERVICE_UNAVAILABLE nếu kết nối cơ sở dữ liệu gặp sự cố.
 */
router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    try {
      await checkDatabaseConnection();
    } catch (_dbErr) {
      throw new AppError(
        503,
        'SERVICE_UNAVAILABLE',
        'Không thể kết nối tới cơ sở dữ liệu MySQL. Dịch vụ tạm thời gián đoạn.'
      );
    }
    return sendSuccess(
      res,
      200,
      'Hệ thống Backend Lumière Cosmetics và cơ sở dữ liệu MySQL đang hoạt động ổn định.',
      {
        status: 'OK',
        database: 'CONNECTED',
        service: 'lumiere-cosmetics-api',
        version: 'v1.0',
        timestamp: new Date().toISOString(),
      }
    );
  })
);

// Định tuyến theo các nhóm phân hệ REST API
router.use('/auth', authRoutes);
router.use('/', catalogRoutes); // /api/categories, /api/brands, /api/products, /api/products/:id/reviews
router.use('/vouchers', voucherRoutes);
router.use('/wishlist', wishlistRoutes);
router.use('/cart', cartRoutes);
router.use('/orders', orderRoutes);
router.use('/staff', staffRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
