/**
 * Controller Xử lý Đơn hàng & Transaction Kho - Hóa đơn (/api/staff/orders — Role: SALES_STAFF)
 * Trái tim nghiệp vụ của hệ thống Quản lý bán hàng:
 *   1. Tra cứu & kiểm tra tồn kho từng mặt hàng trước khi duyệt.
 *   2. Transaction Duyệt đơn (PENDING -> APPROVED): Khóa bản ghi FOR UPDATE theo thứ tự ID tăng dần,
 *      kiểm tra đủ tồn kho lũy kế, trừ kho nguyên tử (atomic) và tự động phát hành Hóa đơn bán lẻ (invoices).
 *   3. Transaction Hủy đơn (PENDING/APPROVED -> CANCELLED):
 *      - Nếu hủy từ PENDING: Chỉ đổi trạng thái, KHÔNG cộng kho.
 *      - Nếu hủy từ APPROVED: Khóa sản phẩm FOR UPDATE, cộng hoàn trả lại đúng số lượng tồn kho
 *        và đóng dấu kiểm toán [ĐÃ HỦY ĐƠN - HOÀN KHO] vào ghi chú hóa đơn.
 */
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parseDateRange } = require('../utils/dateParser');
const { sendSuccess } = require('../utils/response');
const {
  readOptionalString,
  parseStrictPositiveId,
  parsePaginationParams,
  buildPaginationMeta,
  escapeLikeKeyword,
  safeRollback,
} = require('../utils/validators');
const { recordStockMovement, recordAuditLog } = require('../utils/audit');
const { buildCsv, formatDateTimeCsv } = require('../utils/csv');

const ALLOWED_ORDER_STATUSES = ['PENDING', 'APPROVED', 'SHIPPING', 'DELIVERED', 'CANCELLED'];
const ALLOWED_PAYMENT_STATUSES = ['UNPAID', 'PAID', 'REFUNDED'];
const VALID_STATUS_TRANSITIONS = {
  APPROVED: ['SHIPPING', 'DELIVERED'],
  SHIPPING: ['DELIVERED'],
};

/**
 * Truy vấn đầy đủ chi tiết 1 đơn hàng cho Nhân viên (kèm thông tin khách, nhân viên, hóa đơn & tồn kho thực tế)
 */
