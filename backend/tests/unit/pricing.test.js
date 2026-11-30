const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  parseDateInVietnamTz,
  formatDateTimeVietnam,
  calculateShippingFee,
  validateVoucherRow,
  calculateDiscountAmount,
  calculateOrderPricing,
} = require('../../src/utils/pricing');
const AppError = require('../../src/utils/AppError');

describe('pricing.js — Shipping Fee Engine (499K Threshold)', () => {
  it('charges 30,000 VND for subtotals strictly below 499,000 VND', () => {
    assert.equal(FREE_SHIPPING_THRESHOLD, 499000);
    assert.equal(STANDARD_SHIPPING_FEE, 30000);
    assert.equal(calculateShippingFee(0), 30000);
    assert.equal(calculateShippingFee(150000), 30000);
    assert.equal(calculateShippingFee(498999), 30000);
    assert.equal(calculateShippingFee(-5000), 30000);
  });

  it('grants free shipping (0 VND) for subtotals >= 499,000 VND', () => {
    assert.equal(calculateShippingFee(499000), 0);
    assert.equal(calculateShippingFee(500000), 0);
    assert.equal(calculateShippingFee(1265000), 0);
  });
});

describe('pricing.js — Discount Calculation (PERCENT & FIXED)', () => {
  it('computes PERCENT discount without max cap', () => {
    const voucher = { discount_type: 'PERCENT', discount_value: 10, max_discount_amount: null };
    assert.equal(calculateDiscountAmount(voucher, 400000), 40000);
    assert.equal(calculateDiscountAmount(voucher, 435000), 43500);
  });

  it('caps PERCENT discount at max_discount_amount', () => {
    const voucher = { discount_type: 'PERCENT', discount_value: 20, max_discount_amount: 150000 };
    assert.equal(calculateDiscountAmount(voucher, 500000), 100000);
    assert.equal(calculateDiscountAmount(voucher, 1000000), 150000);
    assert.equal(calculateDiscountAmount(voucher, 2500000), 150000);
  });

  it('computes FIXED discount and clamps it to subtotal', () => {
    const voucher = { discount_type: 'FIXED', discount_value: 50000, max_discount_amount: null };
    assert.equal(calculateDiscountAmount(voucher, 400000), 50000);
    assert.equal(calculateDiscountAmount(voucher, 30000), 30000);
    assert.equal(calculateDiscountAmount(voucher, 0), 0);
  });

  it('returns 0 when voucher is null or undefined', () => {
    assert.equal(calculateDiscountAmount(null, 500000), 0);
    assert.equal(calculateDiscountAmount(undefined, 500000), 0);
  });

  it('calculates full order pricing combining shipping and discount safely', () => {
    const percentVoucher = {
      discount_type: 'PERCENT',
      discount_value: 10,
      max_discount_amount: 150000,
    };
    assert.deepEqual(calculateOrderPricing(400000, percentVoucher), {
      subtotal_amount: 400000,
      shipping_fee: 30000,
      discount_amount: 40000,
      total_amount: 390000,
    });
    assert.deepEqual(calculateOrderPricing(600000, percentVoucher), {
      subtotal_amount: 600000,
      shipping_fee: 0,
      discount_amount: 60000,
      total_amount: 540000,
    });
  });
});

