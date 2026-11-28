import { publicApi, getApiErrorMessage } from '../api/clients';
import { OPEN_CART_DRAWER_EVENT } from '../components/customer/CartDrawer';

/**
 * Mua lại (Reorder) toàn bộ sản phẩm còn kinh doanh & còn tồn kho từ một đơn hàng cũ.
 * Trả về thống kê số sản phẩm đã thêm / bị bỏ qua và tự động mở CartDrawer khi có ít nhất 1 sản phẩm hợp lệ.
 */
export async function reorderOrderItems(orderItems, { addToCart, getItemQuantity, toast }) {
  const items = Array.isArray(orderItems) ? orderItems : [];
  if (items.length === 0) {
    toast.warning('Đơn hàng không có sản phẩm nào để mua lại.');
    return { addedCount: 0, skippedNames: [] };
  }

  let liveMap = new Map();
  try {
    const res = await publicApi.get('/products');
    const list = Array.isArray(res.data?.data) ? res.data.data : [];
    liveMap = new Map(list.map((p) => [Number(p.id), p]));
  } catch (err) {
    toast.error(getApiErrorMessage(err, 'Không thể kiểm tra tồn kho sản phẩm lúc này.'));
    return { addedCount: 0, skippedNames: [] };
  }

  let addedCount = 0;
  let adjustedCount = 0;
  const skippedNames = [];

  for (const orderItem of items) {
    const productId = Number(orderItem.product_id);
    if (!Number.isFinite(productId) || productId <= 0) continue;

    let liveProduct = liveMap.get(productId);
    if (!liveProduct) {
      try {
        const singleRes = await publicApi.get(`/products/${productId}`);
        liveProduct = singleRes.data?.data || null;
      } catch {
        liveProduct = null;
      }
    }

    const displayName = liveProduct?.name || orderItem.product_name || `SP #${productId}`;
    const stock = Math.max(0, Math.floor(Number(liveProduct?.stock_quantity ?? 0) || 0));

    if (!liveProduct || liveProduct.status !== 'ACTIVE' || stock <= 0) {
      skippedNames.push(displayName);
      continue;
    }

    const desiredQty = Math.max(1, Math.floor(Number(orderItem.quantity) || 1));
    const alreadyInCart = getItemQuantity ? getItemQuantity(productId) : 0;
    const availableToAdd = Math.max(0, stock - alreadyInCart);

    if (availableToAdd <= 0) {
      skippedNames.push(`${displayName} (đã đủ giới hạn trong giỏ)`);
      continue;
    }

    const qtyToAdd = Math.min(desiredQty, availableToAdd);
    if (qtyToAdd < desiredQty) {
      adjustedCount += 1;
    }

    const result = addToCart(liveProduct, qtyToAdd, { silent: true });
    if (result?.ok) {
      addedCount += 1;
    } else {
      skippedNames.push(displayName);
    }
  }

  if (addedCount > 0) {
    if (skippedNames.length > 0) {
      toast.warning(
        `Đã thêm ${addedCount} sản phẩm vào giỏ. Bỏ qua ${skippedNames.length} sản phẩm hết hàng/ngừng bán: ${skippedNames.join(', ')}.`,
        { title: 'Đã thêm sản phẩm khả dụng vào giỏ', duration: 5500 }
      );
    } else if (adjustedCount > 0) {
      toast.success(
        `Đã thêm ${addedCount} sản phẩm vào giỏ hàng (đã tự động điều chỉnh số lượng theo tồn kho hiện tại).`
      );
    } else {
      toast.success(`Đã thêm ${addedCount} sản phẩm từ đơn hàng vào giỏ hàng!`);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OPEN_CART_DRAWER_EVENT));
    }
  } else {
    toast.warning(
      'Rất tiếc, các sản phẩm trong đơn này hiện đã hết hàng, ngừng kinh doanh hoặc đã đạt số lượng tối đa trong giỏ.',
      { title: 'Không thể thêm sản phẩm' }
    );
  }

  return { addedCount, skippedNames };
}