async function fetchStaffOrderDetail(orderId, queryExecutor = pool) {
  const [orderRows] = await queryExecutor.query(
    `SELECT o.*,
            c.username AS customer_username, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
            s.username AS staff_username, s.full_name AS staff_name,
            cb.full_name AS cancelled_by_name
     FROM orders o
     INNER JOIN users c ON c.id = o.customer_id
     LEFT JOIN users s ON s.id = o.staff_id
     LEFT JOIN users cb ON cb.id = o.cancelled_by
     WHERE o.id = ?
     LIMIT 1`,
    [orderId]
  );

  if (orderRows.length === 0) {
    return null;
  }

  const order = orderRows[0];

  const [itemRows] = await queryExecutor.query(
    `SELECT od.id, od.product_id,
            p.name AS product_name, b.name AS brand_name, p.volume, p.image_url,
            p.stock_quantity AS current_stock,
            od.quantity, od.unit_price, od.subtotal
     FROM order_details od
     INNER JOIN products p ON p.id = od.product_id
     INNER JOIN brands b ON b.id = p.brand_id
     WHERE od.order_id = ?
     ORDER BY od.id ASC`,
    [orderId]
  );

  const [invoiceRows] = await queryExecutor.query(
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

  return {
    ...order,
    subtotal_amount: Number(order.subtotal_amount),
    shipping_fee: Number(order.shipping_fee),
    discount_amount: Number(order.discount_amount),
    voucher_code: order.voucher_code || null,
    total_amount: Number(order.total_amount),
    invoice,
    items: itemRows.map((row) => {
      const qty = Number(row.quantity);
      const currentStock = Number(row.current_stock);
      return {
        ...row,
        quantity: qty,
        current_stock: currentStock,
        is_stock_sufficient: currentStock >= qty,
        unit_price: Number(row.unit_price),
        subtotal: Number(row.subtotal),
      };
    }),
  };
}

/**
 * Sinh mã hóa đơn bán lẻ chuẩn HD-YYYYMMDD-XXXX theo đúng múi giờ Việt Nam (UTC+7)
 */
function buildInvoiceCode(orderId, dateObj = new Date()) {
  // Quy đổi thời điểm sang UTC+7 để đồng nhất ngày phát hành trên mọi hệ điều hành / server
  const vnTime = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = vnTime.getUTCFullYear();
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const paddedOrderId = String(orderId).padStart(4, '0');
  return `HD-${yyyy}${mm}${dd}-${paddedOrderId}`;
}

/**
 * GET /api/staff/orders — Danh sách đơn hàng toàn cửa hàng kèm bộ lọc trạng thái, từ khóa, ngày đặt
 */
const getStaffOrders = asyncHandler(async (req, res) => {
  const { status, search, from_date, to_date } = req.query;
  const { fromDate, toDate } = parseDateRange(from_date, to_date);

  const conditions = [];
  const params = [];

  if (status !== undefined && String(status).trim() !== '') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!ALLOWED_ORDER_STATUSES.includes(normalizedStatus)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn hàng lọc không hợp lệ.');
    }
    conditions.push('o.status = ?');
    params.push(normalizedStatus);
  }

  if (search !== undefined && String(search).trim() !== '') {
    if (typeof search !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Từ khóa tìm kiếm không hợp lệ.');
    }
    const rawSearch = search.trim();
    const numericId = rawSearch.replace(/^#/, '');
    const keyword = `%${escapeLikeKeyword(rawSearch, 200)}%`;

    if (/^\d+$/.test(numericId) && Number.isSafeInteger(Number(numericId))) {
      conditions.push(
        "(o.id = ? OR o.recipient_name LIKE ? ESCAPE '\\\\' OR o.recipient_phone LIKE ? ESCAPE '\\\\' OR c.full_name LIKE ? ESCAPE '\\\\' OR c.username LIKE ? ESCAPE '\\\\' OR i.invoice_code LIKE ? ESCAPE '\\\\')"
      );
      params.push(Number(numericId), keyword, keyword, keyword, keyword, keyword);
    } else {
      conditions.push(
        "(o.recipient_name LIKE ? ESCAPE '\\\\' OR o.recipient_phone LIKE ? ESCAPE '\\\\' OR c.full_name LIKE ? ESCAPE '\\\\' OR c.username LIKE ? ESCAPE '\\\\' OR i.invoice_code LIKE ? ESCAPE '\\\\')"
      );
      params.push(keyword, keyword, keyword, keyword, keyword);
    }
  }

  // Lọc khoảng thời gian SARGable để tận dụng trực tiếp B-Tree Index idx_orders_order_date
  if (fromDate) {
    conditions.push('o.order_date >= ?');
    params.push(`${fromDate} 00:00:00`);
  }

  if (toDate) {
    conditions.push('o.order_date <= ?');
    params.push(`${toDate} 23:59:59`);
  }

  const pagination = parsePaginationParams(req.query);
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitSql = pagination.isPaginated ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = pagination.isPaginated
    ? [...params, pagination.limit, pagination.offset]
    : params;

  const [[[countRow]], [rows]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total
       FROM orders o
       INNER JOIN users c ON c.id = o.customer_id
       LEFT JOIN invoices i ON i.order_id = o.id
       ${whereSql}`,
      params
    ),
    pool.query(
      `SELECT o.id,
              o.customer_id, c.username AS customer_username, c.full_name AS customer_name,
              o.staff_id, s.full_name AS staff_name,
              o.recipient_name, o.recipient_phone, o.order_date,
              o.subtotal_amount, o.shipping_fee, o.discount_amount, o.voucher_code,
              o.total_amount, o.shipping_address, o.payment_method, o.payment_status, o.note, o.status,
              o.cancelled_by, cb.full_name AS cancelled_by_name, o.cancelled_at, o.cancel_reason,
              COALESCE(od_agg.item_count, 0) AS item_count,
              i.id AS invoice_id, i.invoice_code
       FROM orders o
       INNER JOIN users c ON c.id = o.customer_id
       LEFT JOIN users s ON s.id = o.staff_id
       LEFT JOIN users cb ON cb.id = o.cancelled_by
       LEFT JOIN invoices i ON i.order_id = o.id
       LEFT JOIN (
         SELECT order_id, COUNT(*) AS item_count
         FROM order_details
         GROUP BY order_id
       ) od_agg ON od_agg.order_id = o.id
       ${whereSql}
       ORDER BY o.order_date DESC, o.id DESC
       ${limitSql}`,
      queryParams
    ),
  ]);

  const data = rows.map((row) => ({
    ...row,
    subtotal_amount: Number(row.subtotal_amount),
    shipping_fee: Number(row.shipping_fee),
    discount_amount: Number(row.discount_amount),
    voucher_code: row.voucher_code || null,
    total_amount: Number(row.total_amount),
    item_count: Number(row.item_count),
  }));

  return sendSuccess(res, 200, 'Lấy danh sách đơn hàng thành công', data, {
    pagination: buildPaginationMeta(countRow.total, pagination),
  });
});

/**
 * GET /api/staff/orders/:id — Chi tiết đơn hàng kèm tồn kho thực tế (current_stock) của từng mặt hàng
 */
const getStaffOrderById = asyncHandler(async (req, res) => {
  const orderId = parseStrictPositiveId(req.params.id, 'Mã đơn hàng không hợp lệ.');

  const detail = await fetchStaffOrderDetail(orderId);
  if (!detail) {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng theo mã yêu cầu.');
  }

  return sendSuccess(res, 200, 'Lấy chi tiết đơn hàng thành công', detail);
});

/**
 * PATCH /api/staff/orders/:id/approve — Duyệt đơn hàng (PENDING -> APPROVED)
 */
const approveOrder = asyncHandler(async (req, res) => {
  const orderId = parseStrictPositiveId(req.params.id, 'Mã đơn hàng không hợp lệ.');

  const customNote = readOptionalString(req.body?.note, 'Ghi chú duyệt đơn', 255);

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Bước 1: Khóa bản ghi đơn hàng trong suốt quá trình giao dịch
    const [orderRows] = await connection.query(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [orderId]
    );

    if (orderRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng cần duyệt.');
    }

    const order = orderRows[0];

    // Bước 2: Kiểm tra quy trình chuyển trạng thái hợp lệ (chỉ duyệt đơn đang PENDING)
    if (order.status !== 'PENDING') {
      const statusLabels = {
        APPROVED: 'đã được duyệt trước đó',
        SHIPPING: 'đang trong quá trình giao hàng',
        DELIVERED: 'đã giao thành công',
        CANCELLED: 'đã bị hủy',
      };
      const statusLabel = statusLabels[order.status] || `đang ở trạng thái ${order.status}`;
      throw new AppError(
        400,
        'INVALID_ORDER_STATUS',
        `Không thể duyệt vì đơn hàng #${orderId} ${statusLabel}.`
      );
    }

    // Bước 3: Lấy danh sách chi tiết mặt hàng của đơn và khóa các sản phẩm theo thứ tự ID tăng dần (chống Deadlock)
    const [detailRows] = await connection.query(
      'SELECT product_id, quantity FROM order_details WHERE order_id = ? ORDER BY product_id ASC',
      [orderId]
    );

    if (detailRows.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Đơn hàng không có mặt hàng chi tiết để duyệt.');
    }

    const productIds = Array.from(new Set(detailRows.map((d) => d.product_id)));
    const [lockedProducts] = await connection.query(
      'SELECT id, name, stock_quantity FROM products WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
      [productIds]
    );

    const stockMap = new Map(
      lockedProducts.map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          initialStock: Number(p.stock_quantity),
          remainingStock: Number(p.stock_quantity),
        },
      ])
    );

    // Bước 4: Kiểm tra tồn kho lũy kế của TOÀN BỘ mặt hàng trước khi thực hiện trừ kho
    for (const detail of detailRows) {
      const prod = stockMap.get(detail.product_id);
      if (!prod) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `Sản phẩm ID #${detail.product_id} trong đơn hàng không còn tồn tại.`
        );
      }

      const requiredQty = Number(detail.quantity);
      if (prod.remainingStock < requiredQty) {
        throw new AppError(
          400,
          'INSUFFICIENT_STOCK',
          `Không đủ tồn kho để duyệt đơn: Sản phẩm '${prod.name}' cần ${requiredQty} nhưng trong kho chỉ còn ${prod.remainingStock}.`
        );
      }

      prod.remainingStock -= requiredQty;
    }

    // Bước 5: Trừ số lượng tồn kho tương ứng cho từng sản phẩm theo đúng thứ tự product_id tăng dần (kèm tăng version & ghi stock_movements)
    for (const detail of detailRows) {
      const qty = Number(detail.quantity);
      const prod = stockMap.get(detail.product_id);
      const stockBefore = prod.initialStock;
      const stockAfter = stockBefore - qty;
      prod.initialStock = stockAfter;

      await connection.query(
        'UPDATE products SET stock_quantity = stock_quantity - ?, version = version + 1 WHERE id = ?',
        [qty, detail.product_id]
      );

      await recordStockMovement(connection, {
        productId: detail.product_id,
        actorId: req.user.id,
        orderId,
        stockBefore,
        stockAfter,
        reason: `Xuất kho duyệt đơn hàng #${orderId}`,
      });
    }

    // Bước 6: Cập nhật trạng thái đơn sang APPROVED và lưu nhân viên xử lý
    await connection.query(
      "UPDATE orders SET status = 'APPROVED', staff_id = ? WHERE id = ?",
      [req.user.id, orderId]
    );

    // Bước 7: Tự động phát hành Hóa đơn bán lẻ (invoices) tương ứng 1-1 với đơn hàng
    const issuedDate = new Date();
    const invoiceCode = buildInvoiceCode(orderId, issuedDate);
    const invoiceNote = customNote || `Xuất hóa đơn bán lẻ đơn hàng #${orderId}`;

    const [invoiceResult] = await connection.query(
      `INSERT INTO invoices (invoice_code, order_id, issued_by, issued_date, total_amount, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [invoiceCode, orderId, req.user.id, issuedDate, Number(order.total_amount), invoiceNote]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'ORDER_APPROVE',
      targetType: 'ORDER',
      targetId: orderId,
      details: `Duyệt đơn hàng #${orderId} và phát hành hóa đơn ${invoiceCode}`,
    });

    const [[createdInvoice]] = await connection.query(
      'SELECT id, invoice_code, order_id, issued_by, issued_date, total_amount, note FROM invoices WHERE id = ?',
      [invoiceResult.insertId]
    );

    // Bước 8: Chốt toàn bộ thay đổi vào CSDL
    await connection.commit();

    return sendSuccess(
      res,
      200,
      `Duyệt đơn hàng thành công! Đã trừ tồn kho và phát hành hóa đơn ${invoiceCode}.`,
      {
        order_id: orderId,
        status: 'APPROVED',
        payment_status: order.payment_status,
        staff_id: req.user.id,
        invoice: {
          ...createdInvoice,
          total_amount: Number(createdInvoice.total_amount),
        },
      }
    );
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PATCH /api/staff/orders/:id/status — Cập nhật tiến độ giao hàng (SHIPPING / DELIVERED) & trạng thái thanh toán
 */
