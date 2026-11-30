const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const AppError = require('../../src/utils/AppError');
const {
  createRateLimiter,
  passwordResetRateLimiter,
} = require('../../src/middlewares/rateLimit.middleware');
const {
  notFoundHandler,
  globalErrorHandler,
} = require('../../src/middlewares/error.middleware');

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
}

function invokeLimiter(limiter, ip = '10.0.0.1') {
  const req = { ip };
  const res = createMockRes();
  let nextErr = undefined;
  let nextCalled = false;
  limiter(req, res, (err) => {
    nextCalled = true;
    nextErr = err;
  });
  return { res, nextCalled, nextErr };
}

describe('rateLimit.middleware.js — Hardening, NaN Fallback, 429 & maxEntries', () => {
  it('enforces 429 RATE_LIMIT_EXCEEDED with RateLimit & Retry-After headers', () => {
    const limiter = createRateLimiter({
      keyPrefix: 'test-429',
      windowMsResolver: () => 60000,
      maxResolver: () => 2,
    });

    const r1 = invokeLimiter(limiter, '192.168.1.10');
    assert.equal(r1.nextCalled, true);
    assert.equal(r1.nextErr, undefined);
    assert.equal(r1.res.headers['ratelimit-limit'], '2');
    assert.equal(r1.res.headers['ratelimit-remaining'], '1');

    const r2 = invokeLimiter(limiter, '192.168.1.10');
    assert.equal(r2.nextErr, undefined);
    assert.equal(r2.res.headers['ratelimit-remaining'], '0');

    const r3 = invokeLimiter(limiter, '192.168.1.10');
    assert.ok(r3.nextErr instanceof AppError);
    assert.equal(r3.nextErr.statusCode, 429);
    assert.equal(r3.nextErr.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(Number(r3.res.headers['retry-after']) >= 1);
  });

  it('does not fail open when resolvers or env vars evaluate to NaN / invalid', () => {
    const nanLimiter = createRateLimiter({
      keyPrefix: 'test-nan',
      windowMsResolver: () => Number('not-a-number'),
      maxResolver: () => Number('not-a-number'),
    });

    const first = invokeLimiter(nanLimiter, '10.1.1.1');
    assert.equal(first.nextErr, undefined);
    assert.equal(first.res.headers['ratelimit-limit'], '30');

    // Granular limiter with invalid env var must fall back to defaultMax (10), not NaN
    const prevEnv = process.env.PASSWORD_RESET_RATE_LIMIT_MAX;
    process.env.PASSWORD_RESET_RATE_LIMIT_MAX = 'invalid_nan';
    try {
      const probe = invokeLimiter(passwordResetRateLimiter, '10.99.99.99');
      assert.equal(probe.nextErr, undefined);
      assert.equal(probe.res.headers['ratelimit-limit'], '10');
    } finally {
      if (prevEnv === undefined) {
        delete process.env.PASSWORD_RESET_RATE_LIMIT_MAX;
      } else {
        process.env.PASSWORD_RESET_RATE_LIMIT_MAX = prevEnv;
      }
    }
  });

  it('enforces maxEntries cap by evicting oldest IP buckets', () => {
    const limiter = createRateLimiter({
      keyPrefix: 'test-cap',
      windowMsResolver: () => 60000,
      maxResolver: () => 1,
      maxEntries: 2,
    });

    // IP A uses its 1 allowed request
    assert.equal(invokeLimiter(limiter, '1.1.1.1').nextErr, undefined);
    // IP A is now rate-limited
    assert.equal(invokeLimiter(limiter, '1.1.1.1').nextErr?.statusCode, 429);

    // IP B and IP C fill and evict oldest bucket (IP A)
    assert.equal(invokeLimiter(limiter, '2.2.2.2').nextErr, undefined);
    assert.equal(invokeLimiter(limiter, '3.3.3.3').nextErr, undefined);

    // Because IP A was evicted when IP C was inserted, IP A gets a fresh bucket
    const afterEvict = invokeLimiter(limiter, '1.1.1.1');
    assert.equal(afterEvict.nextErr, undefined);
    assert.equal(afterEvict.res.headers['ratelimit-remaining'], '0');
  });
});

describe('error.middleware.js — Structured Error Mapping', () => {
  it('notFoundHandler forwards 404 NOT_FOUND AppError', () => {
    let forwarded = null;
    notFoundHandler({ method: 'GET', originalUrl: '/api/missing' }, {}, (err) => {
      forwarded = err;
    });
    assert.ok(forwarded instanceof AppError);
    assert.equal(forwarded.statusCode, 404);
    assert.equal(forwarded.code, 'NOT_FOUND');
  });

  it('maps MySQL errnos (1062, 1213, 1406, 1451, 1452), malformed JSON, and 413 cleanly', () => {
    const cases = [
      { err: { code: 'ER_DUP_ENTRY', errno: 1062 }, status: 409, code: 'DUPLICATE_ENTRY' },
      { err: { code: 'ER_LOCK_DEADLOCK', errno: 1213 }, status: 409, code: 'CONFLICT' },
      { err: { code: 'ER_DATA_TOO_LONG', errno: 1406 }, status: 400, code: 'VALIDATION_ERROR' },
      { err: { code: 'ER_ROW_IS_REFERENCED_2', errno: 1451 }, status: 409, code: 'CONFLICT' },
      { err: { code: 'ER_NO_REFERENCED_ROW_2', errno: 1452 }, status: 400, code: 'VALIDATION_ERROR' },
      { err: { type: 'entity.too.large', status: 413 }, status: 413, code: 'PAYLOAD_TOO_LARGE' },
    ];

    for (const tc of cases) {
      const res = createMockRes();
      globalErrorHandler(tc.err, {}, res, () => {});
      assert.equal(res.statusCode, tc.status, `Expected HTTP ${tc.status} for ${tc.code}`);
      assert.equal(res.body.success, false);
      assert.equal(res.body.code, tc.code);
    }

    // Malformed JSON SyntaxError from express.json()
    const syntaxErr = new SyntaxError('Unexpected token } in JSON');
    syntaxErr.status = 400;
    syntaxErr.body = '{bad';
    const jsonRes = createMockRes();
    globalErrorHandler(syntaxErr, {}, jsonRes, () => {});
    assert.equal(jsonRes.statusCode, 400);
    assert.equal(jsonRes.body.code, 'VALIDATION_ERROR');
  });
});

describe('config/env.js — NODE_ENV Normalization & Production Guardrails', () => {
  const envModulePath = path.resolve(__dirname, '../../src/config/env.js');

  it('normalizes whitespace/case in NODE_ENV (" production " -> IS_PRODUCTION = true)', () => {
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `const env = require(${JSON.stringify(envModulePath)}); console.log(JSON.stringify({ NODE_ENV: env.NODE_ENV, IS_PRODUCTION: env.IS_PRODUCTION }));`,
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: ' production ',
          JWT_SECRET: 'a_very_strong_production_secret_key_over_32_chars_2026',
          DB_PASSWORD: 'prod_secure_password',
        },
        encoding: 'utf8',
      }
    );
    const parsed = JSON.parse(out.trim());
    assert.equal(parsed.NODE_ENV, 'production');
    assert.equal(parsed.IS_PRODUCTION, true);
  });

  it('fails fast when NODE_ENV=" production " uses weak JWT_SECRET', () => {
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ['-e', `require(${JSON.stringify(envModulePath)})`],
          {
            env: {
              ...process.env,
              NODE_ENV: ' production ',
              JWT_SECRET: 'short',
              DB_PASSWORD: 'prod_secure_password',
            },
            stdio: 'pipe',
          }
        ),
      /SECURITY CONFIG/
    );
  });
});
