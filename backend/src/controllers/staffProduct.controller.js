/**
 * Controller Quản lý Sản phẩm & Tồn kho dành cho Nhân viên Bán hàng (/api/staff/products)
 * Bao gồm: Tra cứu kho (cả ACTIVE & HIDDEN, lọc sắp hết hàng / hết hàng), thêm mới,
 * cập nhật thông tin / nhập kho (Transaction FOR UPDATE chống Lost Update),
 * và xóa an toàn bảo toàn khóa ngoại (Soft-Hide vs Hard-Delete).
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const {
  isValidProductImageUrl,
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
const { recordStockMovement, recordAuditLog } = require('../utils/audit');

const ALLOWED_PRODUCT_STATUSES = ['ACTIVE', 'HIDDEN'];
const ALLOWED_STOCK_FILTERS = ['out_of_stock', 'low_stock', 'in_stock'];
const UPLOAD_PRODUCTS_DIR = path.resolve(__dirname, '../../uploads/products');

async function cleanupOrphanProductImage(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/products/')) {
    return;
  }
  const filename = imageUrl.slice('/uploads/products/'.length);
  if (!filename || filename === '.gitkeep' || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return;
  }
  const targetPath = path.resolve(UPLOAD_PRODUCTS_DIR, filename);
  if (!targetPath.startsWith(`${UPLOAD_PRODUCTS_DIR}${path.sep}`)) {
    return;
  }
  const [[refRow]] = await pool.query(
    'SELECT COUNT(*) AS cnt FROM products WHERE image_url = ?',
    [imageUrl]
  );
  if (Number(refRow.cnt) > 0) {
    return;
  }
  try {
    await fs.promises.unlink(targetPath);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      console.error('[UPLOAD CLEANUP ERROR]:', err.message);
    }
  }
}

/**
 * Truy vấn đầy đủ 1 sản phẩm kèm tên danh mục & thương hiệu
 */
async function fetchProductDetailById(productId, queryExecutor = pool) {
  const [rows] = await queryExecutor.query(
    `SELECT p.id, p.name,
            p.category_id, c.name AS category_name,
            p.brand_id, b.name AS brand_name, b.origin AS brand_origin,
            p.price, p.stock_quantity, p.volume, p.skin_type,
            p.description, p.image_url, p.status, p.version, p.created_at
     FROM products p
     INNER JOIN categories c ON c.id = p.category_id
     INNER JOIN brands b ON b.id = p.brand_id
     WHERE p.id = ?
     LIMIT 1`,
    [productId]
  );
  if (rows.length === 0) return null;
  return {
    ...rows[0],
    price: Number(rows[0].price),
    stock_quantity: Number(rows[0].stock_quantity),
    version: Number(rows[0].version),
  };
}

/**
 * Kiểm tra sự tồn tại của danh mục và thương hiệu trước khi lưu sản phẩm
 */
async function verifyCategoryAndBrand(categoryId, brandId, queryExecutor = pool) {
  const [[category]] = await queryExecutor.query('SELECT id FROM categories WHERE id = ? LIMIT 1', [
    categoryId,
  ]);
  if (!category) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Danh mục mỹ phẩm được chọn không tồn tại.');
  }

  const [[brand]] = await queryExecutor.query('SELECT id FROM brands WHERE id = ? LIMIT 1', [
    brandId,
  ]);
  if (!brand) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thương hiệu mỹ phẩm được chọn không tồn tại.');
  }
}

/**
 * GET /api/staff/products — Danh sách toàn bộ mỹ phẩm trong kho (cả ACTIVE và HIDDEN)
 */