const updateOrderStatus = asyncHandler(async (req, res) => {
  const orderId = parseStrictPositiveId(req.params.id, 'Mã đơn hàng không hợp lệ.');

  const rawStatus = req.body?.status;
  const rawPaymentStatus = req.body?.payment_status;

  const hasStatus = rawStatus !== undefined && rawStatus !== null && String(rawStatus).trim() !== '';
  const hasPaymentStatus =
    rawPaymentStatus !== undefined &&
    rawPaymentStatus !== null &&
    String(rawPaymentStatus).trim() !== '';

  if (!hasStatus && !hasPaymentStatus) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng cung cấp ít nhất một trường cần cập nhật (status hoặc payment_status).'
    );
  }

  let requestedStatus = null;
  if (hasStatus) {
    if (typeof rawStatus !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn hàng không hợp lệ.');
    }
    requestedStatus = rawStatus.trim().toUpperCase();
    if (!ALLOWED_ORDER_STATUSES.includes(requestedStatus)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        "Trạng thái đơn hàng chỉ chấp nhận 'SHIPPING' hoặc 'DELIVERED'."
      );
    }
  }

  let requestedPaymentStatus = null;
  if (hasPaymentStatus) {
    if (typeof rawPaymentStatus !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái thanh toán không hợp lệ.');
    }
    requestedPaymentStatus = rawPaymentStatus.trim().toUpperCase();
    if (!ALLOWED_PAYMENT_STATUSES.includes(requestedPaymentStatus)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        "Trạng thái thanh toán chỉ chấp nhận 'UNPAID', 'PAID' hoặc 'REFUNDED'."
      );
    }
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orderRows] = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [
      orderId,
    ]);

    if (orderRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng cần cập nhật.');
    }

    const order = orderRows[0];
    let nextStatus = order.status;
    let nextPaymentStatus = order.payment_status;

    if (requestedStatus) {
      const allowedNext = VALID_STATUS_TRANSITIONS[order.status] || [];
      if (!allowedNext.includes(requestedStatus)) {
        throw new AppError(
          400,
          'INVALID_ORDER_STATUS',
          `Không thể chuyển trạng thái đơn hàng #${orderId} từ '${order.status}' sang '${requestedStatus}'.`
        );
      }
      nextStatus = requestedStatus;
    }

    if (requestedPaymentStatus) {
      if (requestedPaymentStatus === 'REFUNDED') {
        if (nextStatus !== 'CANCELLED') {
          throw new AppError(
            400,
            'INVALID_ORDER_STATUS',
            'Chỉ có thể chuyển trạng thái thanh toán sang REFUNDED đối với đơn hàng đã hủy.'
          );
        }
      } else if (!['PENDING', 'APPROVED', 'SHIPPING', 'DELIVERED'].includes(nextStatus)) {
        throw new AppError(
          400,
          'INVALID_ORDER_STATUS',
          `Không thể đặt trạng thái thanh toán '${requestedPaymentStatus}' cho đơn hàng đang ở trạng thái '${nextStatus}'.`
        );
      }
      nextPaymentStatus = requestedPaymentStatus;
    } else if (requestedStatus === 'DELIVERED' && order.payment_status === 'UNPAID') {
      // Tự động ghi nhận đã thanh toán khi giao thành công nếu nhân viên không truyền tường minh payment_status
      nextPaymentStatus = 'PAID';
    }

    await connection.query(
      'UPDATE orders SET status = ?, payment_status = ?, staff_id = COALESCE(staff_id, ?) WHERE id = ?',
      [nextStatus, nextPaymentStatus, req.user.id, orderId]
    );

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'ORDER_STATUS_UPDATE',
      targetType: 'ORDER',
      targetId: orderId,
      details: `Cập nhật đơn #${orderId}: status ${order.status} -> ${nextStatus}, payment ${order.payment_status} -> ${nextPaymentStatus}`,
    });

    const updatedDetail = await fetchStaffOrderDetail(orderId, connection);
    await connection.commit();

    return sendSuccess(res, 200, 'Cập nhật trạng thái đơn hàng thành công.', updatedDetail);
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * PATCH /api/staff/orders/:id/cancel — Hủy đơn hàng & Xử lý hoàn kho thông minh theo trạng thái gốc
 */
