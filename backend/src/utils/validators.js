/**
 * Bộ tiện ích kiểm tra kiểu dữ liệu đầu vào nghiêm ngặt & Bảo vệ truy vấn SQL (src/utils/validators.js)
 * Chống lỗi ép kiểu ngầm của JavaScript (null/"" -> 0, {} -> "[object Object]", Infinity, >72 byte bcrypt, LIKE wildcard)
 */
const AppError = require('./AppError');

// Username: 3–50 ký tự chữ, số, dấu chấm, gạch dưới, gạch ngang (CẤM khoảng trắng và '@')
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_HTTP_URL_REGEX = /^https?:\/\/[^\s"'<>]+$/i;
const SAFE_LOCAL_UPLOAD_URL_REGEX = /^\/uploads\/products\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;
const MAX_BCRYPT_BYTES = 72;

/**
 * Kiểm tra đường dẫn hình ảnh sản phẩm hợp lệ:
 * - Chấp nhận URL HTTP/HTTPS hợp lệ (không chứa dấu nháy/thẻ HTML) hoặc đường dẫn ảnh tải lên nội bộ (/uploads/products/<filename>.<ext>)
 */
function isValidProductImageUrl(url) {
  if (typeof url !== 'string') return false;
  if (SAFE_LOCAL_UPLOAD_URL_REGEX.test(url)) {
    return true;
  }
  if (!SAFE_HTTP_URL_REGEX.test(url)) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname)
    );
  } catch (_err) {
    return false;
  }
}

/**
 * Kiểm tra mật khẩu đầu vào chuẩn bảo mật bcryptjs:
 * - Bắt buộc kiểu string (chặn {}, [], number, null)
 * - Độ dài >= 6 ký tự và không chỉ toàn khoảng trắng
 * - Kích thước UTF-8 <= 72 byte (chống cắt cụt mật khẩu và chống DoS CPU trên bcryptjs)
 * @returns {string|null} Chuỗi thông báo lỗi nếu vi phạm, hoặc null nếu hợp lệ
 */
function getPasswordValidationError(rawPassword, fieldLabel = 'Mật khẩu') {
  if (typeof rawPassword !== 'string') {
    return `${fieldLabel} không hợp lệ (bắt buộc là chuỗi ký tự).`;
  }
  if (rawPassword.length < 6 || rawPassword.trim().length === 0) {
    return `${fieldLabel} phải có tối thiểu 6 ký tự và không được chỉ chứa khoảng trắng.`;
  }
  if (Buffer.byteLength(rawPassword, 'utf8') > MAX_BCRYPT_BYTES) {
    return `${fieldLabel} vượt quá giới hạn tối đa 72 byte của thuật toán băm bảo mật.`;
  }
  return null;
}

/**
 * Đọc và kiểm tra trường chuỗi bắt buộc (kèm giới hạn độ dài cột VARCHAR trong CSDL)
 */
