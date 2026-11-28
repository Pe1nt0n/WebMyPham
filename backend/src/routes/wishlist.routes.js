const express = require('express');
const wishlistController = require('../controllers/wishlist.controller');
const { authenticate, authorizeRoles } = require('../middlewares/auth.middleware');
const { wishlistWriteRateLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

router.use(authenticate, authorizeRoles('CUSTOMER'));

router.get('/', wishlistController.getWishlist);
router.post('/:productId', wishlistWriteRateLimiter, wishlistController.addToWishlist);
router.delete('/:productId', wishlistWriteRateLimiter, wishlistController.removeFromWishlist);

module.exports = router;
