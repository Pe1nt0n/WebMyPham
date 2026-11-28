/**
 * Controller Danh sách Yêu thích (/api/wishlist — Role: CUSTOMER)
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const { parseStrictPositiveId } = require('../utils/validators');

async function fetchWishlistProductIds(userId) {
  const [rows] = await pool.query(
    `SELECT w.product_id
     FROM wishlists w
     INNER JOIN products p ON p.id = w.product_id
     WHERE w.user_id = ? AND p.status = 'ACTIVE'
     ORDER BY w.created_at DESC, w.product_id DESC`,
    [userId]
  );
  return rows.map((r) => Number(r.product_id));
}

/**
 * GET /api/wishlist — Danh sách sản phẩm yêu thích kèm điểm đánh giá trung bình
 */
const getWishlist = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.id, p.name,
            p.category_id, c.name AS category_name,
            p.brand_id, b.name AS brand_name, b.origin AS brand_origin,
            p.price, p.stock_quantity, p.volume, p.skin_type,
            p.description, p.image_url, p.status, p.version, p.created_at,
            COALESCE(rev.avg_rating, 0) AS avg_rating,
            COALESCE(rev.review_count, 0) AS review_count,
            w.created_at AS wishlisted_at
     FROM wishlists w
     INNER JOIN products p ON p.id = w.product_id
     INNER JOIN categories c ON c.id = p.category_id
     INNER JOIN brands b ON b.id = p.brand_id
     LEFT JOIN (
       SELECT product_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
       FROM product_reviews
       GROUP BY product_id
     ) rev ON rev.product_id = p.id
     WHERE w.user_id = ? AND p.status = 'ACTIVE'
     ORDER BY w.created_at DESC, p.id DESC`,
    [req.user.id]
  );

  const items = rows.map((row) => ({
    ...row,
    price: Number(row.price),
    stock_quantity: Number(row.stock_quantity),
    version: Number(row.version),
    avg_rating: Number(row.avg_rating),
    review_count: Number(row.review_count),
  }));

  const productIds = items.map((item) => item.id);

  return sendSuccess(res, 200, 'Lấy danh sách yêu thích thành công', {
    items,
    product_ids: productIds,
  });
});

/**
 * POST /api/wishlist/:productId — Thêm sản phẩm vào danh sách yêu thích (idempotent)
 */
const addToWishlist = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(
    req.params.productId,
    'Không tìm thấy sản phẩm theo mã yêu cầu.'
  );

  const [[product]] = await pool.query(
    "SELECT id FROM products WHERE id = ? AND status = 'ACTIVE' LIMIT 1",
    [productId]
  );
  if (!product) {
    throw new AppError(404, 'NOT_FOUND', 'Sản phẩm không tồn tại hoặc đã ngừng kinh doanh.');
  }

  await pool.query(
    'INSERT IGNORE INTO wishlists (user_id, product_id) VALUES (?, ?)',
    [req.user.id, productId]
  );

  const productIds = await fetchWishlistProductIds(req.user.id);
  return sendSuccess(res, 200, 'Đã thêm sản phẩm vào danh sách yêu thích.', {
    product_id: productId,
    product_ids: productIds,
  });
});

/**
 * DELETE /api/wishlist/:productId — Gỡ sản phẩm khỏi danh sách yêu thích
 */
const removeFromWishlist = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(
    req.params.productId,
    'Không tìm thấy sản phẩm theo mã yêu cầu.'
  );

  await pool.query('DELETE FROM wishlists WHERE user_id = ? AND product_id = ?', [
    req.user.id,
    productId,
  ]);

  const productIds = await fetchWishlistProductIds(req.user.id);
  return sendSuccess(res, 200, 'Đã gỡ sản phẩm khỏi danh sách yêu thích.', {
    product_id: productId,
    product_ids: productIds,
  });
});

module.exports = {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
};