function readRequiredString(raw, fieldLabel, maxLength, errors = null) {
  if (typeof raw !== 'string') {
    const msg = `${fieldLabel} không được để trống và phải là chuỗi ký tự hợp lệ.`;
    if (errors) {
      errors.push(msg);
      return '';
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    const msg = `${fieldLabel} không được để trống.`;
    if (errors) {
      errors.push(msg);
      return '';
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  if (maxLength && trimmed.length > maxLength) {
    const msg = `${fieldLabel} không được vượt quá ${maxLength} ký tự.`;
    if (errors) {
      errors.push(msg);
      return trimmed;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return trimmed;
}

/**
 * Đọc và kiểm tra trường chuỗi tùy chọn (chấp nhận undefined / null / "" -> trả về null)
 */
function readOptionalString(raw, fieldLabel, maxLength, errors = null) {
  if (raw === undefined || raw === null) {
    return null;
  }

  if (typeof raw !== 'string') {
    const msg = `${fieldLabel} phải là chuỗi ký tự hợp lệ.`;
    if (errors) {
      errors.push(msg);
      return null;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (maxLength && trimmed.length > maxLength) {
    const msg = `${fieldLabel} không được vượt quá ${maxLength} ký tự.`;
    if (errors) {
      errors.push(msg);
      return trimmed;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return trimmed;
}

/**
 * Kiểm tra một giá trị thô có phải số hoặc chuỗi số hợp lệ để ép kiểu Number() hay không
 * (Chặn triệt đối null, "", "   ", true/false, mảng [], object {})
 */
function isNumericPrimitiveInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return false;
    return Number.isFinite(Number(trimmed));
  }
  return false;
}

/**
 * Phân tích số thực hữu hạn trong miền [min, max] (dùng cho price, min_price, max_price)
 */
function parseFiniteNumber(
  raw,
  fieldLabel,
  { min = 0, max = 9999999999.99, errors = null } = {}
) {
  if (!isNumericPrimitiveInput(raw)) {
    const msg = `${fieldLabel} không hợp lệ (phải là số hữu hạn).`;
    if (errors) {
      errors.push(msg);
      return NaN;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  const num = Number(typeof raw === 'string' ? raw.trim() : raw);
  if (!Number.isFinite(num) || num < min || num > max) {
    const msg =
      min === 0
        ? `${fieldLabel} phải là số hợp lệ từ ${min} đến ${max.toLocaleString('en-US')}.`
        : `${fieldLabel} nằm ngoài phạm vi giá trị hợp lệ.`;
    if (errors) {
      errors.push(msg);
      return NaN;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return Math.round(num * 100) / 100;
}

/**
 * Phân tích số nguyên dương / không âm trong miền cho phép (dùng cho id, quantity, stock_quantity)
 */
function parseBoundedInt(
  raw,
  fieldLabel,
  { min = 1, max = 2147483647, errors = null } = {}
) {
  if (!isNumericPrimitiveInput(raw)) {
    const msg = `${fieldLabel} phải là số nguyên hợp lệ.`;
    if (errors) {
      errors.push(msg);
      return NaN;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  const num = Number(typeof raw === 'string' ? raw.trim() : raw);
  if (!Number.isInteger(num) || num < min || num > max) {
    const msg = `${fieldLabel} phải là số nguyên trong khoảng từ ${min} đến ${max}.`;
    if (errors) {
      errors.push(msg);
      return NaN;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return num;
}

/**
 * Escape ký tự đại diện (\, %, _) cho toán tử SQL LIKE ... ESCAPE '\\'
 */
function escapeLikeKeyword(rawSearch, maxLength = 200) {
  const trimmed = String(rawSearch ?? '')
    .trim()
    .slice(0, maxLength);
  return trimmed.replace(/[\\%_]/g, '\\$&');
}

/**
 * Kiểm tra định dạng số điện thoại hợp lệ:
 * - Chỉ cho phép chữ số, khoảng trắng, dấu chấm '.', gạch ngang '-', ngoặc đơn '()' và dấu '+' ở đầu
 * - Sau khi bỏ ký tự phân cách & dấu '+' ở đầu, phải có từ 8 đến 15 chữ số (chặn 'abc', '--------', '1')
 */
function validatePhoneNumber(raw, fieldLabel = 'Số điện thoại', { required = false, errors = null } = {}) {
  const value = required
    ? readRequiredString(raw, fieldLabel, 20, errors)
    : readOptionalString(raw, fieldLabel, 20, errors);

  if (!value) {
    return required ? '' : null;
  }

  const allowedCharsRegex = /^\+?[\d\s.\-()]+$/;
  const digitsOnly = value.replace(/[\s.\-()]/g, '').replace(/^\+/, '');

  if (!allowedCharsRegex.test(value) || !/^\d{8,15}$/.test(digitsOnly)) {
    const msg = `${fieldLabel} không hợp lệ (phải gồm 8–15 chữ số và không chứa ký tự lạ).`;
    if (errors) {
      errors.push(msg);
      return value;
    }
    throw new AppError(400, 'VALIDATION_ERROR', msg);
  }

  return value;
}

/**
 * Phân tích mã định danh nguyên dương nghiêm ngặt từ req.params.id (chỉ chấp nhận chữ số thập phân /^\d+$/)
 * Chặn các chuỗi hex như '0x1', số âm, số thực, hoặc vượt quá phạm vi INT32
 */
function parseStrictPositiveId(raw, notFoundMessage = 'Mã định danh không hợp lệ.') {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    throw new AppError(404, 'NOT_FOUND', notFoundMessage);
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw new AppError(404, 'NOT_FOUND', notFoundMessage);
  }
  const id = Number(str);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) {
    throw new AppError(404, 'NOT_FOUND', notFoundMessage);
  }
  return id;
}

/**
 * Đọc tham số phân trang tùy chọn (?page=&limit=) tương thích ngược 100%:
 * - Nếu không truyền cả page và limit -> trả isPaginated: false (trả toàn bộ bản ghi như cũ)
 * - Nếu có truyền page hoặc limit -> validate page >= 1 (mặc định 1), limit 1..100 (mặc định 20)
 */
function parsePaginationParams(query = {}) {
  const hasPage = query.page !== undefined && String(query.page).trim() !== '';
  const hasLimit = query.limit !== undefined && String(query.limit).trim() !== '';

  if (!hasPage && !hasLimit) {
    return { isPaginated: false, page: 1, limit: null, offset: 0 };
  }

  const page = hasPage
    ? parseBoundedInt(query.page, 'Số trang (page)', { min: 1, max: 1000000 })
    : 1;
  const limit = hasLimit
    ? parseBoundedInt(query.limit, 'Số bản ghi mỗi trang (limit)', { min: 1, max: 100 })
    : 20;

  return {
    isPaginated: true,
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

/**
 * Đóng gói metadata phân trang chuẩn { page, limit, total, total_pages }
 */
function buildPaginationMeta(total, pagination) {
  const safeTotal = Number(total) || 0;
  if (pagination && pagination.isPaginated) {
    return {
      page: pagination.page,
      limit: pagination.limit,
      total: safeTotal,
      total_pages: safeTotal > 0 ? Math.ceil(safeTotal / pagination.limit) : 0,
    };
  }
  return {
    page: 1,
    limit: safeTotal,
    total: safeTotal,
    total_pages: safeTotal > 0 ? 1 : 0,
  };
}

/**
 * Thực thi rollback an toàn trong khối catch của Transaction (không làm mất lỗi gốc nếu socket DB đứt)
 */
async function safeRollback(connection) {
  if (!connection) return;
  try {
    await connection.rollback();
  } catch (_rollbackErr) {
    // Giữ nguyên ngoại lệ gốc để chuyển tới Global Error Handler
  }
}

module.exports = {
  USERNAME_REGEX,
  EMAIL_REGEX,
  SAFE_HTTP_URL_REGEX,
  SAFE_LOCAL_UPLOAD_URL_REGEX,
  isValidProductImageUrl,
  MAX_BCRYPT_BYTES,
  getPasswordValidationError,
  readRequiredString,
  readOptionalString,
  validatePhoneNumber,
  isNumericPrimitiveInput,
  parseFiniteNumber,
  parseBoundedInt,
  parseStrictPositiveId,
  parsePaginationParams,
  buildPaginationMeta,
  escapeLikeKeyword,
  safeRollback,
};
