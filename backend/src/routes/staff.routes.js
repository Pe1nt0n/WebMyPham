const express = require('express');
const staffTaxonomyController = require('../controllers/staffTaxonomy.controller');
const staffUploadController = require('../controllers/staffUpload.controller');
const staffProductController = require('../controllers/staffProduct.controller');
const staffOrderController = require('../controllers/staffOrder.controller');
const staffInvoiceController = require('../controllers/staffInvoice.controller');
const staffReportController = require('../controllers/staffReport.controller');
const voucherController = require('../controllers/voucher.controller');
const { authenticate, authorizeRoles } = require('../middlewares/auth.middleware');
const {
  uploadImageRateLimiter,
  csvExportRateLimiter,
} = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Toàn bộ phân hệ Nhân viên bán hàng yêu cầu đăng nhập tài khoản SALES_STAFF đang ACTIVE
router.use(authenticate, authorizeRoles('SALES_STAFF'));

// 5.0. Quản lý Danh mục & Thương hiệu Mỹ phẩm (CRUD + Kiểm tra ràng buộc xóa 409)
router.get('/categories', staffTaxonomyController.getStaffCategories);
router.post('/categories', staffTaxonomyController.createCategory);
router.put('/categories/:id', staffTaxonomyController.updateCategory);
router.delete('/categories/:id', staffTaxonomyController.deleteCategory);

router.get('/brands', staffTaxonomyController.getStaffBrands);
router.post('/brands', staffTaxonomyController.createBrand);
router.put('/brands/:id', staffTaxonomyController.updateBrand);
router.delete('/brands/:id', staffTaxonomyController.deleteBrand);

const uploadJsonParser = express.json({ limit: '5mb' });

// Tải ảnh sản phẩm trực tiếp (lưu cục bộ tại /uploads/products/) — chỉ parse JSON 5MB sau khi đã xác thực SALES_STAFF & rate limit
router.post(
  '/uploads/product-image',
  uploadImageRateLimiter,
  uploadJsonParser,
  staffUploadController.uploadProductImage
);

// 5.1. Quản lý Sản phẩm & Tồn kho
router.get('/products', staffProductController.getStaffProducts);
router.post('/products', staffProductController.createProduct);
router.put('/products/:id', staffProductController.updateProduct);
router.patch('/products/:id/stock', staffProductController.adjustProductStock);
router.delete('/products/:id', staffProductController.deleteProduct);
router.get('/stock-movements', staffProductController.getStockMovements);

// 5.2. Xử lý Đơn hàng & Transaction Kho - Hóa đơn - Vận chuyển - Thanh toán
router.get('/orders', staffOrderController.getStaffOrders);
router.get('/orders/export-csv', csvExportRateLimiter, staffOrderController.exportOrdersCsv);
router.get('/orders/:id', staffOrderController.getStaffOrderById);
router.patch('/orders/:id/approve', staffOrderController.approveOrder);
router.patch('/orders/:id/status', staffOrderController.updateOrderStatus);
router.patch('/orders/:id/cancel', staffOrderController.cancelOrder);

// 5.3. Quản lý & In Hóa đơn Bán lẻ
router.get('/invoices', staffInvoiceController.getInvoices);
router.get('/invoices/:id', staffInvoiceController.getInvoiceById);

// 5.4. Thống kê & Báo cáo Doanh thu + Xuất CSV
router.get('/reports/summary', staffReportController.getReportSummary);
router.get('/reports/export-csv', csvExportRateLimiter, staffReportController.exportRevenueCsv);

// 5.5. Quản lý Mã giảm giá (Vouchers)
router.get('/vouchers', voucherController.getStaffVouchers);
router.post('/vouchers', voucherController.createVoucher);
router.put('/vouchers/:id', voucherController.updateVoucher);
router.delete('/vouchers/:id', voucherController.deleteVoucher);

module.exports = router;
