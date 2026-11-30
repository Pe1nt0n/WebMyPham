/**
 * Tiện ích tính giá đơn hàng, phí vận chuyển & kiểm tra mã giảm giá (src/utils/pricing.js)
 * Dùng chung giữa Voucher Controller và Order Controller để đảm bảo 100% đồng nhất công thức tính.
 */
const AppError = require('./AppError');

const FREE_SHIPPING_THRESHOLD = 499000;
const STANDARD_SHIPPING_FEE = 30000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const MIN_VALID_YEAR = 1970;
const MAX_VALID_YEAR = 2100;

function isValidCalendarDate(year, month, day) {
  if (
    year < MIN_VALID_YEAR ||
    year > MAX_VALID_YEAR ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  return (
    dateObj.getUTCFullYear() === year &&
    dateObj.getUTCMonth() === month - 1 &&
    dateObj.getUTCDate() === day
  );
}

function isWithinVietnamYearBounds(dateObj) {
  if (!dateObj || Number.isNaN(dateObj.getTime())) {
    return false;
  }
  const vnYear = new Date(dateObj.getTime() + VIETNAM_OFFSET_MS).getUTCFullYear();
  return vnYear >= MIN_VALID_YEAR && vnYear <= MAX_VALID_YEAR;
}

function parseDateInVietnamTz(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (value instanceof Date) {
    return isWithinVietnamYearBounds(value) ? value : null;
  }
  if (typeof value !== 'string') {
    const parsed = new Date(value);
    return isWithinVietnamYearBounds(parsed) ? parsed : null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }
    const parsed = new Date(`${trimmed}T00:00:00+07:00`);
    return isWithinVietnamYearBounds(parsed) ? parsed : null;
  }

  const localDateTimeMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
  );
  if (localDateTimeMatch) {
    const year = Number(localDateTimeMatch[1]);
    const month = Number(localDateTimeMatch[2]);
    const day = Number(localDateTimeMatch[3]);
    const hour = Number(localDateTimeMatch[4]);
    const minute = Number(localDateTimeMatch[5]);
    const second = localDateTimeMatch[6] !== undefined ? Number(localDateTimeMatch[6]) : 0;
    if (
      !isValidCalendarDate(year, month, day) ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return null;
    }
    const parsed = new Date(`${trimmed.replace(' ', 'T')}+07:00`);
    return isWithinVietnamYearBounds(parsed) ? parsed : null;
  }

  const isoTzMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i
  );
  if (isoTzMatch) {
    const year = Number(isoTzMatch[1]);
    const month = Number(isoTzMatch[2]);
    const day = Number(isoTzMatch[3]);
    const hour = Number(isoTzMatch[4]);
    const minute = Number(isoTzMatch[5]);
    const second = isoTzMatch[6] !== undefined ? Number(isoTzMatch[6]) : 0;
    if (
      !isValidCalendarDate(year, month, day) ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return null;
    }
  }

  const parsed = new Date(trimmed);
  return isWithinVietnamYearBounds(parsed) ? parsed : null;
}

