/**
 * Controller Quản lý & Áp dụng Mã Giảm Giá (/api/vouchers/* & /api/staff/vouchers/*)
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const {
  readRequiredString,
  readOptionalString,
  parseFiniteNumber,
  parseBoundedInt,
  parseStrictPositiveId,
  parsePaginationParams,
  buildPaginationMeta,
  escapeLikeKeyword,
  safeRollback,
} = require('../utils/validators');
const { recordAuditLog } = require('../utils/audit');
const {
  parseDateInVietnamTz,
  formatDateTimeVietnam,
  formatVoucher,
  validateVoucherRow,
  calculateOrderPricing,
} = require('../utils/pricing');

const VOUCHER_CODE_REGEX = /^[A-Z0-9_-]{3,40}$/;
const ALLOWED_DISCOUNT_TYPES = ['PERCENT', 'FIXED'];
const ALLOWED_VOUCHER_STATUSES = ['ACTIVE', 'INACTIVE'];

function parseOptionalDateTime(raw, fieldLabel, errors) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  if (typeof raw !== 'string') {
    errors.push(`${fieldLabel} không hợp lệ.`);
    return null;
  }
  const formatted = formatDateTimeVietnam(raw.trim());
  if (!formatted) {
    errors.push(`${fieldLabel} không đúng định dạng ngày giờ hợp lệ.`);
    return null;
  }
  return formatted;
}

/**
 * GET /api/vouchers/public — Danh sách mã giảm giá công khai đang còn hiệu lực & lượt dùng
 */
const getPublicVouchers = asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT *
     FROM vouchers
     WHERE status = 'ACTIVE'
       AND (starts_at IS NULL OR starts_at <= NOW())
       AND (expires_at IS NULL OR expires_at >= NOW())
       AND (usage_limit IS NULL OR used_count < usage_limit)
     ORDER BY min_order_amount ASC, id ASC`
  );

  return sendSuccess(
    res,
    200,
    'Lấy danh sách mã giảm giá khả dụng thành công',
    rows.map(formatVoucher)
  );
});

/**
 * POST /api/vouchers/validate — Kiểm tra mã giảm giá & tính thử tổng tiền đơn hàng (Public)
 */
const validateVoucher = asyncHandler(async (req, res) => {
  const errors = [];
  const rawCode = readRequiredString(req.body?.code, 'Mã giảm giá', 40, errors);
  const subtotal = parseFiniteNumber(req.body?.subtotal, 'Tạm tính đơn hàng (subtotal)', {
    min: 0,
    max: 9999999999.99,
    errors,
  });

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const normalizedCode = rawCode.toUpperCase();
  const [rows] = await pool.query('SELECT * FROM vouchers WHERE code = ? LIMIT 1', [
    normalizedCode,
  ]);

  const voucher = rows[0] || null;
  let userUsedCount = null;
  if (
    req.user &&
    voucher &&
    voucher.per_user_limit !== null &&
    voucher.per_user_limit !== undefined
  ) {
    const [[usageRow]] = await pool.query(
      "SELECT COUNT(*) AS used_count FROM orders WHERE customer_id = ? AND voucher_code = ? AND status <> 'CANCELLED'",
      [req.user.id, voucher.code]
    );
    userUsedCount = Number(usageRow.used_count || 0);
  }
  validateVoucherRow(voucher, subtotal, { userUsedCount });

  const pricing = calculateOrderPricing(subtotal, voucher);

  return sendSuccess(res, 200, `Áp dụng mã giảm giá ${voucher.code} thành công.`, {
    voucher: formatVoucher(voucher),
    ...pricing,
  });
});

/**
 * GET /api/staff/vouchers — Danh sách toàn bộ mã giảm giá cho nhân viên (SALES_STAFF)
 */
const getStaffVouchers = asyncHandler(async (req, res) => {
  const { status, search } = req.query;
  const conditions = [];
  const params = [];

  if (status !== undefined && String(status).trim() !== '') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!ALLOWED_VOUCHER_STATUSES.includes(normalizedStatus)) {
      throw new AppError(400, 'VALIDATION_ERROR', "Trạng thái voucher chỉ nhận 'ACTIVE' hoặc 'INACTIVE'.");
    }
    conditions.push('status = ?');
    params.push(normalizedStatus);
  }

  if (search !== undefined && String(search).trim() !== '') {
    if (typeof search !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Từ khóa tìm kiếm voucher không hợp lệ.');
    }
    const keyword = `%${escapeLikeKeyword(search, 100)}%`;
    conditions.push("(code LIKE ? ESCAPE '\\\\' OR description LIKE ? ESCAPE '\\\\')");
    params.push(keyword, keyword);
  }

  const pagination = parsePaginationParams(req.query);
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitSql = pagination.isPaginated ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = pagination.isPaginated
    ? [...params, pagination.limit, pagination.offset]
    : params;

  const [[[countRow]], [rows]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total FROM vouchers ${whereSql}`, params),
    pool.query(
      `SELECT * FROM vouchers ${whereSql} ORDER BY created_at DESC, id DESC ${limitSql}`,
      queryParams
    ),
  ]);

  return sendSuccess(res, 200, 'Lấy danh sách mã giảm giá thành công', rows.map(formatVoucher), {
    pagination: buildPaginationMeta(countRow.total, pagination),
  });
});