const cancelOrder = asyncHandler(async (req, res) => {
  const orderId = parseStrictPositiveId(req.params.id, 'Mã đơn hàng không hợp lệ.');

  const rawReason = req.body?.reason ?? req.body?.note;
  const cancelReason = readOptionalString(rawReason, 'Lý do hủy đơn', 500) || '';

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Bước 1: Khóa bản ghi đơn hàng
    const [orderRows] = await connection.query(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [orderId]
    );

    if (orderRows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng cần hủy.');
    }

    const order = orderRows[0];

    if (order.status === 'CANCELLED') {
      throw new AppError(400, 'INVALID_ORDER_STATUS', 'Đơn hàng này đã ở trạng thái hủy.');
    }

    if (order.status === 'DELIVERED') {
      throw new AppError(
        400,
        'INVALID_ORDER_STATUS',
        'Không thể hủy đơn hàng đã giao thành công.'
      );
    }

    const previousStatus = order.status;
    let restocked = false;
    let nextPaymentStatus = order.payment_status;

    // Bắt buộc lý do kiểm toán (tối thiểu 3 ký tự) khi hủy đơn đã duyệt / đang giao (vì sẽ hoàn kho & hủy hiệu lực hóa đơn)
    if (['APPROVED', 'SHIPPING'].includes(previousStatus) && cancelReason.length < 3) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Vui lòng nhập lý do hủy đơn đã duyệt / đang giao (tối thiểu 3 ký tự) để phục vụ kiểm toán hoàn kho.'
      );
    }

    const storedCancelReason = cancelReason || null;

    if (previousStatus === 'PENDING') {
      // Kịch bản A: Hủy đơn chờ duyệt -> KHÔNG cộng kho, ghi nhận đầy đủ kiểm toán hủy mà không ghi đè orders.note
      if (order.payment_status === 'PAID') {
        nextPaymentStatus = 'REFUNDED';
      }
      await connection.query(
        `UPDATE orders
         SET status = 'CANCELLED', payment_status = ?, staff_id = ?, cancelled_by = ?, cancelled_at = NOW(), cancel_reason = ?
         WHERE id = ?`,
        [nextPaymentStatus, req.user.id, req.user.id, storedCancelReason, orderId]
      );
    } else if (['APPROVED', 'SHIPPING'].includes(previousStatus)) {
      // Kịch bản B: Hủy đơn đã duyệt / đang giao -> Khóa sản phẩm theo ID tăng dần & Cộng hoàn lại tồn kho + Đóng dấu hủy hóa đơn
      const [detailRows] = await connection.query(
        'SELECT product_id, quantity FROM order_details WHERE order_id = ? ORDER BY product_id ASC',
        [orderId]
      );

      if (detailRows.length > 0) {
        const productIds = Array.from(new Set(detailRows.map((d) => d.product_id)));
        const [lockedRestockProducts] = await connection.query(
          'SELECT id, stock_quantity FROM products WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
          [productIds]
        );
        const restockMap = new Map(
          lockedRestockProducts.map((p) => [p.id, Number(p.stock_quantity)])
        );

        for (const detail of detailRows) {
          const qty = Number(detail.quantity);
          const stockBefore = restockMap.get(detail.product_id) ?? 0;
          const stockAfter = stockBefore + qty;
          restockMap.set(detail.product_id, stockAfter);

          await connection.query(
            'UPDATE products SET stock_quantity = stock_quantity + ?, version = version + 1 WHERE id = ?',
            [qty, detail.product_id]
          );

          await recordStockMovement(connection, {
            productId: detail.product_id,
            actorId: req.user.id,
            orderId,
            stockBefore,
            stockAfter,
            reason: `Hoàn kho hủy đơn hàng #${orderId}`,
          });
        }
      }

      if (order.payment_status === 'PAID') {
        nextPaymentStatus = 'REFUNDED';
      }

      // Giữ nguyên staff_id là người duyệt ban đầu, ghi riêng cancelled_by / cancelled_at / cancel_reason
      await connection.query(
        `UPDATE orders
         SET status = 'CANCELLED', payment_status = ?, cancelled_by = ?, cancelled_at = NOW(), cancel_reason = ?
         WHERE id = ?`,
        [nextPaymentStatus, req.user.id, storedCancelReason, orderId]
      );

      // Cập nhật ghi chú kiểm toán trên hóa đơn liên kết (cột invoices.note VARCHAR(500))
      const [invoiceRows] = await connection.query(
        'SELECT id, note FROM invoices WHERE order_id = ? FOR UPDATE',
        [orderId]
      );

      if (invoiceRows.length > 0) {
        const invoice = invoiceRows[0];
        const auditBadge = `[ĐÃ HỦY ĐƠN - HOÀN KHO] Lý do: ${cancelReason}`;
        const nextInvoiceNote = invoice.note
          ? `${auditBadge} | ${invoice.note}`.slice(0, 500)
          : auditBadge.slice(0, 500);

        await connection.query('UPDATE invoices SET note = ? WHERE id = ?', [
          nextInvoiceNote,
          invoice.id,
        ]);
      }

      restocked = true;
    }

    if (order.voucher_code) {
      await connection.query(
        'UPDATE vouchers SET used_count = GREATEST(0, used_count - 1) WHERE code = ?',
        [order.voucher_code]
      );
    }

    await recordAuditLog(connection, {
      actorId: req.user.id,
      action: 'ORDER_CANCEL',
      targetType: 'ORDER',
      targetId: orderId,
      details: `Hủy đơn #${orderId} từ ${previousStatus}${storedCancelReason ? ` (${storedCancelReason})` : ''}`,
    });

    await connection.commit();

    const message = restocked
      ? 'Đã hủy đơn hàng và hoàn lại số lượng tồn kho thành công.'
      : 'Đã hủy đơn hàng chờ duyệt thành công.';

    return sendSuccess(res, 200, message, {
      order_id: orderId,
      previous_status: previousStatus,
      status: 'CANCELLED',
      payment_status: nextPaymentStatus,
      restocked,
      cancelled_by: req.user.id,
      cancel_reason: storedCancelReason,
    });
  } catch (error) {
    await safeRollback(connection);
    throw error;
  } finally {
    connection.release();
  }
});