function formatDateTimeVietnam(value) {
  const parsed = parseDateInVietnamTz(value);
  if (!parsed) {
    return null;
  }
  const vnTime = new Date(parsed.getTime() + VIETNAM_OFFSET_MS);
  const yearNum = vnTime.getUTCFullYear();
  if (yearNum < MIN_VALID_YEAR || yearNum > MAX_VALID_YEAR) {
    return null;
  }
  const yyyy = String(yearNum).padStart(4, '0');
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const hh = String(vnTime.getUTCHours()).padStart(2, '0');
  const mi = String(vnTime.getUTCMinutes()).padStart(2, '0');
  const ss = String(vnTime.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function calculateShippingFee(subtotalAmount) {
  const safeSubtotal = Math.max(0, Number(subtotalAmount) || 0);
  return safeSubtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
}

function formatVoucher(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    discount_type: row.discount_type,
    discount_value: Number(row.discount_value),
    min_order_amount: Number(row.min_order_amount),
    max_discount_amount:
      row.max_discount_amount !== null && row.max_discount_amount !== undefined
        ? Number(row.max_discount_amount)
        : null,
    usage_limit:
      row.usage_limit !== null && row.usage_limit !== undefined ? Number(row.usage_limit) : null,
    used_count: Number(row.used_count || 0),
    per_user_limit:
      row.per_user_limit !== null && row.per_user_limit !== undefined
        ? Number(row.per_user_limit)
        : null,
    starts_at: row.starts_at,
    expires_at: row.expires_at,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function validateVoucherRow(voucher, subtotalAmount, options = {}) {
  const resolvedOptions =
    options instanceof Date ? { now: options } : options || {};
  const now = resolvedOptions.now || new Date();
  const userUsedCount = resolvedOptions.userUsedCount;

  if (!voucher) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá không tồn tại.');
  }

  if (voucher.status !== 'ACTIVE') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá hiện đã ngừng áp dụng.');
  }

  const nowVn = formatDateTimeVietnam(now);
  const startsAtVn = formatDateTimeVietnam(voucher.starts_at);
  const expiresAtVn = formatDateTimeVietnam(voucher.expires_at);

  if (startsAtVn && nowVn && startsAtVn > nowVn) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá chưa đến thời gian áp dụng.');
  }

  if (expiresAtVn && nowVn && expiresAtVn < nowVn) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá đã hết hạn sử dụng.');
  }

  if (voucher.usage_limit !== null && voucher.usage_limit !== undefined) {
    if (Number(voucher.used_count || 0) >= Number(voucher.usage_limit)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá đã hết lượt sử dụng.');
    }
  }

  if (
    voucher.per_user_limit !== null &&
    voucher.per_user_limit !== undefined &&
    userUsedCount !== null &&
    userUsedCount !== undefined
  ) {
    if (Number(userUsedCount) >= Number(voucher.per_user_limit)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Bạn đã dùng hết số lượt cho phép (${voucher.per_user_limit} lần) của mã giảm giá ${voucher.code}.`
      );
    }
  }

  const minOrder = Number(voucher.min_order_amount || 0);
  if (subtotalAmount < minOrder) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Đơn hàng cần tối thiểu ${minOrder.toLocaleString('vi-VN')}₫ để áp dụng mã giảm giá ${voucher.code}.`
    );
  }
}

function calculateDiscountAmount(voucher, subtotalAmount) {
  if (!voucher) return 0;
  const safeSubtotal = Math.max(0, Number(subtotalAmount) || 0);
  const value = Number(voucher.discount_value || 0);
  let discount = 0;

  if (voucher.discount_type === 'PERCENT') {
    discount = Math.round(((safeSubtotal * value) / 100) * 100) / 100;
    if (voucher.max_discount_amount !== null && voucher.max_discount_amount !== undefined) {
      discount = Math.min(discount, Number(voucher.max_discount_amount));
    }
  } else {
    discount = value;
  }

  return Math.max(0, Math.min(safeSubtotal, Math.round(discount * 100) / 100));
}

function calculateOrderPricing(subtotalAmount, voucher = null) {
  const safeSubtotal = Math.max(0, Math.round((Number(subtotalAmount) || 0) * 100) / 100);
  const shippingFee = calculateShippingFee(safeSubtotal);
  const discountAmount = voucher ? calculateDiscountAmount(voucher, safeSubtotal) : 0;
  const totalAmount = Math.max(
    0,
    Math.round((safeSubtotal + shippingFee - discountAmount) * 100) / 100
  );

  return {
    subtotal_amount: safeSubtotal,
    shipping_fee: shippingFee,
    discount_amount: discountAmount,
    total_amount: totalAmount,
  };
}

module.exports = {
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  parseDateInVietnamTz,
  formatDateTimeVietnam,
  calculateShippingFee,
  formatVoucher,
  validateVoucherRow,
  calculateDiscountAmount,
  calculateOrderPricing,
};
