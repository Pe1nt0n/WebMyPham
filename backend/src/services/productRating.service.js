/**
 * Dịch vụ tổng hợp điểm đánh giá sản phẩm (src/services/productRating.service.js)
 * Dùng chung giữa Catalog Controller và Wishlist Controller để tránh lặp truy vấn GROUP BY.
 */

/**
 * Gắn điểm đánh giá trung bình (avg_rating) và số lượt đánh giá (review_count)
 * cho danh sách sản phẩm bằng 1 truy vấn batched WHERE product_id IN (?).
 * Đồng thời chuẩn hóa các trường số học (price, stock_quantity, version).
 *
 * @param {object} connOrPool - MySQL connection hoặc pool
 * @param {Array<object>} products - Danh sách bản ghi sản phẩm
 * @returns {Promise<Array<object>>}
 */
async function attachProductRatings(connOrPool, products) {
  if (!Array.isArray(products) || products.length === 0) {
    return [];
  }

  const productIds = Array.from(
    new Set(products.map((row) => row.id).filter((id) => id !== undefined && id !== null))
  );
  const ratingMap = new Map();

  if (productIds.length > 0) {
    const [reviewStats] = await connOrPool.query(
      `SELECT product_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
       FROM product_reviews
       WHERE product_id IN (?)
       GROUP BY product_id`,
      [productIds]
    );

    for (const stat of reviewStats) {
      ratingMap.set(stat.product_id, {
        avg_rating: Number(stat.avg_rating || 0),
        review_count: Number(stat.review_count || 0),
      });
    }
  }

  return products.map((row) => {
    const ratingInfo = ratingMap.get(row.id) || { avg_rating: 0, review_count: 0 };
    return {
      ...row,
      ...(row.price !== undefined ? { price: Number(row.price) } : {}),
      ...(row.stock_quantity !== undefined ? { stock_quantity: Number(row.stock_quantity) } : {}),
      ...(row.version !== undefined ? { version: Number(row.version) } : {}),
      avg_rating: ratingInfo.avg_rating,
      review_count: ratingInfo.review_count,
    };
  });
}

module.exports = {
  attachProductRatings,
};
