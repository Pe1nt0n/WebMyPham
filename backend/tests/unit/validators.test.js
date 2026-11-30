const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  isValidProductImageUrl,
  getPasswordValidationError,
  readRequiredString,
  readOptionalString,
  validatePhoneNumber,
  parseFiniteNumber,
  parseBoundedInt,
  parseStrictPositiveId,
  parsePaginationParams,
  buildPaginationMeta,
  escapeLikeKeyword,
} = require('../../src/utils/validators');
const AppError = require('../../src/utils/AppError');

describe('validators.js — Phone Number Validation', () => {
  it('accepts valid 8-15 digit phone numbers with standard separators', () => {
    assert.equal(validatePhoneNumber('0912345678', 'SĐT', { required: true }), '0912345678');
    assert.equal(
      validatePhoneNumber('+84 912-345.678', 'SĐT', { required: true }),
      '+84 912-345.678'
    );
    assert.equal(
      validatePhoneNumber('(028) 38123456', 'SĐT', { required: false }),
      '(028) 38123456'
    );
    assert.equal(validatePhoneNumber(undefined, 'SĐT', { required: false }), null);
    assert.equal(validatePhoneNumber('', 'SĐT', { required: false }), null);
  });

  it('rejects garbage strings, too-short, too-long, or missing required phones', () => {
    for (const invalid of ['abc', '--------', '1234567', '1234567890123456', '0912345abc']) {
      assert.throws(
        () => validatePhoneNumber(invalid, 'SĐT', { required: true }),
        (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
    assert.throws(
      () => validatePhoneNumber('', 'SĐT', { required: true }),
      (err) => err instanceof AppError && err.statusCode === 400
    );
  });
});

describe('validators.js — Strict Positive ID', () => {
  it('accepts valid decimal positive integers within INT32', () => {
    assert.equal(parseStrictPositiveId('1'), 1);
    assert.equal(parseStrictPositiveId(42), 42);
    assert.equal(parseStrictPositiveId('2147483647'), 2147483647);
  });

  it('rejects hex strings (0x1), zero, negative, float, overflow, and non-primitives', () => {
    for (const bad of ['0x1', '0', '-1', '1.5', '12abc', '2147483648', '', null, undefined, {}]) {
      assert.throws(
        () => parseStrictPositiveId(bad),
        (err) => err instanceof AppError && err.statusCode === 404 && err.code === 'NOT_FOUND'
      );
    }
  });
});

describe('validators.js — Pagination Bounds & Metadata', () => {
  it('returns unpaginated mode when neither page nor limit is supplied', () => {
    const p = parsePaginationParams({});
    assert.deepEqual(p, { isPaginated: false, page: 1, limit: null, offset: 0 });
    assert.deepEqual(buildPaginationMeta(12, p), {
      page: 1,
      limit: 12,
      total: 12,
      total_pages: 1,
    });
    assert.deepEqual(buildPaginationMeta(0, p), {
      page: 1,
      limit: 0,
      total: 0,
      total_pages: 0,
    });
  });

  it('calculates offset and total_pages accurately for valid page/limit', () => {
    const p = parsePaginationParams({ page: '3', limit: '10' });
    assert.deepEqual(p, { isPaginated: true, page: 3, limit: 10, offset: 20 });
    assert.deepEqual(buildPaginationMeta(25, p), {
      page: 3,
      limit: 10,
      total: 25,
      total_pages: 3,
    });

    // Defaults when only one param is passed
    assert.deepEqual(parsePaginationParams({ page: '2' }), {
      isPaginated: true,
      page: 2,
      limit: 20,
      offset: 20,
    });
    assert.deepEqual(parsePaginationParams({ limit: '5' }), {
      isPaginated: true,
      page: 1,
      limit: 5,
      offset: 0,
    });
  });

  it('rejects out-of-bounds page or limit values', () => {
    for (const q of [{ page: '0' }, { page: '-2' }, { limit: '0' }, { limit: '101' }, { page: 'abc' }]) {
      assert.throws(
        () => parsePaginationParams(q),
        (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
  });
});

describe('validators.js — Product Image URL Security', () => {
  it('accepts safe HTTPS/HTTP URLs and local /uploads/products/ paths', () => {
    assert.equal(isValidProductImageUrl('https://cdn.lumiere.vn/serum.jpg'), true);
    assert.equal(isValidProductImageUrl('http://localhost:5000/img/test.png'), true);
    assert.equal(isValidProductImageUrl('/uploads/products/a.png'), true);
    assert.equal(isValidProductImageUrl('/uploads/products/prod_2026-01.webp'), true);
  });

  it('rejects path traversal, non-image local extensions, javascript/data URLs, HTML-injection chars, and arbitrary paths', () => {
    assert.equal(isValidProductImageUrl('/uploads/../etc/passwd'), false);
    assert.equal(isValidProductImageUrl('/uploads/products/../secret.png'), false);
    assert.equal(isValidProductImageUrl('/uploads/products/sub/a.png'), false);
    assert.equal(isValidProductImageUrl('/uploads/products/xss.svg'), false);
    assert.equal(isValidProductImageUrl('/uploads/products/shell.html'), false);
    assert.equal(isValidProductImageUrl('/uploads/products/a.gif'), false);
    assert.equal(isValidProductImageUrl('https://cdn.lumiere.vn/img.png"><script>alert(1)</script>'), false);
    assert.equal(isValidProductImageUrl("https://cdn.lumiere.vn/img.png' onclick=alert(1)"), false);
    assert.equal(isValidProductImageUrl('https://cdn.lumiere.vn/<bad>.png'), false);
    assert.equal(isValidProductImageUrl('https://cdn.lumiere.vn/a>b.png'), false);
    assert.equal(isValidProductImageUrl('http://'), false);
    assert.equal(isValidProductImageUrl('javascript:alert(1)'), false);
    assert.equal(isValidProductImageUrl('data:image/png;base64,AAA'), false);
    assert.equal(isValidProductImageUrl(''), false);
    assert.equal(isValidProductImageUrl(null), false);
  });
});

describe('validators.js — Password, String & Number Bounds', () => {
  it('validates password length and 72-byte bcrypt UTF-8 limit', () => {
    assert.equal(getPasswordValidationError('123456'), null);
    assert.equal(getPasswordValidationError('a'.repeat(72)), null);
    assert.ok(getPasswordValidationError('12345'));
    assert.ok(getPasswordValidationError('      '));
    assert.ok(getPasswordValidationError('a'.repeat(73)));
    // 25 Vietnamese 3-byte chars = 75 UTF-8 bytes > 72 bytes
    assert.ok(getPasswordValidationError('ệ'.repeat(25)));
    assert.ok(getPasswordValidationError(123456));
    assert.ok(getPasswordValidationError({}));
  });

  it('enforces required/optional string bounds and trimming', () => {
    assert.equal(readRequiredString('  Serum B5  ', 'Tên', 20), 'Serum B5');
    assert.throws(() => readRequiredString('   ', 'Tên', 20), AppError);
    assert.throws(() => readRequiredString('a'.repeat(21), 'Tên', 20), AppError);
    assert.throws(() => readRequiredString(123, 'Tên', 20), AppError);

    assert.equal(readOptionalString(undefined, 'Ghi chú', 10), null);
    assert.equal(readOptionalString('   ', 'Ghi chú', 10), null);
    assert.equal(readOptionalString('  OK  ', 'Ghi chú', 10), 'OK');
    assert.throws(() => readOptionalString('12345678901', 'Ghi chú', 10), AppError);
  });

  it('rejects Infinity, NaN, empty strings, and booleans in numeric parsers & escapes LIKE wildcards', () => {
    assert.equal(parseFiniteNumber('485000.556', 'Giá'), 485000.56);
    assert.throws(() => parseFiniteNumber('Infinity', 'Giá'), AppError);
    assert.throws(() => parseFiniteNumber('', 'Giá'), AppError);
    assert.throws(() => parseFiniteNumber(null, 'Giá'), AppError);
    assert.throws(() => parseBoundedInt(1.5, 'SL'), AppError);
    assert.equal(escapeLikeKeyword('10% _test\\'), '10\\% \\_test\\\\');
  });
});
