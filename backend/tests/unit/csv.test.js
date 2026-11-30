const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_CSV_ROWS,
  escapeCsvCell,
  formatDateTimeCsv,
  buildCsv,
} = require('../../src/utils/csv');

describe('csv.js — RFC 4180 Escaping & Formula Injection Neutralization', () => {
  it('exports MAX_CSV_ROWS = 5000', () => {
    assert.equal(MAX_CSV_ROWS, 5000);
  });

  it('handles null, undefined, plain text, and numbers cleanly', () => {
    assert.equal(escapeCsvCell(null), '');
    assert.equal(escapeCsvCell(undefined), '');
    assert.equal(escapeCsvCell('Lumière Serum'), 'Lumière Serum');
    assert.equal(escapeCsvCell(485000), '485000');
  });

  it('neutralizes leading formula triggers (=, +, -, @, tab, CR, LF, and leading whitespace before triggers) with single quote', () => {
    assert.equal(escapeCsvCell("=CMD|'/C calc'!A0"), "'=CMD|'/C calc'!A0");
    assert.equal(escapeCsvCell('+SUM(1,2)'), "\"'+SUM(1,2)\"");
    assert.equal(escapeCsvCell('-2+3'), "'-2+3");
    assert.equal(escapeCsvCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
    assert.equal(escapeCsvCell('\t=1+1'), "'\t=1+1");
    assert.equal(escapeCsvCell('\r=1+1'), "\"'\r=1+1\"");
    assert.equal(escapeCsvCell('\n=1+1'), "\"'\n=1+1\"");
    assert.equal(escapeCsvCell('\nplain'), "\"'\nplain\"");
    assert.equal(escapeCsvCell(' =1+1'), "' =1+1");
    assert.equal(escapeCsvCell('  +cmd'), "'  +cmd");
    assert.equal(escapeCsvCell('   -2+3'), "'   -2+3");
    assert.equal(escapeCsvCell('  @SUM(A1)'), "'  @SUM(A1)");
  });

  it('wraps cells containing commas, quotes, or newlines per RFC 4180', () => {
    assert.equal(escapeCsvCell('45 Lê Lợi, Quận 1'), '"45 Lê Lợi, Quận 1"');
    assert.equal(escapeCsvCell('Son "Velvet" Matte'), '"Son ""Velvet"" Matte"');
    assert.equal(escapeCsvCell('Dòng 1\nDòng 2'), '"Dòng 1\nDòng 2"');
    assert.equal(escapeCsvCell('Dòng 1\r\nDòng 2'), '"Dòng 1\r\nDòng 2"');
  });

  it('prefixes UTF-8 BOM (\\uFEFF) and joins rows with CRLF in buildCsv', () => {
    const csv = buildCsv(
      ['Mã đơn', 'Khách hàng', 'Ghi chú'],
      [
        ['#1', '=HYPERLINK("http://evil")', 'Giao giờ hành chính, gọi trước'],
        ['#2', 'Nguyễn Thảo Vy', 'Bình thường'],
      ]
    );

    assert.equal(csv.charCodeAt(0), 0xfeff);
    const lines = csv.slice(1).split('\r\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[0], 'Mã đơn,Khách hàng,Ghi chú');
    assert.equal(
      lines[1],
      '#1,"\'=HYPERLINK(""http://evil"")","Giao giờ hành chính, gọi trước"'
    );
    assert.equal(lines[2], '#2,Nguyễn Thảo Vy,Bình thường');
  });

  it('formats dates in Vietnam UTC+7 timezone for CSV cells', () => {
    assert.equal(formatDateTimeCsv(null), '');
    assert.equal(formatDateTimeCsv(''), '');
    assert.equal(formatDateTimeCsv(new Date('2026-10-15T17:30:45Z')), '2026-10-16 00:30:45');
  });
});
