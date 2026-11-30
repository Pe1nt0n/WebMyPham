/**
 * Tiện ích kết xuất CSV chuẩn RFC 4180 kèm UTF-8 BOM (\uFEFF) để Excel hiển thị chuẩn tiếng Việt.
 */

const MAX_CSV_ROWS = 5000;

function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }
  let str = String(value);
  // Chống CSV Formula Injection (Excel / Google Sheets / LibreOffice)
  // Bắt cả ký tự điều khiển đầu chuỗi (\t, \r, \n) và khoảng trắng dẫn trước ký tự công thức (=, +, -, @)
  if (/^[\t\r\n]|^\s*[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDateTimeCsv(value) {
  if (!value) return '';
  const dateObj = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dateObj.getTime())) {
    return String(value);
  }
  const vnTime = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = vnTime.getUTCFullYear();
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const hh = String(vnTime.getUTCHours()).padStart(2, '0');
  const mi = String(vnTime.getUTCMinutes()).padStart(2, '0');
  const ss = String(vnTime.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function buildCsv(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

module.exports = {
  MAX_CSV_ROWS,
  escapeCsvCell,
  formatDateTimeCsv,
  buildCsv,
};