/**
 * GET /api/staff/orders/export-csv?status=&from=&to= — Xuất danh sách đơn hàng đã lọc ra CSV (UTF-8 BOM)
 */
const exportOrdersCsv = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const fromRaw = req.query.from ?? req.query.from_date;
  const toRaw = req.query.to ?? req.query.to_date;
  const { fromDate, toDate } = parseDateRange(fromRaw, toRaw);

  const conditions = [];
  const params = [];

  if (status !== undefined && String(status).trim() !== '') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!ALLOWED_ORDER_STATUSES.includes(normalizedStatus)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn hàng lọc không hợp lệ.');
    }
    conditions.push('o.status = ?');
    params.push(normalizedStatus);
  }

  if (fromDate) {
    conditions.push('o.order_date >= ?');
    params.push(`${fromDate} 00:00:00`);
  }
  if (toDate) {
    conditions.push('o.order_date <= ?');
    params.push(`${toDate} 23:59:59`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT o.id, o.order_date, c.full_name AS customer_name,
            o.recipient_name, o.recipient_phone, o.shipping_address,
            o.payment_method, o.payment_status, o.status,
            o.subtotal_amount, o.shipping_fee, o.discount_amount, o.voucher_code, o.total_amount,
            s.full_name AS staff_name
     FROM orders o
     INNER JOIN users c ON c.id = o.customer_id
     LEFT JOIN users s ON s.id = o.staff_id
     ${whereSql}
     ORDER BY o.order_date DESC, o.id DESC`,
    params
  );

  const headers = [
    'Mã đơn hàng',
    'Ngày đặt',
    'Khách hàng',
    'Người nhận',
    'Số điện thoại',
    'Địa chỉ giao hàng',
    'Phương thức TT',
    'Trạng thái TT',
    'Trạng thái đơn',
    'Tạm tính (VND)',
    'Phí vận chuyển (VND)',
    'Giảm giá (VND)',
    'Mã voucher',
    'Tổng thanh toán (VND)',
    'Nhân viên xử lý',
  ];

  const csvRows = rows.map((row) => [
    `#${row.id}`,
    formatDateTimeCsv(row.order_date),
    row.customer_name,
    row.recipient_name,
    row.recipient_phone,
    row.shipping_address,
    row.payment_method,
    row.payment_status,
    row.status,
    Number(row.subtotal_amount),
    Number(row.shipping_fee),
    Number(row.discount_amount),
    row.voucher_code || '',
    Number(row.total_amount),
    row.staff_name || '',
  ]);

  const csvContent = buildCsv(headers, csvRows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="lumiere-orders.csv"');
  return res.status(200).send(csvContent);
});

module.exports = {
  getStaffOrders,
  getStaffOrderById,
  approveOrder,
  updateOrderStatus,
  cancelOrder,
  exportOrdersCsv,
};
