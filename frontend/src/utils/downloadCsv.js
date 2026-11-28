/**
 * Đọc header không phân biệt chữ hoa/thường từ object headers thông thường hoặc AxiosHeaders.
 * @param {Record<string, any> | { get?: (name: string) => any } | null | undefined} headers
 * @param {string} name
 * @returns {string | undefined}
 */
function readHeader(headers, name) {
  if (!headers) return undefined;
  const target = String(name).toLowerCase();
  if (typeof headers.get === 'function') {
    const val = headers.get(target) ?? headers.get(name);
    if (val !== undefined && val !== null) return String(val);
  }
  if (typeof headers === 'object') {
    if (headers[target] !== undefined && headers[target] !== null) {
      return String(headers[target]);
    }
    const matchedKey = Object.keys(headers).find((key) => key.toLowerCase() === target);
    if (matchedKey && headers[matchedKey] !== undefined && headers[matchedKey] !== null) {
      return String(headers[matchedKey]);
    }
  }
  return undefined;
}

/**
 * Trích xuất tên tệp an toàn từ header Content-Disposition (hỗ trợ cả filename* UTF-8 và filename="...").
 * @param {string | null | undefined} contentDisposition
 * @returns {string | null}
 */
export function extractFilenameFromDisposition(contentDisposition) {
  if (!contentDisposition || typeof contentDisposition !== 'string') return null;

  const utf8Match = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i.exec(contentDisposition);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
      const sanitized = decoded.replace(/[/\\]/g, '').trim();
      if (sanitized) return sanitized;
    } catch {
      // Fall through to standard filename parameter
    }
  }

  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/i.exec(contentDisposition);
  if (quotedMatch?.[1]) {
    const sanitized = quotedMatch[1].replace(/[/\\]/g, '').trim();
    if (sanitized) return sanitized;
  }

  const plainMatch = /filename\s*=\s*([^;\r\n]+)/i.exec(contentDisposition);
  if (plainMatch?.[1]) {
    const sanitized = plainMatch[1].trim().replace(/^["']|["']$/g, '').replace(/[/\\]/g, '').trim();
    if (sanitized) return sanitized;
  }

  return null;
}

/**
 * Tạo và kích hoạt tải xuống tệp CSV từ dữ liệu Blob hoặc chuỗi trả về từ API.
 * @param {BlobPart} data
 * @param {string} filename
 */
export function downloadCsvBlob(data, filename) {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([data], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

/**
 * Gọi endpoint xuất CSV và kích hoạt tải xuống tệp tương ứng.
 * Đồng thời đọc header X-CSV-Truncated / X-CSV-Limit để cảnh báo nếu dữ liệu bị cắt ngưỡng dòng.
 * @param {import('axios').AxiosInstance} apiClient
 * @param {string} endpoint
 * @param {{ params?: Record<string, any>, filename?: string }} [options]
 * @returns {Promise<{ filename: string, truncated: boolean, limit: number | null }>}
 */
export async function downloadCsvFromApi(
  apiClient,
  endpoint,
  { params = {}, filename } = {}
) {
  const res = await apiClient.get(endpoint, {
    params,
    responseType: 'blob',
  });
  const headers = res?.headers || {};
  const headerFilename = extractFilenameFromDisposition(
    readHeader(headers, 'content-disposition')
  );
  const resolvedName =
    filename ||
    headerFilename ||
    `lumiere-export-${new Date().toISOString().slice(0, 10)}.csv`;

  downloadCsvBlob(res.data, resolvedName);

  const truncated =
    String(readHeader(headers, 'x-csv-truncated') ?? '')
      .trim()
      .toLowerCase() === 'true';
  const rawLimit = Number(readHeader(headers, 'x-csv-limit'));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;

  return {
    filename: resolvedName,
    truncated,
    limit,
  };
}
