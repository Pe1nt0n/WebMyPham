/**
 * Controller Quản lý Danh mục & Thương hiệu Mỹ phẩm (/api/staff/categories, /api/staff/brands — Role: SALES_STAFF)
 * Cung cấp CRUD đầy đủ cho bảng categories & brands kèm kiểm tra trùng tên và chặn xóa khi còn sản phẩm liên kết (409 CONFLICT).
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const {
  readRequiredString,
  readOptionalString,
  parseStrictPositiveId,
  safeRollback,
} = require('../utils/validators');
const { recordAuditLog } = require('../utils/audit');

/**
 * GET /api/staff/categories — Danh sách danh mục kèm tổng số sản phẩm (cả ACTIVE & HIDDEN)
 */
const getStaffCategories = asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT c.id, c.name, c.description,
            COUNT(p.id) AS product_count
     FROM categories c
     LEFT JOIN products p ON p.category_id = c.id
     GROUP BY c.id, c.name, c.description
     ORDER BY c.id ASC`
  );

  const data = rows.map((row) => ({
    ...row,
    product_count: Number(row.product_count),
  }));

  return sendSuccess(res, 200, 'Lấy danh sách danh mục mỹ phẩm thành công', data);
});

/**
 * POST /api/staff/categories — Thêm danh mục mới
 */
const createCategory = asyncHandler(async (req, res) => {
  const errors = [];
  const name = readRequiredString(req.body?.name, 'Tên danh mục', 100, errors);
  const description = readOptionalString(req.body?.description, 'Mô tả danh mục', 255, errors);

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [dupRows] = await connection.query(
      'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) LIMIT 1',
      [name]
    );
    if (dupRows.length > 0) {
      throw new AppError(
        409,
        'DUPLICATE_ENTRY',
        `Danh mục '${name}' đã tồn tại trong hệ thống.`
      );
    }

    const [result] = await connection.query(
      'INSERT INTO categories (name, description) VALUES (?, ?)',
      [name, description]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'CATEGORY_CREATE',
      targetType: 'CATEGORY',
      targetId: result.insertId,
      details: `Tạo danh mục '${name}'`,
    });

    await connection.commit();
    return sendSuccess(res, 201, 'Thêm danh mục mỹ phẩm thành công', {
      id: result.insertId,
      name,
      description,
      product_count: 0,
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PUT /api/staff/categories/:id — Cập nhật thông tin danh mục
 */
const updateCategory = asyncHandler(async (req, res) => {
  const categoryId = parseStrictPositiveId(req.params.id, 'Mã danh mục không hợp lệ.');
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.query(
      'SELECT id, name, description FROM categories WHERE id = ? LIMIT 1 FOR UPDATE',
      [categoryId]
    );
    if (existingRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy danh mục cần cập nhật.');
    }

    const existing = existingRows[0];
    const errors = [];
    const name =
      req.body?.name !== undefined
        ? readRequiredString(req.body.name, 'Tên danh mục', 100, errors)
        : existing.name;
    const description =
      req.body?.description !== undefined
        ? readOptionalString(req.body.description, 'Mô tả danh mục', 255, errors)
        : existing.description;

    if (errors.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
    }

    const [dupRows] = await connection.query(
      'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id <> ? LIMIT 1',
      [name, categoryId]
    );
    if (dupRows.length > 0) {
      throw new AppError(
        409,
        'DUPLICATE_ENTRY',
        `Danh mục '${name}' đã tồn tại trong hệ thống.`
      );
    }

    await connection.query('UPDATE categories SET name = ?, description = ? WHERE id = ?', [
      name,
      description,
      categoryId,
    ]);

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'CATEGORY_UPDATE',
      targetType: 'CATEGORY',
      targetId: categoryId,
      details: `Cập nhật danh mục '${existing.name}' -> '${name}'`,
    });

    const [[countRow]] = await connection.query(
      'SELECT COUNT(*) AS product_count FROM products WHERE category_id = ?',
      [categoryId]
    );

    await connection.commit();
    return sendSuccess(res, 200, 'Cập nhật danh mục mỹ phẩm thành công', {
      id: categoryId,
      name,
      description,
      product_count: Number(countRow.product_count),
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * DELETE /api/staff/categories/:id — Xóa danh mục (chặn 409 CONFLICT nếu vẫn còn sản phẩm sử dụng)
 */
const deleteCategory = asyncHandler(async (req, res) => {
  const categoryId = parseStrictPositiveId(req.params.id, 'Mã danh mục không hợp lệ.');
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [catRows] = await connection.query(
      'SELECT id, name FROM categories WHERE id = ? FOR UPDATE',
      [categoryId]
    );
    if (catRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy danh mục cần xóa.');
    }

    const category = catRows[0];
    const [[usageRow]] = await connection.query(
      'SELECT COUNT(*) AS product_count FROM products WHERE category_id = ?',
      [categoryId]
    );
    const productCount = Number(usageRow.product_count);

    if (productCount > 0) {
      throw new AppError(
        409,
        'CONFLICT',
        `Không thể xóa danh mục '${category.name}' vì vẫn còn ${productCount} sản phẩm đang thuộc danh mục này.`
      );
    }

    await connection.query('DELETE FROM categories WHERE id = ?', [categoryId]);
    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'CATEGORY_DELETE',
      targetType: 'CATEGORY',
      targetId: categoryId,
      details: `Xóa danh mục '${category.name}'`,
    });
    await connection.commit();

    return sendSuccess(res, 200, 'Đã xóa danh mục mỹ phẩm thành công.', {
      id: categoryId,
      action: 'DELETED',
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * GET /api/staff/brands — Danh sách thương hiệu kèm xuất xứ, mô tả và tổng số sản phẩm
 */
const getStaffBrands = asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT b.id, b.name, b.origin, b.description,
            COUNT(p.id) AS product_count
     FROM brands b
     LEFT JOIN products p ON p.brand_id = b.id
     GROUP BY b.id, b.name, b.origin, b.description
     ORDER BY b.id ASC`
  );

  const data = rows.map((row) => ({
    ...row,
    product_count: Number(row.product_count),
  }));

  return sendSuccess(res, 200, 'Lấy danh sách thương hiệu thành công', data);
});