const getStaffProducts = asyncHandler(async (req, res) => {
  const { search, category_id, brand_id, status, stock_filter, sort } = req.query;
  const conditions = [];
  const params = [];

  if (search !== undefined && String(search).trim() !== '') {
    if (typeof search !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Từ khóa tìm kiếm không hợp lệ.');
    }
    const keyword = `%${escapeLikeKeyword(search, 200)}%`;
    conditions.push(
      "(p.name LIKE ? ESCAPE '\\\\' OR b.name LIKE ? ESCAPE '\\\\' OR c.name LIKE ? ESCAPE '\\\\')"
    );
    params.push(keyword, keyword, keyword);
  }

  if (category_id !== undefined && String(category_id).trim() !== '') {
    const catId = parseBoundedInt(category_id, 'Mã danh mục (category_id)', { min: 1 });
    conditions.push('p.category_id = ?');
    params.push(catId);
  }

  if (brand_id !== undefined && String(brand_id).trim() !== '') {
    const brId = parseBoundedInt(brand_id, 'Mã thương hiệu (brand_id)', { min: 1 });
    conditions.push('p.brand_id = ?');
    params.push(brId);
  }

  if (status !== undefined && String(status).trim() !== '') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!ALLOWED_PRODUCT_STATUSES.includes(normalizedStatus)) {
      throw new AppError(400, 'VALIDATION_ERROR', "Trạng thái sản phẩm chỉ nhận 'ACTIVE' hoặc 'HIDDEN'.");
    }
    conditions.push('p.status = ?');
    params.push(normalizedStatus);
  }

  if (stock_filter !== undefined && String(stock_filter).trim() !== '') {
    const sf = String(stock_filter).trim().toLowerCase();
    if (!ALLOWED_STOCK_FILTERS.includes(sf)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        "Bộ lọc tồn kho (stock_filter) chỉ chấp nhận 'out_of_stock', 'low_stock' hoặc 'in_stock'."
      );
    }
    if (sf === 'out_of_stock') {
      conditions.push('p.stock_quantity = 0');
    } else if (sf === 'low_stock') {
      conditions.push('(p.stock_quantity > 0 AND p.stock_quantity <= 5)');
    } else if (sf === 'in_stock') {
      conditions.push('p.stock_quantity > 5');
    }
  }

  let orderByClause = 'p.created_at DESC, p.id DESC';
  if (sort === 'price_asc') orderByClause = 'p.price ASC, p.id DESC';
  else if (sort === 'price_desc') orderByClause = 'p.price DESC, p.id DESC';
  else if (sort === 'stock_asc') orderByClause = 'p.stock_quantity ASC, p.id ASC';

  const pagination = parsePaginationParams(req.query);
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitSql = pagination.isPaginated ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = pagination.isPaginated
    ? [...params, pagination.limit, pagination.offset]
    : params;

  const [[[countRow]], [rows]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total
       FROM products p
       INNER JOIN categories c ON c.id = p.category_id
       INNER JOIN brands b ON b.id = p.brand_id
       ${whereSql}`,
      params
    ),
    pool.query(
      `SELECT p.id, p.name,
              p.category_id, c.name AS category_name,
              p.brand_id, b.name AS brand_name, b.origin AS brand_origin,
              p.price, p.stock_quantity, p.volume, p.skin_type,
              p.description, p.image_url, p.status, p.version, p.created_at
       FROM products p
       INNER JOIN categories c ON c.id = p.category_id
       INNER JOIN brands b ON b.id = p.brand_id
       ${whereSql}
       ORDER BY ${orderByClause}
       ${limitSql}`,
      queryParams
    ),
  ]);

  const data = rows.map((row) => ({
    ...row,
    price: Number(row.price),
    stock_quantity: Number(row.stock_quantity),
    version: Number(row.version),
  }));

  return sendSuccess(res, 200, 'Lấy danh sách tồn kho sản phẩm thành công', data, {
    pagination: buildPaginationMeta(countRow.total, pagination),
  });
});

/**
 * POST /api/staff/products — Thêm sản phẩm mỹ phẩm mới
 */
const createProduct = asyncHandler(async (req, res) => {
  const errors = [];

  const name = readRequiredString(req.body?.name, 'Tên sản phẩm mỹ phẩm', 200, errors);
  const categoryId = parseBoundedInt(req.body?.category_id, 'Danh mục mỹ phẩm', {
    min: 1,
    errors,
  });
  const brandId = parseBoundedInt(req.body?.brand_id, 'Thương hiệu mỹ phẩm', {
    min: 1,
    errors,
  });
  const price = parseFiniteNumber(req.body?.price, 'Giá bán sản phẩm', {
    min: 0,
    max: 9999999999.99,
    errors,
  });
  const stockQuantity =
    req.body?.stock_quantity !== undefined
      ? parseBoundedInt(req.body.stock_quantity, 'Số lượng tồn kho', {
          min: 0,
          max: 1000000,
          errors,
        })
      : 0;

  const volume = readOptionalString(req.body?.volume, 'Dung tích / Trọng lượng', 50, errors);
  const parsedSkinType = readOptionalString(req.body?.skin_type, 'Loại da phù hợp', 100, errors);
  const skinType = parsedSkinType || 'Mọi loại da';
  const description = readOptionalString(req.body?.description, 'Mô tả sản phẩm', 5000, errors);
  const imageUrl = readOptionalString(req.body?.image_url, 'Đường dẫn hình ảnh', 500, errors);

  if (imageUrl && !isValidProductImageUrl(imageUrl)) {
    errors.push(
      "Đường dẫn hình ảnh (image_url) phải bắt đầu bằng 'http://', 'https://' hoặc '/uploads/products/'."
    );
  }

  let status = 'ACTIVE';
  if (req.body?.status !== undefined && req.body?.status !== null) {
    if (typeof req.body.status !== 'string') {
      errors.push("Trạng thái sản phẩm chỉ chấp nhận 'ACTIVE' hoặc 'HIDDEN'.");
    } else if (req.body.status.trim() !== '') {
      status = req.body.status.trim().toUpperCase();
    }
  }
  if (!ALLOWED_PRODUCT_STATUSES.includes(status)) {
    errors.push("Trạng thái sản phẩm chỉ chấp nhận 'ACTIVE' hoặc 'HIDDEN'.");
  }

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await verifyCategoryAndBrand(categoryId, brandId, connection);

    const [result] = await connection.query(
      `INSERT INTO products
         (name, category_id, brand_id, price, stock_quantity, volume, skin_type, description, image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name,
        categoryId,
        brandId,
        price,
        stockQuantity,
        volume,
        skinType,
        description,
        imageUrl,
        status,
      ]
    );

    if (stockQuantity > 0) {
      await recordStockMovement(connection, {
        productId: result.insertId,
        actorId: req.user.id,
        stockBefore: 0,
        stockAfter: stockQuantity,
        reason: 'Khởi tạo tồn kho ban đầu khi tạo sản phẩm',
      });
    }

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'PRODUCT_CREATE',
      targetType: 'PRODUCT',
      targetId: result.insertId,
      details: `Tạo sản phẩm '${name}' (giá ${price}, tồn ${stockQuantity}, ${status})`,
    });

    const createdProduct = await fetchProductDetailById(result.insertId, connection);
    await connection.commit();
    return sendSuccess(res, 201, 'Thêm sản phẩm mới thành công', createdProduct);
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PUT /api/staff/products/:id — Cập nhật thông tin sản phẩm / nhập kho / đổi trạng thái hiển thị
 * Sử dụng Transaction + SELECT ... FOR UPDATE để chống Race Condition "Lost Update" ghi đè tồn kho
 * khi có nhân viên khác đang duyệt hoặc hủy đơn hàng chứa cùng sản phẩm.
 */
