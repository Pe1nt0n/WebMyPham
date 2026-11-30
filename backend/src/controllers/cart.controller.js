/**
 * Controller Giỏ hàng Lưu trữ Phía Máy chủ (/api/cart — Role: CUSTOMER)
 * Đồng bộ giỏ hàng theo tài khoản khách hàng, tự động đối soát giá bán, trạng thái và tồn kho thực tế.
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const { isNumericPrimitiveInput, safeRollback } = require('../utils/validators');

const MAX_CART_ITEMS = 50;

async function fetchNormalizedCartItems(userId, queryExecutor = pool) {
  const [rows] = await queryExecutor.query(
    `SELECT ci.product_id, p.name, p.price, p.image_url,
            p.stock_quantity, p.status, p.volume, p.skin_type,
            p.category_id, c.name AS category_name,
            b.name AS brand_name, ci.quantity
     FROM cart_items ci
     INNER JOIN products p ON p.id = ci.product_id
     INNER JOIN categories c ON c.id = p.category_id
     INNER JOIN brands b ON b.id = p.brand_id
     WHERE ci.user_id = ?
     ORDER BY ci.updated_at DESC, ci.product_id ASC`,
    [userId]
  );

  return rows.map((row) => ({
    product_id: Number(row.product_id),
    name: row.name,
    price: Number(row.price),
    image_url: row.image_url,
    stock_quantity: Number(row.stock_quantity),
    status: row.status,
    volume: row.volume,
    skin_type: row.skin_type,
    category_id: Number(row.category_id),
    category_name: row.category_name,
    brand_name: row.brand_name,
    quantity: Number(row.quantity),
  }));
}

/**
 * GET /api/cart — Lấy giỏ hàng hiện tại của khách hàng kèm dữ liệu sản phẩm mới nhất
 */
const getCart = asyncHandler(async (req, res) => {
  const items = await fetchNormalizedCartItems(req.user.id);
  return sendSuccess(res, 200, 'Lấy giỏ hàng thành công', { items });
});

/**
 * PUT /api/cart — Thay thế / đồng bộ giỏ hàng phía máy chủ kèm kiểm soát tồn kho & sản phẩm ẩn
 */
const syncCart = asyncHandler(async (req, res) => {
  const rawItems = req.body?.items;
  if (!Array.isArray(rawItems)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Danh sách sản phẩm giỏ hàng (items) phải là một mảng.');
  }
  if (rawItems.length > MAX_CART_ITEMS) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Giỏ hàng chỉ hỗ trợ tối đa ${MAX_CART_ITEMS} sản phẩm khác nhau.`
    );
  }

  const mergedMap = new Map();
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu mặt hàng trong giỏ không hợp lệ.');
    }
    if (!isNumericPrimitiveInput(item.product_id) || !isNumericPrimitiveInput(item.quantity)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Mỗi mặt hàng trong giỏ phải có product_id và quantity nguyên dương.'
      );
    }
    const productId = Number(
      typeof item.product_id === 'string' ? item.product_id.trim() : item.product_id
    );
    const quantity = Number(
      typeof item.quantity === 'string' ? item.quantity.trim() : item.quantity
    );
    if (
      !Number.isInteger(productId) ||
      productId <= 0 ||
      productId > 2147483647 ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      quantity > 100000
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Mỗi mặt hàng trong giỏ phải có product_id và quantity nguyên dương hợp lệ.'
      );
    }
    const nextQty = (mergedMap.get(productId) || 0) + quantity;
    if (nextQty > 100000) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Tổng số lượng mỗi sản phẩm trong giỏ không được vượt quá 100,000.'
      );
    }
    mergedMap.set(productId, nextQty);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Khóa dòng user để tuần tự hóa đồng bộ giỏ hàng của cùng 1 tài khoản, tránh deadlock InnoDB
    await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);

    const warnings = [];
    const validRows = [];

    if (mergedMap.size > 0) {
      const productIds = Array.from(mergedMap.keys());
      const [products] = await connection.query(
        'SELECT id, name, stock_quantity, status FROM products WHERE id IN (?)',
        [productIds]
      );
      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const [productId, requestedQty] of mergedMap.entries()) {
        const prod = productMap.get(productId);
        if (!prod || prod.status !== 'ACTIVE') {
          warnings.push(
            prod
              ? `Sản phẩm '${prod.name}' đã ngừng kinh doanh và được gỡ khỏi giỏ hàng.`
              : `Sản phẩm #${productId} không còn tồn tại và được gỡ khỏi giỏ hàng.`
          );
          continue;
        }
        const liveStock = Number(prod.stock_quantity);
        if (liveStock <= 0) {
          warnings.push(`Sản phẩm '${prod.name}' hiện đã hết hàng và được gỡ khỏi giỏ hàng.`);
          continue;
        }
        let finalQty = requestedQty;
        if (requestedQty > liveStock) {
          finalQty = liveStock;
          warnings.push(
            `Sản phẩm '${prod.name}' chỉ còn ${liveStock} trong kho, số lượng đã được điều chỉnh.`
          );
        }
        validRows.push([req.user.id, productId, finalQty]);
      }
    }

    await connection.query('DELETE FROM cart_items WHERE user_id = ?', [req.user.id]);

    if (validRows.length > 0) {
      await connection.query(
        'INSERT INTO cart_items (user_id, product_id, quantity) VALUES ?',
        [validRows]
      );
    }

    const items = await fetchNormalizedCartItems(req.user.id, connection);
    await connection.commit();

    return sendSuccess(res, 200, 'Đồng bộ giỏ hàng thành công', {
      items,
      warnings,
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * DELETE /api/cart — Xóa sạch giỏ hàng của khách hàng
 */
const clearCart = asyncHandler(async (req, res) => {
  await pool.query('DELETE FROM cart_items WHERE user_id = ?', [req.user.id]);
  return sendSuccess(res, 200, 'Đã xóa toàn bộ giỏ hàng.', { items: [] });
});

module.exports = {
  getCart,
  syncCart,
  clearCart,
};
