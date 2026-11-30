/**
 * Middleware Giới hạn Tần suất Yêu cầu (In-Memory Rate Limiter) không phụ thuộc thư viện ngoài
 * Bảo vệ các endpoint nhạy cảm (/api/auth/login, /api/auth/register, /api/auth/change-password, /api/orders)
 * kèm cơ chế giới hạn kích thước bộ nhớ bucketMap (chống Memory Exhaustion).
 */
const AppError = require('../utils/AppError');

function createRateLimiter({
  windowMsResolver = () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver = () => Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
  keyPrefix = 'global',
  maxEntries = 5000,
} = {}) {
  const bucketMap = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const rawWindowMs = Number(windowMsResolver());
    const rawMaxRequests = Number(maxResolver());
    const windowMs = Number.isFinite(rawWindowMs) ? Math.max(1000, rawWindowMs) : 15 * 60 * 1000;
    const maxRequests = Number.isFinite(rawMaxRequests) ? Math.max(1, rawMaxRequests) : 30;

    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const bucketKey = `${keyPrefix}:${clientIp}`;

    // Dọn dẹp khóa hết hạn & giới hạn cứng số lượng phần tử trong Map để tránh rò rỉ bộ nhớ
    if (bucketMap.size >= maxEntries) {
      for (const [key, entry] of bucketMap.entries()) {
        if (entry.resetAt <= now) {
          bucketMap.delete(key);
        }
      }
      while (bucketMap.size >= maxEntries && !bucketMap.has(bucketKey)) {
        const oldestKey = bucketMap.keys().next().value;
        if (oldestKey === undefined) break;
        bucketMap.delete(oldestKey);
      }
    }

    let record = bucketMap.get(bucketKey);

    if (!record || record.resetAt <= now) {
      record = {
        count: 0,
        resetAt: now + windowMs,
      };
    }

    record.count += 1;
    // Cập nhật lại thứ tự chèn (LRU-like) nếu cần giữ khóa đang hoạt động
    bucketMap.delete(bucketKey);
    bucketMap.set(bucketKey, record);

    const remaining = Math.max(0, maxRequests - record.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (record.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return next(
        new AppError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Bạn đã gửi quá nhiều yêu cầu liên tiếp. Vui lòng đợi ít phút rồi thử lại.'
        )
      );
    }

    return next();
  };
}

const authRateLimiter = createRateLimiter({ keyPrefix: 'auth' });

function resolveGranularLimit(envKey, defaultMax) {
  if (process.env[envKey] !== undefined && String(process.env[envKey]).trim() !== '') {
    const parsed = Number(process.env[envKey]);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return defaultMax;
  }
  const authMax = Number(process.env.AUTH_RATE_LIMIT_MAX);
  if (Number.isFinite(authMax) && authMax > 100) {
    return authMax;
  }
  return defaultMax;
}

const passwordResetRateLimiter = createRateLimiter({
  keyPrefix: 'password-reset',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('PASSWORD_RESET_RATE_LIMIT_MAX', 10),
});

const changePasswordRateLimiter = createRateLimiter({
  keyPrefix: 'change-password',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('CHANGE_PASSWORD_RATE_LIMIT_MAX', 10),
});

const orderCreateRateLimiter = createRateLimiter({
  keyPrefix: 'order-create',
  windowMsResolver: () => Number(process.env.ORDER_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => Number(process.env.ORDER_RATE_LIMIT_MAX) || 20,
});

const voucherValidateRateLimiter = createRateLimiter({
  keyPrefix: 'voucher-validate',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('VOUCHER_RATE_LIMIT_MAX', 60),
});

const reviewWriteRateLimiter = createRateLimiter({
  keyPrefix: 'review-write',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('REVIEW_RATE_LIMIT_MAX', 20),
});

const cartSyncRateLimiter = createRateLimiter({
  keyPrefix: 'cart-sync',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('CART_RATE_LIMIT_MAX', 120),
});

const wishlistWriteRateLimiter = createRateLimiter({
  keyPrefix: 'wishlist-write',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('WISHLIST_RATE_LIMIT_MAX', 120),
});

const uploadImageRateLimiter = createRateLimiter({
  keyPrefix: 'upload-image',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('UPLOAD_RATE_LIMIT_MAX', 30),
});

const csvExportRateLimiter = createRateLimiter({
  keyPrefix: 'csv-export',
  windowMsResolver: () => Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  maxResolver: () => resolveGranularLimit('EXPORT_RATE_LIMIT_MAX', 30),
});

module.exports = {
  createRateLimiter,
  authRateLimiter,
  passwordResetRateLimiter,
  changePasswordRateLimiter,
  orderCreateRateLimiter,
  voucherValidateRateLimiter,
  reviewWriteRateLimiter,
  cartSyncRateLimiter,
  wishlistWriteRateLimiter,
  uploadImageRateLimiter,
  csvExportRateLimiter,
};