describe('pricing.js — Voucher Validation & UTC+7 Comparisons', () => {
  const baseVoucher = {
    id: 1,
    code: 'LUMIERE10',
    discount_type: 'PERCENT',
    discount_value: 10,
    min_order_amount: 300000,
    max_discount_amount: 150000,
    usage_limit: 100,
    used_count: 5,
    per_user_limit: 2,
    starts_at: '2026-06-01 00:00:00',
    expires_at: '2026-06-30 23:59:59',
    status: 'ACTIVE',
  };

  it('accepts a valid active voucher within window, limits, and min order', () => {
    assert.doesNotThrow(() => {
      validateVoucherRow(baseVoucher, 300000, {
        now: new Date('2026-06-15T05:00:00Z'),
        userUsedCount: 1,
      });
    });
  });

  it('rejects null/missing or INACTIVE vouchers', () => {
    assert.throws(
      () => validateVoucherRow(null, 500000),
      (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => validateVoucherRow({ ...baseVoucher, status: 'INACTIVE' }, 500000),
      (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
  });

  it('rejects orders below min_order_amount', () => {
    assert.throws(
      () =>
        validateVoucherRow(baseVoucher, 299999, {
          now: new Date('2026-06-15T05:00:00Z'),
        }),
      (err) => err instanceof AppError && err.statusCode === 400 && err.message.includes('LUMIERE10')
    );
  });

  it('rejects when global usage_limit or per_user_limit is reached', () => {
    assert.throws(
      () =>
        validateVoucherRow({ ...baseVoucher, used_count: 100, usage_limit: 100 }, 500000, {
          now: new Date('2026-06-15T05:00:00Z'),
        }),
      (err) => err instanceof AppError && err.statusCode === 400
    );

    assert.throws(
      () =>
        validateVoucherRow(baseVoucher, 500000, {
          now: new Date('2026-06-15T05:00:00Z'),
          userUsedCount: 2,
        }),
      (err) => err instanceof AppError && err.statusCode === 400 && err.message.includes('2 lần')
    );
  });

  it('enforces starts_at and expires_at strictly in Vietnam timezone (UTC+7)', () => {
    // 2026-05-31T16:59:59Z === 2026-05-31 23:59:59 UTC+7 -> chưa đến 2026-06-01 00:00:00
    assert.equal(formatDateTimeVietnam(new Date('2026-05-31T16:59:59Z')), '2026-05-31 23:59:59');
    assert.throws(
      () =>
        validateVoucherRow(baseVoucher, 500000, {
          now: new Date('2026-05-31T16:59:59Z'),
        }),
      (err) => err instanceof AppError && err.statusCode === 400
    );

    // 2026-05-31T17:00:00Z === 2026-06-01 00:00:00 UTC+7 -> đúng thời điểm mở mã
    assert.equal(formatDateTimeVietnam(new Date('2026-05-31T17:00:00Z')), '2026-06-01 00:00:00');
    assert.doesNotThrow(() => {
      validateVoucherRow(baseVoucher, 500000, {
        now: new Date('2026-05-31T17:00:00Z'),
      });
    });

    // 2026-06-30T16:59:59Z === 2026-06-30 23:59:59 UTC+7 -> giây cuối cùng còn hiệu lực
    assert.doesNotThrow(() => {
      validateVoucherRow(baseVoucher, 500000, {
        now: new Date('2026-06-30T16:59:59Z'),
      });
    });

    // 2026-06-30T17:00:00Z === 2026-07-01 00:00:00 UTC+7 -> đã hết hạn
    assert.throws(
      () =>
        validateVoucherRow(baseVoucher, 500000, {
          now: new Date('2026-06-30T17:00:00Z'),
        }),
      (err) => err instanceof AppError && err.statusCode === 400
    );

    // Parse date-only strings as midnight UTC+7
    const vnMidnight = parseDateInVietnamTz('2026-06-01');
    assert.equal(vnMidnight.toISOString(), '2026-05-31T17:00:00.000Z');
  });

  it('rejects calendar rollover, invalid hours, and out-of-range years in parseDateInVietnamTz / formatDateTimeVietnam', () => {
    for (const invalid of [
      '2026-02-31',
      '2026-02-29',
      '2026-06-01 25:00:00',
      '2026-06-01T24:00:00',
      '2026-06-01 12:60:00',
      '0500-01-01',
      '2101-01-01',
      '+010000-01-01',
    ]) {
      assert.equal(parseDateInVietnamTz(invalid), null, `Expected null for ${invalid}`);
      assert.equal(formatDateTimeVietnam(invalid), null, `Expected null for ${invalid}`);
    }

    // Valid leap-day datetime in Vietnam TZ
    const leapDate = parseDateInVietnamTz('2024-02-29 12:30:00');
    assert.ok(leapDate instanceof Date);
    assert.equal(leapDate.toISOString(), '2024-02-29T05:30:00.000Z');
    assert.equal(formatDateTimeVietnam('2024-02-29 12:30:00'), '2024-02-29 12:30:00');
  });
});
