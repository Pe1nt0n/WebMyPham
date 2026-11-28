const express = require('express');
const catalogController = require('../controllers/catalog.controller');
const reviewController = require('../controllers/review.controller');
const { optionalAuth, authenticate, authorizeRoles } = require('../middlewares/auth.middleware');
const { reviewWriteRateLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Tra cứu danh mục, thương hiệu và mỹ phẩm công khai
router.get('/categories', catalogController.getCategories);
router.get('/brands', catalogController.getBrands);
router.get('/products', optionalAuth, catalogController.getProducts);
router.get('/products/:id', optionalAuth, catalogController.getProductById);

// Đánh giá sản phẩm (Public đọc, CUSTOMER đã mua hàng DELIVERED được đánh giá)
router.get('/products/:id/reviews', reviewController.getProductReviews);
router.post(
  '/products/:id/reviews',
  authenticate,
  authorizeRoles('CUSTOMER'),
  reviewWriteRateLimiter,
  reviewController.upsertProductReview
);

module.exports = router;
