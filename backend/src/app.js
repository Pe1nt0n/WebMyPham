/**
 * Khởi tạo ứng dụng Express trung tâm (src/app.js)
 * Tách riêng khỏi server.js để vừa chạy production/dev, vừa có thể nạp trực tiếp vào bộ kiểm thử tự động.
 */
const express = require('express');
const cors = require('cors');
const path = require('path');
const { IS_PRODUCTION } = require('./config/env');
const apiRoutes = require('./routes');
const { notFoundHandler, globalErrorHandler } = require('./middlewares/error.middleware');

const app = express();

// Ẩn thông tin nhận diện framework máy chủ
app.disable('x-powered-by');

// Cấu hình trust proxy để req.ip chính xác khi chạy sau reverse proxy (Nginx/Cloudflare/Load Balancer)
if (process.env.TRUST_PROXY !== undefined && String(process.env.TRUST_PROXY).trim() !== '') {
  const rawTrust = String(process.env.TRUST_PROXY).trim().toLowerCase();
  if (rawTrust === 'true') {
    if (IS_PRODUCTION) {
      console.warn(
        '[SECURITY CONFIG] TRUST_PROXY=true không an toàn trên production (cho phép giả mạo X-Forwarded-For). Tự động hạ về 1.'
      );
      app.set('trust proxy', 1);
    } else {
      app.set('trust proxy', true);
    }
  } else if (rawTrust === 'false') {
    app.set('trust proxy', false);
  } else if (/^\d+$/.test(rawTrust)) {
    app.set('trust proxy', Number(rawTrust));
  } else {
    app.set('trust proxy', String(process.env.TRUST_PROXY).trim());
  }
} else if (IS_PRODUCTION) {
  app.set('trust proxy', 1);
}

// 1. Cấu hình CORS an toàn: chỉ cho phép Origin hợp lệ thay vì phản chiếu tùy ý mọi tên miền lạ
const configuredOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const LOCALHOST_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(
  cors({
    origin(origin, callback) {
      // Cho phép các công cụ không gửi Origin (Postman, curl, script kiểm thử nội bộ)
      if (!origin) {
        return callback(null, true);
      }
      if (configuredOrigins.includes(origin)) {
        return callback(null, true);
      }
      if (!IS_PRODUCTION && LOCALHOST_ORIGIN_REGEX.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-CSV-Truncated', 'X-CSV-Limit'],
  })
);

// 2. Thiết lập HTTP Security Headers toàn cục
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PRODUCTION) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// 2b. Phục vụ tệp ảnh sản phẩm tải lên tĩnh tại /uploads (cho phép hiển thị cross-origin từ SPA frontend)
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
    next();
  },
  express.static(path.join(__dirname, '..', 'uploads'))
);

// 3. Header UTF-8 & CSP chuẩn cho toàn bộ phản hồi API & giải mã JSON/URL-encoded Request Body
app.use('/api', (_req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  next();
});

// Giới hạn 100KB toàn cục chống Payload DoS; riêng /api/staff/uploads chỉ parse JSON 5MB sau khi đã xác thực SALES_STAFF & rate limit trong staff.routes.js
const defaultJsonParser = express.json({ limit: '100kb' });
app.use((req, res, next) => {
  if (req.path.startsWith('/api/staff/uploads')) {
    return next();
  }
  return defaultJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// 4. Mount toàn bộ REST API dưới tiền tố /api
app.use('/api', apiRoutes);

// 5. Xử lý đường dẫn không tồn tại (404) & Bắt lỗi toàn cục (Global Error Handler)
app.use(notFoundHandler);
app.use(globalErrorHandler);

module.exports = app;