/**
 * POST /api/staff/brands — Thêm thương hiệu mới
 */
const createBrand = asyncHandler(async (req, res) => {
  const errors = [];
  const name = readRequiredString(req.body?.name, 'Tên thương hiệu', 100, errors);
  const origin = readOptionalString(req.body?.origin, 'Xuất xứ thương hiệu', 100, errors);
  const description = readOptionalString(req.body?.description, 'Mô tả thương hiệu', 255, errors);

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [dupRows] = await connection.query(
      'SELECT id FROM brands WHERE LOWER(name) = LOWER(?) LIMIT 1',
      [name]
    );
    if (dupRows.length > 0) {
      throw new AppError(
        409,
        'DUPLICATE_ENTRY',
        `Thương hiệu '${name}' đã tồn tại trong hệ thống.`
      );
    }

    const [result] = await connection.query(
      'INSERT INTO brands (name, origin, description) VALUES (?, ?, ?)',
      [name, origin, description]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'BRAND_CREATE',
      targetType: 'BRAND',
      targetId: result.insertId,
      details: `Tạo thương hiệu '${name}'${origin ? ` (${origin})` : ''}`,
    });

    await connection.commit();
    return sendSuccess(res, 201, 'Thêm thương hiệu mới thành công', {
      id: result.insertId,
      name,
      origin,
      description,
      product_count: 0,
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PUT /api/staff/brands/:id — Cập nhật thông tin thương hiệu
 */
const updateBrand = asyncHandler(async (req, res) => {
  const brandId = parseStrictPositiveId(req.params.id, 'Mã thương hiệu không hợp lệ.');
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.query(
      'SELECT id, name, origin, description FROM brands WHERE id = ? LIMIT 1 FOR UPDATE',
      [brandId]
    );
    if (existingRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy thương hiệu cần cập nhật.');
    }

    const existing = existingRows[0];
    const errors = [];
    const name =
      req.body?.name !== undefined
        ? readRequiredString(req.body.name, 'Tên thương hiệu', 100, errors)
        : existing.name;
    const origin =
      req.body?.origin !== undefined
        ? readOptionalString(req.body.origin, 'Xuất xứ thương hiệu', 100, errors)
        : existing.origin;
    const description =
      req.body?.description !== undefined
        ? readOptionalString(req.body.description, 'Mô tả thương hiệu', 255, errors)
        : existing.description;

    if (errors.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
    }

    const [dupRows] = await connection.query(
      'SELECT id FROM brands WHERE LOWER(name) = LOWER(?) AND id <> ? LIMIT 1',
      [name, brandId]
    );
    if (dupRows.length > 0) {
      throw new AppError(
        409,
        'DUPLICATE_ENTRY',
        `Thương hiệu '${name}' đã tồn tại trong hệ thống.`
      );
    }

    await connection.query('UPDATE brands SET name = ?, origin = ?, description = ? WHERE id = ?', [
      name,
      origin,
      description,
      brandId,
    ]);

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'BRAND_UPDATE',
      targetType: 'BRAND',
      targetId: brandId,
      details: `Cập nhật thương hiệu '${existing.name}' -> '${name}'`,
    });

    const [[countRow]] = await connection.query(
      'SELECT COUNT(*) AS product_count FROM products WHERE brand_id = ?',
      [brandId]
    );

    await connection.commit();
    return sendSuccess(res, 200, 'Cập nhật thương hiệu thành công', {
      id: brandId,
      name,
      origin,
      description,
      product_count: Number(countRow.product_count),
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * DELETE /api/staff/brands/:id — Xóa thương hiệu (chặn 409 CONFLICT nếu vẫn còn sản phẩm sử dụng)
 */
const deleteBrand = asyncHandler(async (req, res) => {
  const brandId = parseStrictPositiveId(req.params.id, 'Mã thương hiệu không hợp lệ.');
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [brandRows] = await connection.query(
      'SELECT id, name FROM brands WHERE id = ? FOR UPDATE',
      [brandId]
    );
    if (brandRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy thương hiệu cần xóa.');
    }

    const brand = brandRows[0];
    const [[usageRow]] = await connection.query(
      'SELECT COUNT(*) AS product_count FROM products WHERE brand_id = ?',
      [brandId]
    );
    const productCount = Number(usageRow.product_count);

    if (productCount > 0) {
      throw new AppError(
        409,
        'CONFLICT',
        `Không thể xóa thương hiệu '${brand.name}' vì vẫn còn ${productCount} sản phẩm đang thuộc thương hiệu này.`
      );
    }

    await connection.query('DELETE FROM brands WHERE id = ?', [brandId]);
    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'BRAND_DELETE',
      targetType: 'BRAND',
      targetId: brandId,
      details: `Xóa thương hiệu '${brand.name}'`,
    });
    await connection.commit();

    return sendSuccess(res, 200, 'Đã xóa thương hiệu thành công.', {
      id: brandId,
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
  getStaffCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getStaffBrands,
  createBrand,
  updateBrand,
  deleteBrand,
};
