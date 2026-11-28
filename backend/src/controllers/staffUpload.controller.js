/**
 * Controller Tải ảnh Sản phẩm Trực tiếp (/api/staff/uploads/product-image — Role: SALES_STAFF)
 * Nhận data_url base64 (JPEG/PNG/WEBP <= 3MB), kiểm chứng Magic Bytes nhị phân để chống giả mạo định dạng,
 * lưu cục bộ vào backend/uploads/products/ và trả về đường dẫn tĩnh /uploads/products/<filename>.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const { recordAuditLog } = require('../utils/audit');

const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
const DATA_URL_REGEX = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
const UPLOAD_PRODUCTS_DIR = path.resolve(__dirname, '../../uploads/products');

/**
 * Kiểm tra Magic Bytes nhị phân của tệp ảnh để đảm bảo nội dung thực khớp với MIME khai báo
 */
function detectImageSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  return null;
}

/**
 * POST /api/staff/uploads/product-image
 */
const uploadProductImage = asyncHandler(async (req, res) => {
  const dataUrl = req.body?.data_url;

  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng cung cấp dữ liệu hình ảnh hợp lệ (data_url).'
    );
  }

  const match = dataUrl.trim().match(DATA_URL_REGEX);
  if (!match) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Định dạng ảnh không hợp lệ. Chỉ chấp nhận data URL base64 của JPEG, PNG hoặc WEBP.'
    );
  }

  const declaredMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const cleanBase64 = match[2].replace(/\s+/g, '');

  if (!cleanBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Chuỗi dữ liệu base64 của hình ảnh không hợp lệ.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tệp hình ảnh rỗng hoặc bị hỏng.');
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Kích thước hình ảnh vượt quá giới hạn tối đa 3MB.'
    );
  }

  const detected = detectImageSignature(buffer);
  if (!detected || detected.mime !== declaredMime) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Nội dung tệp hình ảnh không hợp lệ hoặc không khớp định dạng (chỉ hỗ trợ JPEG, PNG, WEBP).'
    );
  }

  await fs.promises.mkdir(UPLOAD_PRODUCTS_DIR, { recursive: true });

  const randomHex = crypto.randomBytes(6).toString('hex');
  const storedFilename = `${Date.now()}-${randomHex}.${detected.ext}`;
  const targetPath = path.join(UPLOAD_PRODUCTS_DIR, storedFilename);

  await fs.promises.writeFile(targetPath, buffer);

  await recordAuditLog(pool, {
    actorId: req.user?.id || null,
    action: 'PRODUCT_IMAGE_UPLOAD',
    targetType: 'PRODUCT',
    targetId: null,
    details: `Tải lên ảnh sản phẩm '/uploads/products/${storedFilename}' (${buffer.length} bytes)`,
  });

  return sendSuccess(res, 201, 'Tải hình ảnh sản phẩm thành công', {
    image_url: `/uploads/products/${storedFilename}`,
    size: buffer.length,
    mime_type: detected.mime,
  });
});

module.exports = {
  uploadProductImage,
};
