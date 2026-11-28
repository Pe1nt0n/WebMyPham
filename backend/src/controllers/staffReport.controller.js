/**
 * Controller Thống kê & Báo cáo Doanh thu (/api/staff/reports/summary — Role: SALES_STAFF)
 * Tổng hợp các chỉ số KPI kinh doanh, biểu đồ doanh thu theo ngày/tháng và Top sản phẩm bán chạy.
 * Quy tắc kế toán cốt lõi:
 *   - Doanh thu thực nhận (total_revenue, revenue_chart, top_products, total_items_sold)
 *     CHỈ TÍNH TRÊN CÁC ĐƠN HÀNG ĐÃ XÁC NHẬN ('APPROVED', 'SHIPPING', 'DELIVERED').
 *   - Các đơn 'PENDING' hoặc 'CANCELLED' (kể cả đơn đã duyệt nhưng sau đó hủy hoàn kho)
 *     đều tự động bị loại khỏi doanh thu.
 *   - Hỗ trợ nhận from_date / to_date cả định dạng YYYY-MM-DD lẫn DD/MM/YYYY.
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parseDateRange } = require('../utils/dateParser');
const { sendSuccess } = require('../utils/response');
const { MAX_CSV_ROWS, buildCsv, formatDateTimeCsv } = require('../utils/csv');

/**
 * Chuyển chuỗi period ('YYYY-MM' hoặc 'YYYY-MM-DD') sang nhãn hiển thị tiếng Việt ('MM/YYYY' hoặc 'DD/MM/YYYY')
 */
