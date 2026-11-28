/**
 * Tiện ích ghi sổ cái biến động tồn kho (stock_movements) & nhật ký kiểm toán (audit_logs)
 * Gọi bên trong Transaction để bảo đảm tính nhất quán ACID cùng nghiệp vụ gốc.
 */

async function recordStockMovement(
  conn,
  { productId, actorId = null, orderId = null, stockBefore, stockAfter, reason }
) {
  const before = Number(stockBefore);
  const after = Number(stockAfter);
  const changeAmount = after - before;

  if (!Number.isFinite(changeAmount) || changeAmount === 0) {
    return;
  }

  const safeReason = String(reason || 'Điều chỉnh tồn kho').trim().slice(0, 255);

  await conn.query(
    `INSERT INTO stock_movements
       (product_id, actor_id, order_id, change_amount, stock_before, stock_after, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [productId, actorId, orderId, changeAmount, before, after, safeReason]
  );
}

async function recordAuditLog(
  connOrPool,
  { actorId = null, action, targetType, targetId = null, details = null }
) {
  const safeAction = String(action || '').trim().slice(0, 80);
  const safeTargetType = String(targetType || '').trim().slice(0, 50);
  const safeDetails =
    details !== undefined && details !== null ? String(details).trim().slice(0, 500) : null;

  await connOrPool.query(
    `INSERT INTO audit_logs (actor_id, action, target_type, target_id, details)
     VALUES (?, ?, ?, ?, ?)`,
    [actorId, safeAction, safeTargetType, targetId, safeDetails]
  );
}

module.exports = {
  recordStockMovement,
  recordAuditLog,
};
