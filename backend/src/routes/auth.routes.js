const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const {
  authRateLimiter,
  passwordResetRateLimiter,
  changePasswordRateLimiter,
} = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Các endpoint công khai (Public) — Gắn Rate Limiter chống vét cạn mật khẩu & spam tạo tài khoản
router.post('/register', authRateLimiter, authController.register);
router.post('/login', authRateLimiter, authController.login);
router.post('/forgot-password', passwordResetRateLimiter, authController.forgotPassword);
router.post('/reset-password', passwordResetRateLimiter, authController.resetPassword);

// Các endpoint yêu cầu đã đăng nhập (Mọi role đang ACTIVE)
router.post('/logout', authenticate, authController.logout);
router.get('/me', authenticate, authController.getMe);
router.put('/profile', authenticate, authController.updateProfile);
router.put('/change-password', authenticate, changePasswordRateLimiter, authController.changePassword);

module.exports = router;
