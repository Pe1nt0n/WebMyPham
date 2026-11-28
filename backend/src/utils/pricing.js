/**
 * Tiện ích tính giá đơn hàng, phí vận chuyển & kiểm tra mã giảm giá (src/utils/pricing.js)
 * Dùng chung giữa Voucher Controller và Order Controller để đảm bảo 100% đồng nhất công thức tính.
 */
const AppError = require('./AppError');

const FREE_SHIPPING_THRESHOLD = 499000;
const STANDARD_SHIPPING_FEE = 30000;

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
    starts_at: row.starts_at,
    expires_at: row.expires_at,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function validateVoucherRow(voucher, subtotalAmount, now = new Date()) {
  if (!voucher) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá không tồn tại.');
  }

  if (voucher.status !== 'ACTIVE') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá hiện đã ngừng áp dụng.');
  }

  if (voucher.starts_at && new Date(voucher.starts_at) > now) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá chưa đến thời gian áp dụng.');
  }

  if (voucher.expires_at && new Date(voucher.expires_at) < now) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá đã hết hạn sử dụng.');
  }

  if (voucher.usage_limit !== null && voucher.usage_limit !== undefined) {
    if (Number(voucher.used_count || 0) >= Number(voucher.usage_limit)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Mã giảm giá đã hết lượt sử dụng.');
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
  calculateShippingFee,
  formatVoucher,
  validateVoucherRow,
  calculateDiscountAmount,
  calculateOrderPricing,
};
