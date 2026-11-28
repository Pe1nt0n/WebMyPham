const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { parseFlexibleDate, parseDateRange } = require('../../src/utils/dateParser');
const AppError = require('../../src/utils/AppError');

describe('dateParser.js — Flexible Calendar Date Parsing', () => {
  it('returns null for empty / undefined / null inputs', () => {
    assert.equal(parseFlexibleDate(undefined), null);
    assert.equal(parseFlexibleDate(null), null);
    assert.equal(parseFlexibleDate(''), null);
    assert.equal(parseFlexibleDate('   '), null);
  });

  it('parses ISO (YYYY-MM-DD) and Vietnamese (DD/MM/YYYY, DD-MM-YYYY) formats', () => {
    assert.equal(parseFlexibleDate('2026-09-05'), '2026-09-05');
    assert.equal(parseFlexibleDate('2026-9-5'), '2026-09-05');
    assert.equal(parseFlexibleDate('05/09/2026'), '2026-09-05');
    assert.equal(parseFlexibleDate('5-9-2026'), '2026-09-05');
  });

  it('handles leap years accurately (accepts 2024/2000 Feb 29, rejects 2026/1900 Feb 29)', () => {
    assert.equal(parseFlexibleDate('2024-02-29'), '2024-02-29');
    assert.equal(parseFlexibleDate('29/02/2024'), '2024-02-29');
    assert.equal(parseFlexibleDate('2000-02-29'), '2000-02-29');

    for (const nonLeap of ['2026-02-29', '29/02/2026', '2025-02-29', '1900-02-29']) {
      assert.throws(
        () => parseFlexibleDate(nonLeap),
        (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
  });

  it('rejects impossible calendar dates, out-of-range years, and malformed strings', () => {
    for (const bad of [
      '2026-02-31',
      '31/04/2026',
      '2026-13-01',
      '2026-00-10',
      '1969-12-31',
      '2101-01-01',
      'not-a-date',
      '2026/99/99',
    ]) {
      assert.throws(
        () => parseFlexibleDate(bad),
        (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
  });
});

describe('dateParser.js — Date Range Validation', () => {
  it('accepts valid ranges, equal dates, and one-sided ranges', () => {
    assert.deepEqual(parseDateRange('01/09/2026', '30/09/2026'), {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
    assert.deepEqual(parseDateRange('2026-09-15', '2026-09-15'), {
      fromDate: '2026-09-15',
      toDate: '2026-09-15',
    });
    assert.deepEqual(parseDateRange('2026-09-01', undefined), {
      fromDate: '2026-09-01',
      toDate: null,
    });
    assert.deepEqual(parseDateRange(undefined, '2026-09-30'), {
      fromDate: null,
      toDate: '2026-09-30',
    });
  });

  it('rejects inverted ranges where from_date > to_date', () => {
    assert.throws(
      () => parseDateRange('2026-10-01', '2026-09-30'),
      (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => parseDateRange('15/10/2026', '14/10/2026'),
      (err) => err instanceof AppError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
  });
});
