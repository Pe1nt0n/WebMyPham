/**
 * Controller Đánh giá Sản phẩm & Thống kê Điểm Rating (/api/products/:id/reviews)
 * Chỉ khách hàng đã mua và nhận hàng thành công (DELIVERED) mới được viết hoặc cập nhật đánh giá.
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/response');
const {
  parseStrictPositiveId,
  parseBoundedInt,
  readOptionalString,
} = require('../utils/validators');

async function fetchProductReviewData(productId, queryExecutor = pool) {
  const [rows] = await queryExecutor.query(
    `SELECT pr.id, pr.product_id, pr.user_id, u.full_name AS user_name,
            pr.order_id, pr.rating, pr.comment, pr.created_at, pr.updated_at
     FROM product_reviews pr
     INNER JOIN users u ON u.id = pr.user_id
     WHERE pr.product_id = ?
     ORDER BY pr.updated_at DESC, pr.id DESC`,
    [productId]
  );

  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;

  const reviews = rows.map((row) => {
    const rating = Number(row.rating);
    if (breakdown[rating] !== undefined) {
      breakdown[rating] += 1;
    }
    sum += rating;
    return {
      id: row.id,
      product_id: row.product_id,
      user_id: row.user_id,
      user_name: row.user_name,
      rating,
      comment: row.comment,
      created_at: row.created_at,
      updated_at: row.updated_at,
      verified_purchase: true,
    };
  });

  const reviewCount = reviews.length;
  const avgRating = reviewCount > 0 ? Math.round((sum / reviewCount) * 10) / 10 : 0;

  return {
    reviews,
    summary: {
      avg_rating: avgRating,
      review_count: reviewCount,
      breakdown,
    },
  };
}

/**
 * GET /api/products/:id/reviews — Lấy danh sách đánh giá & tóm tắt rating của sản phẩm (Public)
 */
const getProductReviews = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(
    req.params.id,
    'Không tìm thấy sản phẩm theo mã yêu cầu.'
  );

  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? LIMIT 1', [productId]);
  if (!product) {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm mỹ phẩm này.');
  }

  const data = await fetchProductReviewData(productId);
  return sendSuccess(res, 200, 'Lấy danh sách đánh giá sản phẩm thành công', data);
});

/**
 * POST /api/products/:id/reviews — Khách hàng tạo hoặc cập nhật đánh giá sản phẩm đã mua thành công (CUSTOMER)
 */
const upsertProductReview = asyncHandler(async (req, res) => {
  const productId = parseStrictPositiveId(
    req.params.id,
    'Không tìm thấy sản phẩm theo mã yêu cầu.'
  );

  const errors = [];
  const rating = parseBoundedInt(req.body?.rating, 'Số sao đánh giá (rating)', {
    min: 1,
    max: 5,
    errors,
  });
  const comment = readOptionalString(req.body?.comment, 'Nội dung đánh giá', 1000, errors);

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', errors[0], errors);
  }

  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? LIMIT 1', [productId]);
  if (!product) {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm mỹ phẩm này.');
  }

  // Xác minh khách hàng đã có ít nhất 1 đơn hàng DELIVERED chứa sản phẩm này
  const [deliveredRows] = await pool.query(
    `SELECT o.id AS order_id
     FROM orders o
     INNER JOIN order_details od ON od.order_id = o.id
     WHERE o.customer_id = ? AND o.status = 'DELIVERED' AND od.product_id = ?
     ORDER BY o.order_date DESC, o.id DESC
     LIMIT 1`,
    [req.user.id, productId]
  );

  if (deliveredRows.length === 0) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Chỉ khách hàng đã nhận hàng thành công mới có thể đánh giá sản phẩm này.'
    );
  }

  const verifiedOrderId = deliveredRows[0].order_id;

  const [existingRows] = await pool.query(
    'SELECT id FROM product_reviews WHERE product_id = ? AND user_id = ? LIMIT 1',
    [productId, req.user.id]
  );
  const isNew = existingRows.length === 0;

  await pool.query(
    `INSERT INTO product_reviews (product_id, user_id, order_id, rating, comment)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       order_id = VALUES(order_id),
       rating = VALUES(rating),
       comment = VALUES(comment),
       updated_at = CURRENT_TIMESTAMP`,
    [productId, req.user.id, verifiedOrderId, rating, comment]
  );

  const { reviews, summary } = await fetchProductReviewData(productId);
  const myReview = reviews.find((r) => r.user_id === req.user.id) || null;

  return sendSuccess(
    res,
    isNew ? 201 : 200,
    isNew ? 'Gửi đánh giá sản phẩm thành công.' : 'Cập nhật đánh giá sản phẩm thành công.',
    {
      review: myReview,
      summary,
    }
  );
});

module.exports = {
  getProductReviews,
  upsertProductReview,
};