/**
 * POST /api/staff/vouchers — Tạo mới mã giảm giá (SALES_STAFF)
 */
const createVoucher = asyncHandler(async (req, res) => {
  const errors = [];

  const rawCode = readRequiredString(req.body?.code, 'Mã giảm giá (code)', 40, errors);
  const code = rawCode.toUpperCase();
  if (code && !VOUCHER_CODE_REGEX.test(code)) {
    errors.push("Mã giảm giá chỉ gồm 3–40 ký tự chữ in hoa, chữ số, '_' hoặc '-'.");
  }

  const description = readOptionalString(req.body?.description, 'Mô tả mã giảm giá', 255, errors);

  const discountType =
    typeof req.body?.discount_type === 'string'
      ? req.body.discount_type.trim().toUpperCase()
      : '';
  if (!ALLOWED_DISCOUNT_TYPES.includes(discountType)) {
    errors.push("Loại giảm giá (discount_type) chỉ chấp nhận 'PERCENT' hoặc 'FIXED'.");
  }

  const discountValue = parseFiniteNumber(req.body?.discount_value, 'Giá trị giảm giá', {
    min: 0.01,
    max: discountType === 'PERCENT' ? 100 : 9999999999.99,
    errors,
  });

  const minOrderAmount =
    req.body?.min_order_amount !== undefined &&
    req.body?.min_order_amount !== null &&
    String(req.body.min_order_amount).trim() !== ''
      ? parseFiniteNumber(req.body.min_order_amount, 'Giá trị đơn hàng tối thiểu', {
          min: 0,
          max: 9999999999.99,
          errors,
        })
      : 0;

  let maxDiscountAmount = null;
  if (
    req.body?.max_discount_amount !== undefined &&
    req.body?.max_discount_amount !== null &&
    String(req.body.max_discount_amount).trim() !== ''
  ) {
    maxDiscountAmount = parseFiniteNumber(req.body.max_discount_amount, 'Mức giảm tối đa', {
      min: 0.01,
      max: 9999999999.99,
      errors,
    });
  }

  let usageLimit = null;
  if (
    req.body?.usage_limit !== undefined &&
    req.body?.usage_limit !== null &&
    String(req.body.usage_limit).trim() !== ''
  ) {
    usageLimit = parseBoundedInt(req.body.usage_limit, 'Giới hạn lượt sử dụng', {
      min: 1,
      max: 2147483647,
      errors,
    });
  }

  let perUserLimit = null;
  if (
    req.body?.per_user_limit !== undefined &&
    req.body?.per_user_limit !== null &&
    String(req.body.per_user_limit).trim() !== ''
  ) {
    perUserLimit = parseBoundedInt(req.body.per_user_limit, 'Giới hạn lượt mỗi khách hàng', {
      min: 1,
      max: 2147483647,
      errors,
    });
  }

  const startsAt = parseOptionalDateTime(req.body?.starts_at, 'Thời gian bắt đầu', errors);
  const expiresAt = parseOptionalDateTime(req.body?.expires_at, 'Thời gian kết thúc', errors);
  const startsAtDate = parseDateInVietnamTz(startsAt);
  const expiresAtDate = parseDateInVietnamTz(expiresAt);
  if (startsAtDate && expiresAtDate && startsAtDate > expiresAtDate) {
    errors.push('Thời gian bắt đầu không được lớn hơn thời gian kết thúc.');
  }

  let status = 'ACTIVE';
  if (req.body?.status !== undefined && req.body?.status !== null && String(req.body.status).trim() !== '') {
    if (typeof req.body.status !== 'string') {
      errors.push("Trạng thái voucher chỉ chấp nhận 'ACTIVE' hoặc 'INACTIVE'.");
    } else {
      status = req.body.status.trim().toUpperCase();
      if (!ALLOWED_VOUCHER_STATUSES.includes(status)) {
        errors.push("Trạng thái voucher chỉ chấp nhận 'ACTIVE' hoặc 'INACTIVE'.");
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [dupRows] = await connection.query('SELECT id FROM vouchers WHERE code = ? LIMIT 1', [code]);
    if (dupRows.length > 0) {
      throw new AppError(409, 'DUPLICATE_ENTRY', `Mã giảm giá '${code}' đã tồn tại trong hệ thống.`);
    }

    const [result] = await connection.query(
      `INSERT INTO vouchers
         (code, description, discount_type, discount_value, min_order_amount, max_discount_amount, usage_limit, per_user_limit, starts_at, expires_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        code,
        description,
        discountType,
        discountValue,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit,
        perUserLimit,
        startsAt,
        expiresAt,
        status,
      ]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'VOUCHER_CREATE',
      targetType: 'VOUCHER',
      targetId: result.insertId,
      details: `Tạo mã giảm giá '${code}' (${discountType}: ${discountValue})`,
    });

    const [[created]] = await connection.query('SELECT * FROM vouchers WHERE id = ?', [
      result.insertId,
    ]);
    await connection.commit();
    return sendSuccess(res, 201, 'Tạo mã giảm giá thành công.', formatVoucher(created));
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PUT /api/staff/vouchers/:id — Cập nhật mã giảm giá (SALES_STAFF)
 */
const updateVoucher = asyncHandler(async (req, res) => {
  const voucherId = parseStrictPositiveId(req.params.id, 'Mã voucher không hợp lệ.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.query(
      'SELECT * FROM vouchers WHERE id = ? FOR UPDATE',
      [voucherId]
    );
    if (existingRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy mã giảm giá cần cập nhật.');
    }
    const existing = existingRows[0];

    const errors = [];

    const code =
      req.body?.code !== undefined
        ? readRequiredString(req.body.code, 'Mã giảm giá (code)', 40, errors).toUpperCase()
        : existing.code;
    if (code && !VOUCHER_CODE_REGEX.test(code)) {
      errors.push("Mã giảm giá chỉ gồm 3–40 ký tự chữ in hoa, chữ số, '_' hoặc '-'.");
    }

    const description =
      req.body?.description !== undefined
        ? readOptionalString(req.body.description, 'Mô tả mã giảm giá', 255, errors)
        : existing.description;

    let discountType = existing.discount_type;
    if (req.body?.discount_type !== undefined) {
      discountType =
        typeof req.body.discount_type === 'string'
          ? req.body.discount_type.trim().toUpperCase()
          : '';
      if (!ALLOWED_DISCOUNT_TYPES.includes(discountType)) {
        errors.push("Loại giảm giá (discount_type) chỉ chấp nhận 'PERCENT' hoặc 'FIXED'.");
      }
    }

    const discountValue =
      req.body?.discount_value !== undefined
        ? parseFiniteNumber(req.body.discount_value, 'Giá trị giảm giá', {
            min: 0.01,
            max: discountType === 'PERCENT' ? 100 : 9999999999.99,
            errors,
          })
        : Number(existing.discount_value);

    if (discountType === 'PERCENT' && discountValue > 100) {
      errors.push('Giá trị giảm giá theo phần trăm không được vượt quá 100%.');
    }

    const minOrderAmount =
      req.body?.min_order_amount !== undefined
        ? parseFiniteNumber(req.body.min_order_amount, 'Giá trị đơn hàng tối thiểu', {
            min: 0,
            max: 9999999999.99,
            errors,
          })
        : Number(existing.min_order_amount);

    let maxDiscountAmount =
      existing.max_discount_amount !== null ? Number(existing.max_discount_amount) : null;
    if (req.body?.max_discount_amount !== undefined) {
      if (
        req.body.max_discount_amount === null ||
        String(req.body.max_discount_amount).trim() === ''
      ) {
        maxDiscountAmount = null;
      } else {
        maxDiscountAmount = parseFiniteNumber(req.body.max_discount_amount, 'Mức giảm tối đa', {
          min: 0.01,
          max: 9999999999.99,
          errors,
        });
      }
    }

    let usageLimit = existing.usage_limit !== null ? Number(existing.usage_limit) : null;
    if (req.body?.usage_limit !== undefined) {
      if (req.body.usage_limit === null || String(req.body.usage_limit).trim() === '') {
        usageLimit = null;
      } else {
        usageLimit = parseBoundedInt(req.body.usage_limit, 'Giới hạn lượt sử dụng', {
          min: 1,
          max: 2147483647,
          errors,
        });
      }
    }

    if (
      usageLimit !== null &&
      Number.isInteger(usageLimit) &&
      usageLimit < Number(existing.used_count || 0)
    ) {
      errors.push(
        `Giới hạn lượt sử dụng (${usageLimit}) không được nhỏ hơn số lượt đã sử dụng hiện tại (${existing.used_count}).`
      );
    }

    let perUserLimit = existing.per_user_limit !== null ? Number(existing.per_user_limit) : null;
    if (req.body?.per_user_limit !== undefined) {
      if (req.body.per_user_limit === null || String(req.body.per_user_limit).trim() === '') {
        perUserLimit = null;
      } else {
        perUserLimit = parseBoundedInt(req.body.per_user_limit, 'Giới hạn lượt mỗi khách hàng', {
          min: 1,
          max: 2147483647,
          errors,
        });
      }
    }

    const startsAt =
      req.body?.starts_at !== undefined
        ? parseOptionalDateTime(req.body.starts_at, 'Thời gian bắt đầu', errors)
        : existing.starts_at;
    const expiresAt =
      req.body?.expires_at !== undefined
        ? parseOptionalDateTime(req.body.expires_at, 'Thời gian kết thúc', errors)
        : existing.expires_at;

    const startsAtDate = parseDateInVietnamTz(startsAt);
    const expiresAtDate = parseDateInVietnamTz(expiresAt);
    if (startsAtDate && expiresAtDate && startsAtDate > expiresAtDate) {
      errors.push('Thời gian bắt đầu không được lớn hơn thời gian kết thúc.');
    }

    let status = existing.status;
    if (req.body?.status !== undefined) {
      if (typeof req.body.status !== 'string' || !req.body.status.trim()) {
        errors.push("Trạng thái voucher chỉ chấp nhận 'ACTIVE' hoặc 'INACTIVE'.");
      } else {
        status = req.body.status.trim().toUpperCase();
        if (!ALLOWED_VOUCHER_STATUSES.includes(status)) {
          errors.push("Trạng thái voucher chỉ chấp nhận 'ACTIVE' hoặc 'INACTIVE'.");
        }
      }
    }

    if (errors.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
    }

    if (code !== existing.code) {
      const [orderRefRows] = await connection.query(
        'SELECT id FROM orders WHERE voucher_code = ? LIMIT 1',
        [existing.code]
      );
      if (Number(existing.used_count || 0) > 0 || orderRefRows.length > 0) {
        throw new AppError(
          409,
          'CONFLICT',
          'Không thể đổi mã giảm giá đã có đơn hàng sử dụng. Vui lòng chuyển trạng thái sang INACTIVE và tạo mã mới.'
        );
      }
    }

    const [dupRows] = await connection.query(
      'SELECT id FROM vouchers WHERE code = ? AND id <> ? LIMIT 1',
      [code, voucherId]
    );
    if (dupRows.length > 0) {
      throw new AppError(409, 'DUPLICATE_ENTRY', `Mã giảm giá '${code}' đã tồn tại trong hệ thống.`);
    }

    await connection.query(
      `UPDATE vouchers
       SET code = ?, description = ?, discount_type = ?, discount_value = ?,
           min_order_amount = ?, max_discount_amount = ?, usage_limit = ?, per_user_limit = ?,
           starts_at = ?, expires_at = ?, status = ?
       WHERE id = ?`,
      [
        code,
        description,
        discountType,
        discountValue,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit,
        perUserLimit,
        startsAt,
        expiresAt,
        status,
        voucherId,
      ]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'VOUCHER_UPDATE',
      targetType: 'VOUCHER',
      targetId: voucherId,
      details: `Cập nhật mã giảm giá '${code}' (${discountType}: ${discountValue}, ${status})`,
    });

    const [[updated]] = await connection.query('SELECT * FROM vouchers WHERE id = ?', [voucherId]);
    await connection.commit();
    return sendSuccess(res, 200, 'Cập nhật mã giảm giá thành công.', formatVoucher(updated));
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * DELETE /api/staff/vouchers/:id — Xóa mã giảm giá (SALES_STAFF)
 */
const deleteVoucher = asyncHandler(async (req, res) => {
  const voucherId = parseStrictPositiveId(req.params.id, 'Mã voucher không hợp lệ.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id, code, used_count FROM vouchers WHERE id = ? FOR UPDATE',
      [voucherId]
    );
    if (rows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy mã giảm giá cần xóa.');
    }

    const voucher = rows[0];
    const [orderRefRows] = await connection.query(
      'SELECT id FROM orders WHERE voucher_code = ? LIMIT 1',
      [voucher.code]
    );
    if (Number(voucher.used_count || 0) > 0 || orderRefRows.length > 0) {
      throw new AppError(
        409,
        'CONFLICT',
        'Không thể xóa mã giảm giá đã có đơn hàng sử dụng. Vui lòng chuyển trạng thái sang INACTIVE để ngừng áp dụng.'
      );
    }

    await connection.query('DELETE FROM vouchers WHERE id = ?', [voucherId]);
    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'VOUCHER_DELETE',
      targetType: 'VOUCHER',
      targetId: voucherId,
      details: `Xóa mã giảm giá '${voucher.code}'`,
    });

    await connection.commit();
    return sendSuccess(res, 200, 'Đã xóa mã giảm giá thành công.', {
      id: voucherId,
      action: 'DELETED',
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

module.exports = {
  getPublicVouchers,
  validateVoucher,
  getStaffVouchers,
  createVoucher,
  updateVoucher,
  deleteVoucher,
};
