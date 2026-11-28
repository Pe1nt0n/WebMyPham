import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  downloadCsvBlob,
  downloadCsvFromApi,
  extractFilenameFromDisposition,
} from '../../src/utils/downloadCsv.js';

describe('extractFilenameFromDisposition', () => {
  it('extracts quoted and unquoted filenames safely', () => {
    assert.equal(
      extractFilenameFromDisposition('attachment; filename="orders-2026-11.csv"'),
      'orders-2026-11.csv'
    );
    assert.equal(
      extractFilenameFromDisposition('attachment; filename=revenue-report.csv'),
      'revenue-report.csv'
    );
  });

  it('decodes RFC 5987 UTF-8 filename* and strips path separators', () => {
    assert.equal(
      extractFilenameFromDisposition(
        "attachment; filename*=UTF-8''lumiere%20bao-cao-2026.csv"
      ),
      'lumiere bao-cao-2026.csv'
    );
    assert.equal(
      extractFilenameFromDisposition('attachment; filename="../secret/orders.csv"'),
      '..secretorders.csv'
    );
  });

  it('returns null when Content-Disposition is missing or malformed', () => {
    assert.equal(extractFilenameFromDisposition(null), null);
    assert.equal(extractFilenameFromDisposition(''), null);
    assert.equal(extractFilenameFromDisposition('inline'), null);
  });
});

describe('downloadCsvBlob & downloadCsvFromApi', () => {
  let originalWindow;
  let originalDocument;
  let createdBlobs;
  let createdAnchors;
  let revokedUrls;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    createdBlobs = [];
    createdAnchors = [];
    revokedUrls = [];

    globalThis.window = {
      URL: {
        createObjectURL(blob) {
          createdBlobs.push(blob);
          return `blob:mock-${createdBlobs.length}`;
        },
        revokeObjectURL(url) {
          revokedUrls.push(url);
        },
      },
    };

    globalThis.document = {
      body: {
        appended: [],
        appendChild(node) {
          this.appended.push(node);
        },
      },
      createElement(tag) {
        const node = {
          tag,
          href: '',
          download: '',
          clicked: false,
          removed: false,
          click() {
            this.clicked = true;
          },
          remove() {
            this.removed = true;
          },
        };
        createdAnchors.push(node);
        return node;
      },
    };
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }
  });

  it('wraps string CSV data in a Blob and triggers anchor download + URL cleanup', () => {
    downloadCsvBlob('id,total\n1,499000', 'sample.csv');

    assert.equal(createdBlobs.length, 1);
    assert.equal(createdBlobs[0] instanceof Blob, true);
    assert.equal(createdAnchors.length, 1);
    assert.equal(createdAnchors[0].download, 'sample.csv');
    assert.equal(createdAnchors[0].href, 'blob:mock-1');
    assert.equal(createdAnchors[0].clicked, true);
    assert.equal(createdAnchors[0].removed, true);
    assert.deepEqual(revokedUrls, ['blob:mock-1']);
  });

  it('downloads CSV from API using explicit filename and returns non-truncated metadata', async () => {
    const calls = [];
    const blobData = new Blob(['col1,col2\na,b'], { type: 'text/csv' });
    const mockApi = {
      async get(endpoint, config) {
        calls.push({ endpoint, config });
        return {
          data: blobData,
          headers: {
            'content-disposition': 'attachment; filename="ignored-by-explicit.csv"',
            'x-csv-truncated': 'false',
            'x-csv-limit': '5000',
          },
        };
      },
    };

    const result = await downloadCsvFromApi(mockApi, '/staff/orders/export-csv', {
      params: { status: 'DELIVERED' },
      filename: 'explicit-orders.csv',
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].endpoint, '/staff/orders/export-csv');
    assert.deepEqual(calls[0].config, {
      params: { status: 'DELIVERED' },
      responseType: 'blob',
    });
    assert.equal(createdBlobs[0], blobData);
    assert.equal(createdAnchors[0].download, 'explicit-orders.csv');
    assert.deepEqual(result, {
      filename: 'explicit-orders.csv',
      truncated: false,
      limit: 5000,
    });
  });

  it('extracts filename from Content-Disposition and detects x-csv-truncated=true', async () => {
    const mockApi = {
      async get() {
        return {
          data: 'id,amount\n1,100000',
          headers: {
            'Content-Disposition': 'attachment; filename="lumiere-orders-cap.csv"',
            'X-CSV-Truncated': 'true',
            'X-CSV-Limit': '5000',
          },
        };
      },
    };

    const result = await downloadCsvFromApi(mockApi, '/staff/orders/export-csv');

    assert.equal(createdAnchors[0].download, 'lumiere-orders-cap.csv');
    assert.deepEqual(result, {
      filename: 'lumiere-orders-cap.csv',
      truncated: true,
      limit: 5000,
    });
  });

  it('supports AxiosHeaders-style .get() and falls back to default dated filename', async () => {
    const headerMap = new Map([
      ['x-csv-truncated', 'true'],
      ['x-csv-limit', '2500'],
    ]);
    const mockApi = {
      async get() {
        return {
          data: 'id\n1',
          headers: {
            get: (key) => headerMap.get(String(key).toLowerCase()),
          },
        };
      },
    };

    const result = await downloadCsvFromApi(mockApi, '/staff/reports/export-csv');

    assert.match(result.filename, /^lumiere-export-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.equal(createdAnchors[0].download, result.filename);
    assert.equal(result.truncated, true);
    assert.equal(result.limit, 2500);
  });
});