function formatPeriodLabel(period, groupBy) {
  if (!period) return '';
  const parts = String(period).split('-');
  if (groupBy === 'day' && parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  if (parts.length >= 2) {
    return `${parts[1]}/${parts[0]}`;
  }
  return period;
}

/**
 * GET /api/staff/reports/summary — Tổng hợp KPI, biểu đồ doanh thu và top mỹ phẩm bán chạy
 */
const getReportSummary = asyncHandler(async (req, res) => {
  const { from_date, to_date, group_by } = req.query;
  const { fromDate, toDate } = parseDateRange(from_date, to_date);

  const normalizedGroupBy =
    group_by !== undefined && String(group_by).trim() !== ''
      ? String(group_by).trim().toLowerCase()
      : 'month';
  if (!['day', 'month'].includes(normalizedGroupBy)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      "Tham số nhóm thời gian (group_by) chỉ chấp nhận 'day' hoặc 'month'."
    );
  }

  // Lọc SARGable trực tiếp trên cột có chỉ mục o.order_date (tận dụng idx_orders_order_date & đồng nhất kỳ với /staff/orders)
  const dateConditions = [];
  const dateParams = [];

  if (fromDate) {
    dateConditions.push('o.order_date >= ?');
    dateParams.push(`${fromDate} 00:00:00`);
  }
  if (toDate) {
    dateConditions.push('o.order_date <= ?');
    dateParams.push(`${toDate} 23:59:59`);
  }

  const dateWhereClause =
    dateConditions.length > 0 ? `WHERE ${dateConditions.join(' AND ')}` : '';
  const confirmedStatusCondition = "o.status IN ('APPROVED', 'SHIPPING', 'DELIVERED')";
  const approvedWhereClause =
    dateConditions.length > 0
      ? `WHERE ${confirmedStatusCondition} AND ${dateConditions.join(' AND ')}`
      : `WHERE ${confirmedStatusCondition}`;

  const dateFormatPattern = normalizedGroupBy === 'day' ? '%Y-%m-%d' : '%Y-%m';

  // Chạy song song 4 truy vấn độc lập bằng Promise.all để tối ưu độ trễ phản hồi
  const [[[kpiOrderRow]], [[itemsSoldRow]], [chartRows], [topProductRows]] = await Promise.all([
    // 1. Tổng hợp số lượng đơn hàng theo trạng thái & tổng doanh thu các đơn đã xác nhận (APPROVED/SHIPPING/DELIVERED)
    pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN ${confirmedStatusCondition} THEN o.total_amount ELSE 0 END), 0) AS total_revenue,
         SUM(CASE WHEN ${confirmedStatusCondition} THEN 1 ELSE 0 END) AS confirmed_orders_count,
         SUM(CASE WHEN o.status = 'APPROVED' THEN 1 ELSE 0 END) AS processing_orders_count,
         SUM(CASE WHEN o.status = 'SHIPPING' THEN 1 ELSE 0 END) AS shipping_orders_count,
         SUM(CASE WHEN o.status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders_count,
         SUM(CASE WHEN o.status = 'PENDING' THEN 1 ELSE 0 END) AS pending_orders_count,
         SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_orders_count,
         COUNT(*) AS total_orders_count
       FROM orders o
       ${dateWhereClause}`,
      dateParams
    ),
    // 2. Tổng số sản phẩm thực bán từ các đơn hàng APPROVED
    pool.query(
      `SELECT COALESCE(SUM(od.quantity), 0) AS total_items_sold
       FROM order_details od
       INNER JOIN orders o ON o.id = od.order_id
       ${approvedWhereClause}`,
      dateParams
    ),
    // 3. Dữ liệu biểu đồ doanh thu theo ngày (YYYY-MM-DD) hoặc theo tháng (YYYY-MM)
    pool.query(
      `SELECT
         DATE_FORMAT(o.order_date, '${dateFormatPattern}') AS period,
         COALESCE(SUM(o.total_amount), 0) AS revenue,
         COUNT(o.id) AS order_count
       FROM orders o
       ${approvedWhereClause}
       GROUP BY period
       ORDER BY period ASC`,
      dateParams
    ),
    // 4. Top sản phẩm bán chạy nhất (chỉ tính từ các đơn APPROVED)
    pool.query(
      `SELECT
         p.id AS product_id,
         p.name AS product_name,
         b.name AS brand_name,
         c.name AS category_name,
         p.image_url,
         SUM(od.quantity) AS total_quantity_sold,
         SUM(od.subtotal) AS total_revenue,
         p.stock_quantity AS current_stock
       FROM order_details od
       INNER JOIN orders o ON o.id = od.order_id
       INNER JOIN products p ON p.id = od.product_id
       INNER JOIN brands b ON b.id = p.brand_id
       INNER JOIN categories c ON c.id = p.category_id
       ${approvedWhereClause}
       GROUP BY p.id, p.name, b.name, c.name, p.image_url, p.stock_quantity
       ORDER BY total_revenue DESC, total_quantity_sold DESC
       LIMIT 10`,
      dateParams
    ),
  ]);

  const confirmedOrders = Number(kpiOrderRow.confirmed_orders_count || 0);
  const processingOrders = Number(kpiOrderRow.processing_orders_count || 0);
  const shippingOrders = Number(kpiOrderRow.shipping_orders_count || 0);
  const deliveredOrders = Number(kpiOrderRow.delivered_orders_count || 0);

  return sendSuccess(res, 200, 'Lấy báo cáo thống kê doanh thu thành công', {
    filters: {
      from_date: fromDate,
      to_date: toDate,
      group_by: normalizedGroupBy,
    },
    kpis: {
      total_revenue: Number(kpiOrderRow.total_revenue || 0),
      approved_orders_count: confirmedOrders,
      confirmed_orders_count: confirmedOrders,
      confirmed_orders: confirmedOrders,
      approved_orders: processingOrders,
      shipping_orders: shippingOrders,
      shipping_orders_count: shippingOrders,
      delivered_orders: deliveredOrders,
      delivered_orders_count: deliveredOrders,
      pending_orders_count: Number(kpiOrderRow.pending_orders_count || 0),
      cancelled_orders_count: Number(kpiOrderRow.cancelled_orders_count || 0),
      total_orders_count: Number(kpiOrderRow.total_orders_count || 0),
      total_items_sold: Number(itemsSoldRow.total_items_sold || 0),
    },
    revenue_chart: chartRows.map((row) => ({
      period: row.period,
      label: formatPeriodLabel(row.period, normalizedGroupBy),
      revenue: Number(row.revenue),
      order_count: Number(row.order_count),
    })),
    top_products: topProductRows.map((row) => ({
      product_id: row.product_id,
      product_name: row.product_name,
      brand_name: row.brand_name,
      category_name: row.category_name,
      image_url: row.image_url,
      total_quantity_sold: Number(row.total_quantity_sold),
      total_revenue: Number(row.total_revenue),
      current_stock: Number(row.current_stock),
    })),
  });
});

/**
 * GET /api/staff/reports/export-csv?from=&to= — Xuất sổ cái doanh thu & hóa đơn đã xác nhận ra CSV (UTF-8 BOM)
 */
const exportRevenueCsv = asyncHandler(async (req, res) => {
  const fromRaw = req.query.from ?? req.query.from_date;
  const toRaw = req.query.to ?? req.query.to_date;
  const { fromDate, toDate } = parseDateRange(fromRaw, toRaw);

  const conditions = ["o.status IN ('APPROVED', 'SHIPPING', 'DELIVERED')"];
  const params = [];

  if (fromDate) {
    conditions.push('o.order_date >= ?');
    params.push(`${fromDate} 00:00:00`);
  }
  if (toDate) {
    conditions.push('o.order_date <= ?');
    params.push(`${toDate} 23:59:59`);
  }

  const [rows] = await pool.query(
    `SELECT i.invoice_code, o.id AS order_id, o.order_date, i.issued_date,
            o.recipient_name, o.recipient_phone, o.status AS order_status, o.payment_status,
            o.subtotal_amount, o.shipping_fee, o.discount_amount, o.voucher_code, o.total_amount,
            s.full_name AS staff_name
     FROM orders o
     LEFT JOIN invoices i ON i.order_id = o.id
     LEFT JOIN users s ON s.id = COALESCE(i.issued_by, o.staff_id)
     WHERE ${conditions.join(' AND ')}
     ORDER BY o.order_date DESC, o.id DESC
     LIMIT ?`,
    [...params, MAX_CSV_ROWS + 1]
  );

  const isTruncated = rows.length > MAX_CSV_ROWS;
  const exportRows = isTruncated ? rows.slice(0, MAX_CSV_ROWS) : rows;

  const headers = [
    'Mã hóa đơn',
    'Mã đơn hàng',
    'Ngày đặt',
    'Ngày xuất hóa đơn',
    'Khách hàng',
    'Số điện thoại',
    'Trạng thái đơn',
    'Trạng thái thanh toán',
    'Tạm tính (VND)',
    'Phí vận chuyển (VND)',
    'Giảm giá (VND)',
    'Mã voucher',
    'Tổng thanh toán (VND)',
    'Nhân viên xử lý',
  ];

  const csvRows = exportRows.map((row) => [
    row.invoice_code || '',
    `#${row.order_id}`,
    formatDateTimeCsv(row.order_date),
    formatDateTimeCsv(row.issued_date),
    row.recipient_name,
    row.recipient_phone,
    row.order_status,
    row.payment_status,
    Number(row.subtotal_amount),
    Number(row.shipping_fee),
    Number(row.discount_amount),
    row.voucher_code || '',
    Number(row.total_amount),
    row.staff_name || '',
  ]);

  const csvContent = buildCsv(headers, csvRows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="lumiere-revenue-report.csv"');
  res.setHeader('X-CSV-Truncated', isTruncated ? 'true' : 'false');
  res.setHeader('X-CSV-Limit', String(MAX_CSV_ROWS));
  return res.status(200).send(csvContent);
});

module.exports = {
  getReportSummary,
  exportRevenueCsv,
};