const updateProduct = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(req.params.id, 'Mã sản phẩm không hợp lệ.');

  // Kiểm tra sớm tham số optimistic locking (version) nếu client truyền lên
  let expectedVersion = null;
  if (
    req.body?.version !== undefined &&
    req.body?.version !== null &&
    String(req.body.version).trim() !== ''
  ) {
    expectedVersion = parseBoundedInt(req.body.version, 'Phiên bản sản phẩm (version)', {
      min: 1,
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Khóa bản ghi sản phẩm hiện tại để đọc giá trị mới nhất (chống Lost Update trên stock_quantity)
    const [lockedRows] = await connection.query(
      'SELECT * FROM products WHERE id = ? FOR UPDATE',
      [productId]
    );

    if (lockedRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm cần cập nhật.');
    }

    const existing = lockedRows[0];

    // Kiểm tra Optimistic Locking: chặn ghi đè nếu bản ghi đã bị sửa hoặc trừ/hoàn kho bởi thao tác khác
    if (expectedVersion !== null && Number(existing.version) !== expectedVersion) {
      throw new AppError(
        409,
        'CONFLICT',
        'Dữ liệu sản phẩm đã thay đổi bởi thao tác khác. Vui lòng tải lại trước khi lưu.'
      );
    }

    const errors = [];

    const name =
      req.body?.name !== undefined
        ? readRequiredString(req.body.name, 'Tên sản phẩm', 200, errors)
        : existing.name;

    const categoryId =
      req.body?.category_id !== undefined
        ? parseBoundedInt(req.body.category_id, 'Mã danh mục (category_id)', { min: 1, errors })
        : existing.category_id;

    const brandId =
      req.body?.brand_id !== undefined
        ? parseBoundedInt(req.body.brand_id, 'Mã thương hiệu (brand_id)', { min: 1, errors })
        : existing.brand_id;

    const price =
      req.body?.price !== undefined
        ? parseFiniteNumber(req.body.price, 'Giá bán sản phẩm', {
            min: 0,
            max: 9999999999.99,
            errors,
          })
        : Number(existing.price);

    const stockQuantity =
      req.body?.stock_quantity !== undefined
        ? parseBoundedInt(req.body.stock_quantity, 'Số lượng tồn kho', {
            min: 0,
            max: 1000000,
            errors,
          })
        : Number(existing.stock_quantity);

    const volume =
      req.body?.volume !== undefined
        ? readOptionalString(req.body.volume, 'Dung tích / Trọng lượng', 50, errors)
        : existing.volume;

    const skinType =
      req.body?.skin_type !== undefined
        ? readOptionalString(req.body.skin_type, 'Loại da phù hợp', 100, errors) || 'Mọi loại da'
        : existing.skin_type;

    const description =
      req.body?.description !== undefined
        ? readOptionalString(req.body.description, 'Mô tả sản phẩm', 5000, errors)
        : existing.description;

    const imageUrl =
      req.body?.image_url !== undefined
        ? readOptionalString(req.body.image_url, 'Đường dẫn hình ảnh', 500, errors)
        : existing.image_url;

    if (req.body?.image_url !== undefined && imageUrl && !isValidProductImageUrl(imageUrl)) {
      errors.push(
        "Đường dẫn hình ảnh (image_url) phải bắt đầu bằng 'http://', 'https://' hoặc '/uploads/products/'."
      );
    }

    let status = existing.status;
    if (req.body?.status !== undefined) {
      if (typeof req.body.status !== 'string' || !req.body.status.trim()) {
        errors.push("Trạng thái hiển thị chỉ chấp nhận 'ACTIVE' hoặc 'HIDDEN'.");
      } else {
        status = req.body.status.trim().toUpperCase();
        if (!ALLOWED_PRODUCT_STATUSES.includes(status)) {
          errors.push("Trạng thái hiển thị chỉ chấp nhận 'ACTIVE' hoặc 'HIDDEN'.");
        }
      }
    }

    if (errors.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
    }

    await verifyCategoryAndBrand(categoryId, brandId, connection);

    await connection.query(
      `UPDATE products
       SET name = ?, category_id = ?, brand_id = ?, price = ?, stock_quantity = ?,
           volume = ?, skin_type = ?, description = ?, image_url = ?, status = ?,
           version = version + 1
       WHERE id = ?`,
      [
        name,
        categoryId,
        brandId,
        price,
        stockQuantity,
        volume,
        skinType,
        description,
        imageUrl,
        status,
        productId,
      ]
    );

    const previousStock = Number(existing.stock_quantity);
    if (stockQuantity !== previousStock) {
      await recordStockMovement(connection, {
        productId,
        actorId: req.user.id,
        stockBefore: previousStock,
        stockAfter: stockQuantity,
        reason: 'Cập nhật tồn kho từ trang quản lý sản phẩm',
      });
    }

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'PRODUCT_UPDATE',
      targetType: 'PRODUCT',
      targetId: productId,
      details: `Cập nhật sản phẩm '${name}' (giá ${price}, tồn ${stockQuantity}, ${status})`,
    });

    const updatedProduct = await fetchProductDetailById(productId, connection);
    await connection.commit();

    if (existing.image_url && existing.image_url !== imageUrl) {
      await cleanupOrphanProductImage(existing.image_url);
    }

    return sendSuccess(res, 200, 'Cập nhật sản phẩm thành công', updatedProduct);
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PATCH /api/staff/products/:id/stock — Điều chỉnh tồn kho nguyên tử theo delta (+ nhập kho / - xuất điều chỉnh)
 * Sử dụng Transaction + SELECT ... FOR UPDATE để tuyệt đối không bao giờ gây Lost Update với luồng duyệt/hủy đơn.
 */
const adjustProductStock = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(req.params.id, 'Mã sản phẩm không hợp lệ.');

  const delta = parseBoundedInt(req.body?.delta, 'Số lượng điều chỉnh tồn kho (delta)', {
    min: -1000000,
    max: 1000000,
  });

  if (delta === 0) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Số lượng điều chỉnh tồn kho (delta) phải khác 0.'
    );
  }

  const reason = readOptionalString(req.body?.reason, 'Lý do điều chỉnh tồn kho', 255);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [lockedRows] = await connection.query(
      'SELECT id, name, stock_quantity, version FROM products WHERE id = ? FOR UPDATE',
      [productId]
    );

    if (lockedRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm cần điều chỉnh tồn kho.');
    }

    const current = lockedRows[0];
    const previousStock = Number(current.stock_quantity);
    const nextStock = previousStock + delta;

    if (nextStock < 0) {
      throw new AppError(
        400,
        'INSUFFICIENT_STOCK',
        `Không thể giảm tồn kho xuống âm: Sản phẩm '${current.name}' hiện chỉ còn ${previousStock} (delta: ${delta}).`
      );
    }

    if (nextStock > 1000000) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Số lượng tồn kho sau khi điều chỉnh vượt quá giới hạn tối đa 1,000,000.'
      );
    }

    await connection.query(
      'UPDATE products SET stock_quantity = stock_quantity + ?, version = version + 1 WHERE id = ?',
      [delta, productId]
    );

    await recordStockMovement(connection, {
      productId,
      actorId: req.user.id,
      stockBefore: previousStock,
      stockAfter: nextStock,
      reason: reason || (delta > 0 ? 'Nhập kho thủ công' : 'Điều chỉnh giảm tồn kho'),
    });

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'PRODUCT_STOCK_ADJUST',
      targetType: 'PRODUCT',
      targetId: productId,
      details: `Điều chỉnh tồn kho '${current.name}': ${previousStock} -> ${nextStock} (delta: ${delta > 0 ? `+${delta}` : delta})${reason ? ` | ${reason}` : ''}`,
    });

    const updatedProduct = await fetchProductDetailById(productId, connection);
    await connection.commit();

    return sendSuccess(res, 200, 'Điều chỉnh tồn kho sản phẩm thành công', {
      ...updatedProduct,
      previous_stock: previousStock,
      delta,
      reason,
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * DELETE /api/staff/products/:id — Xóa sản phẩm an toàn bảo toàn toàn vẹn Khóa ngoại (Foreign Key Safety)
 * Giải thích nghiệp vụ thuyết trình:
 *   - Khóa bản ghi sản phẩm (FOR UPDATE) để chống xung đột TOCTOU với đơn đặt hàng mới.
 *   - Nếu đã xuất hiện trong order_details (hoặc gặp ràng buộc khóa ngoại 1451) -> chuyển 'HIDDEN' (SOFT_HIDDEN).
 *   - Nếu chưa từng có giao dịch -> xóa vật lý (DELETED).
 */
const deleteProduct = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(req.params.id, 'Mã sản phẩm không hợp lệ.');

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [lockedRows] = await connection.query(
      'SELECT id, name, image_url FROM products WHERE id = ? FOR UPDATE',
      [productId]
    );

    if (lockedRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm cần xóa.');
    }

    const existing = lockedRows[0];

    const [[usageRow]] = await connection.query(
      'SELECT COUNT(*) AS count FROM order_details WHERE product_id = ?',
      [productId]
    );

    if (Number(usageRow.count) > 0) {
      await connection.query(
        "UPDATE products SET status = 'HIDDEN', version = version + 1 WHERE id = ?",
        [productId]
      );
      await recordAuditLog(connection, {
        actorId: req.user.id,
        action: 'PRODUCT_DELETE',
        targetType: 'PRODUCT',
        targetId: productId,
        details: `Ẩn sản phẩm '${existing.name}' (SOFT_HIDDEN) do đã phát sinh đơn hàng`,
      });
      await connection.commit();

      return sendSuccess(
        res,
        200,
        'Sản phẩm đã phát sinh trong đơn hàng nên được chuyển sang trạng thái Ẩn (HIDDEN) để bảo toàn lịch sử giao dịch.',
        {
          id: productId,
          action: 'SOFT_HIDDEN',
          status: 'HIDDEN',
        }
      );
    }

    try {
      await connection.query('DELETE FROM products WHERE id = ?', [productId]);
      await recordAuditLog(connection, {
        actorId: req.user.id,
        action: 'PRODUCT_DELETE',
        targetType: 'PRODUCT',
        targetId: productId,
        details: `Xóa vĩnh viễn sản phẩm '${existing.name}'`,
      });
      await connection.commit();

      if (existing.image_url) {
        await cleanupOrphanProductImage(existing.image_url);
      }

      return sendSuccess(res, 200, 'Đã xóa sản phẩm khỏi hệ thống.', {
        id: productId,
        action: 'DELETED',
      });
    } catch (delErr) {
      // Dự phòng nếu giao dịch đặt hàng đồng thời vừa chèn khóa ngoại (errno 1451)
      if (delErr && (delErr.code === 'ER_ROW_IS_REFERENCED_2' || delErr.errno === 1451)) {
        await connection.query(
          "UPDATE products SET status = 'HIDDEN', version = version + 1 WHERE id = ?",
          [productId]
        );
        await recordAuditLog(connection, {
          actorId: req.user.id,
          action: 'PRODUCT_DELETE',
          targetType: 'PRODUCT',
          targetId: productId,
          details: `Ẩn sản phẩm '${existing.name}' (SOFT_HIDDEN) do ràng buộc khóa ngoại`,
        });
        await connection.commit();

        return sendSuccess(
          res,
          200,
          'Sản phẩm đã phát sinh trong đơn hàng nên được chuyển sang trạng thái Ẩn (HIDDEN) để bảo toàn lịch sử giao dịch.',
          {
            id: productId,
            action: 'SOFT_HIDDEN',
            status: 'HIDDEN',
          }
        );
      }
      throw delErr;
    }
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * GET /api/staff/stock-movements?product_id=&page=&limit= — Sổ cái biến động tồn kho
 */
const getStockMovements = asyncHandler(async (req, res) => {
  const { product_id } = req.query;
  const conditions = [];
  const params = [];

  if (product_id !== undefined && String(product_id).trim() !== '') {
    const prodId = parseBoundedInt(product_id, 'Mã sản phẩm (product_id)', { min: 1 });
    conditions.push('sm.product_id = ?');
    params.push(prodId);
  }

  const pagination = parsePaginationParams(req.query);
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitSql = pagination.isPaginated ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = pagination.isPaginated
    ? [...params, pagination.limit, pagination.offset]
    : params;

  const [[[countRow]], [rows]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total FROM stock_movements sm ${whereSql}`, params),
    pool.query(
      `SELECT sm.id, sm.product_id, p.name AS product_name,
              sm.actor_id, u.full_name AS actor_name,
              sm.order_id, sm.change_amount, sm.stock_before, sm.stock_after,
              sm.reason, sm.created_at
       FROM stock_movements sm
       INNER JOIN products p ON p.id = sm.product_id
       LEFT JOIN users u ON u.id = sm.actor_id
       ${whereSql}
       ORDER BY sm.created_at DESC, sm.id DESC
       ${limitSql}`,
      queryParams
    ),
  ]);

  const data = rows.map((row) => ({
    ...row,
    change_amount: Number(row.change_amount),
    stock_before: Number(row.stock_before),
    stock_after: Number(row.stock_after),
  }));

  return sendSuccess(res, 200, 'Lấy lịch sử biến động tồn kho thành công', data, {
    pagination: buildPaginationMeta(countRow.total, pagination),
  });
});

module.exports = {
  getStaffProducts,
  createProduct,
  updateProduct,
  adjustProductStock,
  deleteProduct,
  getStockMovements,
};
