/**
 * Dịch vụ truy vấn chi tiết & tổng hợp đơn hàng (src/services/orderQuery.service.js)
 * Dùng chung giữa Order Controller (Customer) và Staff Order Controller (Sales Staff)
 * để loại bỏ trùng lặp SQL nhưng vẫn bảo toàn 100% schema phản hồi từng phân hệ.
 */

/**
 * Truy vấn đầy đủ chi tiết 1 đơn hàng kèm danh sách mặt hàng và hóa đơn liên kết.
 *
 * @param {object} connOrPool - MySQL connection hoặc pool
 * @param {number} orderId - Mã đơn hàng
 * @param {object} [options]
 * @param {number|null} [options.customerId=null] - Ràng buộc sở hữu khách hàng (chống IDOR)
 * @param {boolean} [options.includeCustomerInfo=false] - Kèm thông tin tài khoản khách & username nhân viên
 * @param {boolean} [options.includeStockInfo=false] - Kèm current_stock & is_stock_sufficient cho từng mặt hàng
 * @param {boolean} [options.includeInvoiceCode=false] - Kèm trường phẳng invoice_code ở cấp gốc
 * @returns {Promise<object|null>}
 */
async function fetchOrderDetailsById(connOrPool, orderId, options = {}) {
  const {
    customerId = null,
    includeCustomerInfo = false,
    includeStockInfo = false,
    includeInvoiceCode = false,
  } = options;

  const orderSelectSql = includeCustomerInfo
    ? `SELECT o.*,
              c.username AS customer_username, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              s.username AS staff_username, s.full_name AS staff_name,
              cb.full_name AS cancelled_by_name
       FROM orders o
       INNER JOIN users c ON c.id = o.customer_id
       LEFT JOIN users s ON s.id = o.staff_id
       LEFT JOIN users cb ON cb.id = o.cancelled_by`
    : `SELECT o.*, s.full_name AS staff_name, cb.full_name AS cancelled_by_name
       FROM orders o
       LEFT JOIN users s ON s.id = o.staff_id
       LEFT JOIN users cb ON cb.id = o.cancelled_by`;

  const whereClause =
    customerId !== null && customerId !== undefined
      ? 'WHERE o.id = ? AND o.customer_id = ?'
      : 'WHERE o.id = ?';
  const orderParams =
    customerId !== null && customerId !== undefined ? [orderId, customerId] : [orderId];

  const [orderRows] = await connOrPool.query(
    `${orderSelectSql}
     ${whereClause}
     LIMIT 1`,
    orderParams
  );

  if (orderRows.length === 0) {
    return null;
  }

  const order = orderRows[0];

  const stockSelectSql = includeStockInfo ? 'p.stock_quantity AS current_stock,' : '';

  const [itemRows] = await connOrPool.query(
    `SELECT od.id, od.product_id,
            p.name AS product_name, b.name AS brand_name, p.volume, p.image_url,
            ${stockSelectSql}
            od.quantity, od.unit_price, od.subtotal
     FROM order_details od
     INNER JOIN products p ON p.id = od.product_id
     INNER JOIN brands b ON b.id = p.brand_id
     WHERE od.order_id = ?
     ORDER BY od.id ASC`,
    [orderId]
  );

  const [invoiceRows] = await connOrPool.query(
    `SELECT id, invoice_code, order_id, issued_by, issued_date, total_amount, note
     FROM invoices
     WHERE order_id = ?
     LIMIT 1`,
    [orderId]
  );

  const invoice = invoiceRows[0]
    ? {
        ...invoiceRows[0],
        total_amount: Number(invoiceRows[0].total_amount),
      }
    : null;

  const items = itemRows.map((row) => {
    const qty = Number(row.quantity);
    if (includeStockInfo) {
      const currentStock = Number(row.current_stock);
      return {
        ...row,
        quantity: qty,
        current_stock: currentStock,
        is_stock_sufficient: currentStock >= qty,
        unit_price: Number(row.unit_price),
        subtotal: Number(row.subtotal),
      };
    }
    return {
      ...row,
      quantity: qty,
      unit_price: Number(row.unit_price),
      subtotal: Number(row.subtotal),
    };
  });

  const result = {
    ...order,
    subtotal_amount: Number(order.subtotal_amount),
    shipping_fee: Number(order.shipping_fee),
    discount_amount: Number(order.discount_amount),
    voucher_code: order.voucher_code || null,
    total_amount: Number(order.total_amount),
    ...(includeInvoiceCode ? { invoice_code: invoice ? invoice.invoice_code : null } : {}),
    invoice,
    items,
  };

  return result;
}

/**
 * Đếm số dòng sản phẩm (item_count) theo từng đơn hàng bằng 1 truy vấn batched WHERE order_id IN (?),
 * chỉ giới hạn trong tập mã đơn của trang hiện tại thay vì gom nhóm toàn bảng order_details.
 *
 * @param {object} connOrPool - MySQL connection hoặc pool
 * @param {Array<number>} orderIds - Danh sách mã đơn hàng trên trang hiện tại
 * @returns {Promise<Map<number, number>>}
 */
async function fetchOrderItemCounts(connOrPool, orderIds) {
  const countMap = new Map();
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return countMap;
  }

  const uniqueIds = Array.from(
    new Set(orderIds.filter((id) => id !== undefined && id !== null))
  );
  if (uniqueIds.length === 0) {
    return countMap;
  }

  const [rows] = await connOrPool.query(
    `SELECT order_id, COUNT(*) AS item_count
     FROM order_details
     WHERE order_id IN (?)
     GROUP BY order_id`,
    [uniqueIds]
  );

  for (const row of rows) {
    countMap.set(row.order_id, Number(row.item_count || 0));
  }

  return countMap;
}

module.exports = {
  fetchOrderDetailsById,
  fetchOrderItemCounts,
};
