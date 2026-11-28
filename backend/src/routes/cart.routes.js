const express = require('express');
const cartController = require('../controllers/cart.controller');
const { authenticate, authorizeRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

router.use(authenticate, authorizeRoles('CUSTOMER'));

router.get('/', cartController.getCart);
router.put('/', cartController.syncCart);
router.delete('/', cartController.clearCart);

module.exports = router;
