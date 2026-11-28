import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateShippingFee,
  formatCurrency,
  FREE_SHIPPING_THRESHOLD,
  getFulfillmentRank,
  getOrderStatusMeta,
  getPaymentStatusMeta,
  isSafeImageUrl,
  isValidEmail,
  isValidPhone,
  normalizePagination,
  STANDARD_SHIPPING_FEE,
} from '../../src/utils/format.js';

describe('formatCurrency', () => {
  it('formats standard VND amounts with vi-VN grouping and currency symbol', () => {
    assert.equal(formatCurrency(0), '0 ₫');
    assert.equal(formatCurrency(485000), '485.000 ₫');
    assert.equal(formatCurrency('1250000'), '1.250.000 ₫');
    assert.equal(formatCurrency(499000.6), '499.001 ₫');
  });

  it('returns "0 ₫" for non-finite or missing inputs', () => {
    assert.equal(formatCurrency(null), '0 ₫');
    assert.equal(formatCurrency(undefined), '0 ₫');
    assert.equal(formatCurrency(NaN), '0 ₫');
    assert.equal(formatCurrency('invalid'), '0 ₫');
    assert.equal(formatCurrency(Infinity), '0 ₫');
  });
});

describe('FREE_SHIPPING_THRESHOLD & calculateShippingFee', () => {
  it('exposes the synchronized 499,000 VND threshold', () => {
    assert.equal(FREE_SHIPPING_THRESHOLD, 499000);
    assert.equal(STANDARD_SHIPPING_FEE, 30000);
  });

  it('returns 0 for empty or negative subtotals', () => {
    assert.equal(calculateShippingFee(0), 0);
    assert.equal(calculateShippingFee(-50000), 0);
    assert.equal(calculateShippingFee(null), 0);
  });

  it('charges standard fee below threshold and freeship at or above threshold', () => {
    assert.equal(calculateShippingFee(1), STANDARD_SHIPPING_FEE);
    assert.equal(calculateShippingFee(FREE_SHIPPING_THRESHOLD - 1), STANDARD_SHIPPING_FEE);
    assert.equal(calculateShippingFee(FREE_SHIPPING_THRESHOLD), 0);
    assert.equal(calculateShippingFee(FREE_SHIPPING_THRESHOLD + 250000), 0);
  });
});

describe('isValidPhone', () => {
  it('accepts valid domestic and international phone formats (8–15 digits)', () => {
    assert.equal(isValidPhone('0912345678'), true);
    assert.equal(isValidPhone('+84 912 345 678'), true);
    assert.equal(isValidPhone('028.3822-1234'), true);
    assert.equal(isValidPhone('12345678'), true);
    assert.equal(isValidPhone('+123456789012345'), true);
  });

  it('rejects malformed, punctuation-only, out-of-range, or non-string values', () => {
    assert.equal(isValidPhone('--------'), false);
    assert.equal(isValidPhone('1234567'), false);
    assert.equal(isValidPhone('1234567890123456'), false);
    assert.equal(isValidPhone('09123abc78'), false);
    assert.equal(isValidPhone(''), false);
    assert.equal(isValidPhone('   '), false);
    assert.equal(isValidPhone(null), false);
    assert.equal(isValidPhone(912345678), false);
  });
});

describe('isValidEmail', () => {
  it('accepts standard email addresses with surrounding whitespace', () => {
    assert.equal(isValidEmail('user@example.com'), true);
    assert.equal(isValidEmail('  khach.hang+vip@lumiere.vn  '), true);
  });

  it('rejects invalid email formats and non-strings', () => {
    assert.equal(isValidEmail('invalid-email'), false);
    assert.equal(isValidEmail('user@domain'), false);
    assert.equal(isValidEmail('user name@example.com'), false);
    assert.equal(isValidEmail('@example.com'), false);
    assert.equal(isValidEmail(''), false);
    assert.equal(isValidEmail(undefined), false);
  });
});

describe('isSafeImageUrl', () => {
  it('allows http(s), relative internal paths, and safe raster base64 data URIs', () => {
    assert.equal(isSafeImageUrl('https://cdn.lumiere.vn/serum.webp'), true);
    assert.equal(isSafeImageUrl('http://localhost:5000/uploads/p1.jpg'), true);
    assert.equal(isSafeImageUrl('/images/product-1.png'), true);
    assert.equal(isSafeImageUrl('./assets/banner.jpg'), true);
    assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(isSafeImageUrl('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);
  });

  it('blocks XSS schemes, protocol-relative URLs, SVG data URIs, and empty values', () => {
    assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
    assert.equal(isSafeImageUrl('JAVASCRIPT:alert(1)'), false);
    assert.equal(isSafeImageUrl('//evil.example.com/track.png'), false);
    assert.equal(isSafeImageUrl('data:text/html;base64,PHNjcmlwdD4='), false);
    assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeImageUrl(''), false);
    assert.equal(isSafeImageUrl(null), false);
  });
});

describe('getOrderStatusMeta & getPaymentStatusMeta', () => {
  it('returns metadata for known order statuses and falls back to PENDING', () => {
    assert.equal(getOrderStatusMeta('APPROVED').value, 'APPROVED');
    assert.equal(getOrderStatusMeta('SHIPPING').value, 'SHIPPING');
    assert.equal(getOrderStatusMeta('DELIVERED').value, 'DELIVERED');
    assert.equal(getOrderStatusMeta('CANCELLED').value, 'CANCELLED');
    assert.equal(getOrderStatusMeta('UNKNOWN_STATUS').value, 'PENDING');
    assert.equal(getOrderStatusMeta(null).value, 'PENDING');
  });

  it('returns metadata for known payment statuses and falls back to UNPAID', () => {
    assert.equal(getPaymentStatusMeta('PAID').value, 'PAID');
    assert.equal(getPaymentStatusMeta('REFUNDED').value, 'REFUNDED');
    assert.equal(getPaymentStatusMeta('UNPAID').value, 'UNPAID');
    assert.equal(getPaymentStatusMeta('INVALID').value, 'UNPAID');
    assert.equal(getPaymentStatusMeta(undefined).value, 'UNPAID');
  });
});

describe('getFulfillmentRank', () => {
  it('maps fulfillment stages in ascending order and defaults unknown values to 1', () => {
    assert.equal(getFulfillmentRank('PENDING'), 1);
    assert.equal(getFulfillmentRank('APPROVED'), 2);
    assert.equal(getFulfillmentRank('SHIPPING'), 3);
    assert.equal(getFulfillmentRank('DELIVERED'), 4);
    assert.equal(getFulfillmentRank('CANCELLED'), 1);
    assert.equal(getFulfillmentRank(undefined), 1);
  });
});

describe('normalizePagination', () => {
  it('returns defaults when meta is missing or invalid', () => {
    assert.deepEqual(normalizePagination(null), {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
      total_pages: 1,
    });
    assert.deepEqual(normalizePagination(undefined, { page: 2, limit: 12, fallbackTotal: 5 }), {
      page: 2,
      limit: 12,
      total: 5,
      totalPages: 1,
      total_pages: 1,
    });
  });

  it('normalizes camelCase totalPages and snake_case total_pages consistently', () => {
    assert.deepEqual(
      normalizePagination({ page: 3, limit: 10, total: 42, totalPages: 5 }),
      { page: 3, limit: 10, total: 42, totalPages: 5, total_pages: 5 }
    );
    assert.deepEqual(
      normalizePagination({ page: '2', limit: '25', total: 0, total_pages: 0 }, { fallbackTotal: 99 }),
      { page: 2, limit: 25, total: 0, totalPages: 1, total_pages: 1 }
    );
  });
});
