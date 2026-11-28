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
  parsePaginationParams,
  buildPaginationMeta,
  readOptionalString,
} = require('../utils/validators');

async function fetchProductReviewSummary(productId, queryExecutor = pool) {
  const [[aggRow]] = await queryExecutor.query(
    `SELECT COUNT(*) AS review_count,
            COALESCE(ROUND(AVG(rating), 1), 0) AS avg_rating,
            COALESCE(SUM(rating = 5), 0) AS r5,
            COALESCE(SUM(rating = 4), 0) AS r4,
            COALESCE(SUM(rating = 3), 0) AS r3,
            COALESCE(SUM(rating = 2), 0) AS r2,
            COALESCE(SUM(rating = 1), 0) AS r1
     FROM product_reviews
     WHERE product_id = ?`,
    [productId]
  );

  return {
    avg_rating: Number(aggRow.avg_rating || 0),
    review_count: Number(aggRow.review_count || 0),
    breakdown: {
      5: Number(aggRow.r5 || 0),
      4: Number(aggRow.r4 || 0),
      3: Number(aggRow.r3 || 0),
      2: Number(aggRow.r2 || 0),
      1: Number(aggRow.r1 || 0),
    },
  };
}

function mapReviewRow(row) {
  return {
    id: row.id,
    product_id: row.product_id,
    user_id: row.user_id,
    user_name: row.user_name,
    rating: Number(row.rating),
    comment: row.comment,
    created_at: row.created_at,
    updated_at: row.updated_at,
    verified_purchase: true,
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

  const [[product]] = await pool.query(
    "SELECT id FROM products WHERE id = ? AND status = 'ACTIVE' LIMIT 1",
    [productId]
  );
  if (!product) {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm mỹ phẩm này.');
  }

  const pagination = parsePaginationParams(req.query);
  const limitSql = pagination.isPaginated ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = pagination.isPaginated
    ? [productId, pagination.limit, pagination.offset]
    : [productId];

  const [summary, [rows]] = await Promise.all([
    fetchProductReviewSummary(productId),
    pool.query(
      `SELECT pr.id, pr.product_id, pr.user_id, u.full_name AS user_name,
              pr.order_id, pr.rating, pr.comment, pr.created_at, pr.updated_at
       FROM product_reviews pr
       INNER JOIN users u ON u.id = pr.user_id
       WHERE pr.product_id = ?
       ORDER BY pr.updated_at DESC, pr.id DESC
       ${limitSql}`,
      queryParams
    ),
  ]);

  return sendSuccess(
    res,
    200,
    'Lấy danh sách đánh giá sản phẩm thành công',
    {
      reviews: rows.map(mapReviewRow),
      summary,
    },
    {
      pagination: buildPaginationMeta(summary.review_count, pagination),
    }
  );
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

  const [[product]] = await pool.query(
    "SELECT id FROM products WHERE id = ? AND status = 'ACTIVE' LIMIT 1",
    [productId]
  );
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

  const [summary, [myRows]] = await Promise.all([
    fetchProductReviewSummary(productId),
    pool.query(
      `SELECT pr.id, pr.product_id, pr.user_id, u.full_name AS user_name,
              pr.order_id, pr.rating, pr.comment, pr.created_at, pr.updated_at
       FROM product_reviews pr
       INNER JOIN users u ON u.id = pr.user_id
       WHERE pr.product_id = ? AND pr.user_id = ?
       LIMIT 1`,
      [productId, req.user.id]
    ),
  ]);
  const myReview = myRows[0] ? mapReviewRow(myRows[0]) : null;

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
