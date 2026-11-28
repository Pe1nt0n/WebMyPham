import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  customerApi,
  isCanceledRequest,
  publicApi,
  STORAGE_KEYS,
} from '../api/clients';
import { formatCurrency } from '../utils/format';
import { useCustomerAuth } from './PortalAuthContext';
import { useToast } from './ToastContext';

const CartContext = createContext(null);
const GUEST_CART_FLAG_KEY = 'lumiere_cart_guest';
const CART_SYNC_CHANNEL = 'lumiere_cart_sync';
const CART_SYNC_SIGNAL_KEY = 'lumiere_cart_sync_signal';

function normalizeCartItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = Number(raw.id ?? raw.product_id);
  if (!Number.isFinite(id) || id <= 0) return null;

  const price = Math.max(0, Number(raw.price ?? raw.unit_price ?? 0) || 0);
  const stockQuantity = Math.max(0, Math.floor(Number(raw.stock_quantity ?? 0) || 0));
  const status = raw.status || 'ACTIVE';
  const isOutOfStock = stockQuantity <= 0 || status !== 'ACTIVE';

  const rawQty = Math.max(1, Math.floor(Number(raw.quantity ?? 1) || 1));
  const quantity = isOutOfStock ? rawQty : Math.min(rawQty, stockQuantity);
  const name = String(raw.name || raw.product_name || 'Sản phẩm mỹ phẩm');

  return {
    id,
    product_id: id,
    name,
    product_name: name,
    brand_id: raw.brand_id ?? null,
    brand_name: raw.brand_name || '',
    category_id: raw.category_id ?? null,
    category_name: raw.category_name || '',
    volume: raw.volume || '',
    skin_type: raw.skin_type || '',
    status,
    isOutOfStock,
    image_url: raw.image_url || '',
    price,
    unit_price: price,
    stock_quantity: stockQuantity,
    quantity,
    subtotal: price * quantity,
  };
}

function readCartFromStorage() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.CART);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeCartItem).filter(Boolean);
  } catch {
    window.localStorage.removeItem(STORAGE_KEYS.CART);
    return [];
  }
}

function extractServerCartItems(response) {
  const payload = response?.data?.data ?? response?.data;
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.items)
      ? payload.items
      : [];
  return rawList.map(normalizeCartItem).filter(Boolean);
}

function toServerCartPayload(list) {
  return {
    items: (Array.isArray(list) ? list : [])
      .map((item) => ({
        product_id: Number(item.id ?? item.product_id),
        quantity: Math.max(1, Math.floor(Number(item.quantity ?? 1) || 1)),
      }))
      .filter((item) => Number.isFinite(item.product_id) && item.product_id > 0),
  };
}

export function CartProvider({ children }) {
  const toast = useToast();
  const { isAuthenticated, user, loading: authLoading } = useCustomerAuth();

  const [items, setItems] = useState(readCartFromStorage);
  const [syncing, setSyncing] = useState(false);
  const [syncNotices, setSyncNotices] = useState([]);
  const itemsRef = useRef(items);
  const syncedUserIdRef = useRef(null);
  const mutationSeqRef = useRef(0);
  const hydrateSeqRef = useRef(0);
  const isHydratingRef = useRef(false);
  const cartChannelRef = useRef(null);

  useEffect(() => {
    itemsRef.current = items;
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(items));
  }, [items]);

  const broadcastCartSync = useCallback((nextItems, targetUserId) => {
    if (typeof window === 'undefined') return;
    const message = {
      type: 'CART_SYNC',
      userId: targetUserId ?? null,
      items: Array.isArray(nextItems) ? nextItems : [],
      ts: Date.now(),
    };
    if (cartChannelRef.current) {
      try {
        cartChannelRef.current.postMessage(message);
        return;
      } catch {
        // Fallback to localStorage below
      }
    }
    try {
      window.localStorage.setItem(CART_SYNC_SIGNAL_KEY, JSON.stringify(message));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  // Đồng bộ giỏ hàng giữa nhiều tab trình duyệt (cho cả Khách vãng lai & Thành viên đã đăng nhập)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const applyIncomingCart = (rawItems) => {
      const normalized = (Array.isArray(rawItems) ? rawItems : [])
        .map(normalizeCartItem)
        .filter(Boolean);
      itemsRef.current = normalized;
      setItems(normalized);
      if (normalized.length === 0) {
        setSyncNotices([]);
      }
    };

    const handleSyncMessage = (message) => {
      if (!message || message.type !== 'CART_SYNC') return;
      if (isAuthenticated && user?.id) {
        if (Number(message.userId) !== Number(user.id)) return;
      } else if (message.userId) {
        return;
      }
      applyIncomingCart(message.items);
    };

    let channel = null;
    if (typeof window.BroadcastChannel === 'function') {
      channel = new window.BroadcastChannel(CART_SYNC_CHANNEL);
      cartChannelRef.current = channel;
      channel.onmessage = (event) => handleSyncMessage(event.data);
    }

    const handleStorage = (event) => {
      if (event.key === CART_SYNC_SIGNAL_KEY && event.newValue) {
        try {
          handleSyncMessage(JSON.parse(event.newValue));
        } catch {
          // Ignore malformed payloads
        }
        return;
      }
      if (event.key === STORAGE_KEYS.CART && !isAuthenticated) {
        applyIncomingCart(readCartFromStorage());
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      if (channel) {
        channel.close();
      }
      cartChannelRef.current = null;
    };
  }, [isAuthenticated, user?.id]);

  const markGuestCartDirty = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!isAuthenticated) {
      window.localStorage.setItem(GUEST_CART_FLAG_KEY, '1');
    }
  }, [isAuthenticated]);

  const persistToServer = useCallback(
    async (nextItems) => {
      if (!isAuthenticated) return;
      // Nếu đang hydrate/merge khi vừa đăng nhập, để hydrateAndMergeServerCart xử lý hợp nhất
      if (isHydratingRef.current) return;

      const seq = ++mutationSeqRef.current;
      const preservedOos = (Array.isArray(nextItems) ? nextItems : []).filter(
        (item) => item.isOutOfStock
      );
      const activeItems = (Array.isArray(nextItems) ? nextItems : []).filter(
        (item) => !item.isOutOfStock
      );

      try {
        if (activeItems.length === 0) {
          await customerApi.delete('/cart', { _silentAuthCheck: true });
          if (seq !== mutationSeqRef.current) return;
          broadcastCartSync(preservedOos, user?.id);
          return;
        }

        const res = await customerApi.put('/cart', toServerCartPayload(activeItems), {
          _silentAuthCheck: true,
        });
        if (seq !== mutationSeqRef.current) return;

        const serverItems = extractServerCartItems(res);
        const extraOos = preservedOos.filter(
          (oos) => !serverItems.some((srv) => srv.id === oos.id)
        );
        const combined = [...serverItems, ...extraOos];
        itemsRef.current = combined;
        setItems(combined);
        broadcastCartSync(combined, user?.id);
      } catch {
        // Giữ trạng thái local hiện tại nếu mạng chập chờn
      }
    },
    [isAuthenticated, user?.id, broadcastCartSync]
  );

  // Đồng bộ giỏ hàng Server khi Khách hàng đăng nhập hoặc đăng xuất
  useEffect(() => {
    if (authLoading) return undefined;

    if (!isAuthenticated || !user?.id) {
      // Nếu vừa đăng xuất khỏi tài khoản Khách hàng, làm sạch giỏ cũ để không lộ giỏ giữa các tài khoản
      if (syncedUserIdRef.current !== null) {
        const previousUserId = syncedUserIdRef.current;
        syncedUserIdRef.current = null;
        isHydratingRef.current = false;
        mutationSeqRef.current += 1;
        itemsRef.current = [];
        setItems([]);
        setSyncNotices([]);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(STORAGE_KEYS.CART);
          window.localStorage.removeItem(GUEST_CART_FLAG_KEY);
        }
        broadcastCartSync([], previousUserId);
      }
      return undefined;
    }

    if (syncedUserIdRef.current === user.id) {
      return undefined;
    }

    const controller = new AbortController();
    const hydrateSeq = ++hydrateSeqRef.current;
    let seq = ++mutationSeqRef.current;
    isHydratingRef.current = true;

    const hydrateAndMergeServerCart = async () => {
      setSyncing(true);
      try {
        const hasGuestDraft =
          typeof window !== 'undefined' &&
          window.localStorage.getItem(GUEST_CART_FLAG_KEY) === '1';
        let localItems = hasGuestDraft ? readCartFromStorage() : [];

        const getRes = await customerApi.get('/cart', {
          signal: controller.signal,
          _silentAuthCheck: true,
        });
        if (controller.signal.aborted) return;

        const serverItems = extractServerCartItems(getRes);

        // Nếu người dùng vừa thao tác giỏ hàng trong lúc GET /cart đang chạy, dùng snapshot local mới nhất
        if (seq !== mutationSeqRef.current) {
          localItems = itemsRef.current;
          seq = ++mutationSeqRef.current;
        }

        let finalItems = serverItems;

        if (localItems.length > 0) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const activeLocal = localItems.filter((item) => !item.isOutOfStock);
            const oosLocal = localItems.filter((item) => item.isOutOfStock);

            const mergedMap = new Map();
            for (const sItem of serverItems) {
              if (!sItem.isOutOfStock) {
                mergedMap.set(sItem.id, sItem.quantity);
              }
            }
            for (const lItem of activeLocal) {
              mergedMap.set(lItem.id, (mergedMap.get(lItem.id) || 0) + lItem.quantity);
            }

            const mergedPayload = Array.from(mergedMap.entries()).map(
              ([product_id, quantity]) => ({ product_id, quantity })
            );

            let putItems = [];
            if (mergedPayload.length > 0) {
              const putRes = await customerApi.put(
                '/cart',
                { items: mergedPayload },
                { signal: controller.signal, _silentAuthCheck: true }
              );
              if (controller.signal.aborted) return;
              putItems = extractServerCartItems(putRes);
            } else {
              await customerApi.delete('/cart', {
                signal: controller.signal,
                _silentAuthCheck: true,
              });
              if (controller.signal.aborted) return;
            }

            const serverOos = serverItems.filter(
              (s) => s.isOutOfStock && !putItems.some((p) => p.id === s.id)
            );
            const extraOos = oosLocal.filter(
              (l) => !putItems.some((p) => p.id === l.id) && !serverOos.some((s) => s.id === l.id)
            );
            finalItems = [...putItems, ...serverOos, ...extraOos];

            if (seq === mutationSeqRef.current) {
              break;
            }
            localItems = itemsRef.current;
            seq = ++mutationSeqRef.current;
          }
        } else if (seq !== mutationSeqRef.current) {
          const activeLocal = itemsRef.current.filter((item) => !item.isOutOfStock);
          const mergedMap = new Map();
          for (const sItem of serverItems) {
            if (!sItem.isOutOfStock) {
              mergedMap.set(sItem.id, sItem.quantity);
            }
          }
          for (const lItem of activeLocal) {
            mergedMap.set(lItem.id, (mergedMap.get(lItem.id) || 0) + lItem.quantity);
          }

          const mergedPayload = Array.from(mergedMap.entries()).map(
            ([product_id, quantity]) => ({ product_id, quantity })
          );
          if (mergedPayload.length > 0) {
            const putRes = await customerApi.put(
              '/cart',
              { items: mergedPayload },
              { signal: controller.signal, _silentAuthCheck: true }
            );
            if (controller.signal.aborted) return;
            finalItems = extractServerCartItems(putRes);
          }
        }

        if (controller.signal.aborted) return;

        itemsRef.current = finalItems;
        setItems(finalItems);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(GUEST_CART_FLAG_KEY);
        }
        syncedUserIdRef.current = user.id;
        broadcastCartSync(finalItems, user.id);
      } catch (err) {
        if (isCanceledRequest(err)) return;
      } finally {
        if (hydrateSeq === hydrateSeqRef.current) {
          isHydratingRef.current = false;
          setSyncing(false);
        }
      }
    };

    hydrateAndMergeServerCart();
    return () => controller.abort();
  }, [authLoading, isAuthenticated, user?.id, broadcastCartSync]);

  const dismissSyncNotices = useCallback(() => {
    setSyncNotices([]);
  }, []);

  /**
   * Đối chiếu & đồng bộ toàn bộ mặt hàng trong giỏ với dữ liệu mới nhất từ GET /api/products:
   * - Tự động gỡ mặt hàng đã chuyển sang HIDDEN / bị xóa hoặc vừa hết hàng (stock_quantity = 0)
   * - Hạ số lượng đặt về trần tồn kho thực tế nếu nhân viên vừa điều chỉnh giảm kho
   * - Cập nhật đơn giá mới nhất nếu cửa hàng thay đổi giá niêm yết và thông báo rõ cho khách
   */
  const syncCart = useCallback(
    async ({ silent = false, signal } = {}) => {
      if (!Array.isArray(itemsRef.current) || itemsRef.current.length === 0) {
        return {
          ok: true,
          hasChanges: false,
          priceChanged: false,
          stockChanged: false,
          removedCount: 0,
          notices: [],
          items: [],
        };
      }

      const mergeWithLiveProducts = (currentItems, liveMap, unavailableIds = new Set()) => {
        const nextItems = [];
        const notices = [];
        let priceChanged = false;
        let stockChanged = false;
        let removedCount = 0;
        let silentMetadataUpdated = false;

        for (const cartItem of currentItems) {
          const itemId = Number(cartItem.id);
          const live = liveMap.get(itemId);

          if (!live && !unavailableIds.has(itemId)) {
            nextItems.push(cartItem);
            continue;
          }

          if (!live || live.status !== 'ACTIVE') {
            removedCount += 1;
            if (!cartItem.isOutOfStock) {
              stockChanged = true;
              notices.push(
                `Sản phẩm "${cartItem.name}" hiện đã tạm ngừng kinh doanh. Vui lòng xóa khỏi giỏ hàng trước khi thanh toán.`
              );
            }
            nextItems.push({
              ...cartItem,
              status: live?.status || 'HIDDEN',
              stock_quantity: 0,
              isOutOfStock: true,
              subtotal: cartItem.price * cartItem.quantity,
            });
            continue;
          }

          const liveStock = Math.max(0, Math.floor(Number(live.stock_quantity ?? 0) || 0));
          if (liveStock <= 0) {
            removedCount += 1;
            if (!cartItem.isOutOfStock) {
              stockChanged = true;
              notices.push(
                `Sản phẩm "${live.name}" hiện đã hết hàng trong kho. Vui lòng xóa khỏi giỏ hàng trước khi thanh toán.`
              );
            }
            nextItems.push({
              ...cartItem,
              ...live,
              id: Number(live.id),
              product_id: Number(live.id),
              stock_quantity: 0,
              status: live.status || 'ACTIVE',
              isOutOfStock: true,
              subtotal: Math.max(0, Number(live.price ?? cartItem.price) || 0) * cartItem.quantity,
            });
            continue;
          }

          const livePrice = Math.max(0, Number(live.price ?? 0) || 0);
          let resolvedQty = cartItem.quantity;

          if (cartItem.isOutOfStock) {
            silentMetadataUpdated = true;
          }

          if (cartItem.quantity > liveStock) {
            resolvedQty = liveStock;
            stockChanged = true;
            notices.push(
              `Số lượng "${live.name}" đã được điều chỉnh từ ${cartItem.quantity} xuống ${liveStock} theo tồn kho thực tế.`
            );
          }

          if (Math.round(livePrice) !== Math.round(cartItem.price)) {
            priceChanged = true;
            notices.push(
              `Giá niêm yết của "${live.name}" đã cập nhật từ ${formatCurrency(
                cartItem.price
              )} sang ${formatCurrency(livePrice)}.`
            );
          }

          if (
            liveStock !== cartItem.stock_quantity ||
            live.name !== cartItem.name ||
            (live.image_url || '') !== (cartItem.image_url || '') ||
            (live.volume || '') !== (cartItem.volume || '') ||
            (live.skin_type || '') !== (cartItem.skin_type || '') ||
            (live.brand_name || '') !== (cartItem.brand_name || '')
          ) {
            silentMetadataUpdated = true;
          }

          const refreshed = normalizeCartItem({
            ...cartItem,
            ...live,
            id: Number(live.id),
            price: livePrice,
            stock_quantity: liveStock,
            quantity: resolvedQty,
          });

          if (refreshed) {
            nextItems.push(refreshed);
          }
        }

        const hasChanges = notices.length > 0;
        return {
          items: nextItems,
          notices,
          hasChanges,
          priceChanged,
          stockChanged,
          removedCount,
          changed: hasChanges || silentMetadataUpdated,
        };
      };

      setSyncing(true);
      try {
        const res = await publicApi.get('/products', { signal });
        const liveProducts = Array.isArray(res.data?.data) ? res.data.data : [];
        const liveMap = new Map(liveProducts.map((prod) => [Number(prod.id), prod]));
        const unavailableIds = new Set();

        // Fallback GET /products/:id cho những mặt hàng không có trong trang đầu /products
        // (bảo vệ khi /products có phân trang mặc định), chỉ đánh dấu ngừng bán khi 404 hoặc status !== 'ACTIVE'
        const missingIds = Array.from(
          new Set(
            itemsRef.current
              .map((item) => Number(item.id ?? item.product_id))
              .filter((id) => Number.isFinite(id) && id > 0 && !liveMap.has(id))
          )
        );

        if (missingIds.length > 0) {
          await Promise.all(
            missingIds.map(async (productId) => {
              try {
                const singleRes = await publicApi.get(`/products/${productId}`, { signal });
                const singleProduct = singleRes.data?.data || null;
                if (singleProduct && Number(singleProduct.id) > 0) {
                  liveMap.set(Number(singleProduct.id), singleProduct);
                } else {
                  unavailableIds.add(productId);
                }
              } catch (singleErr) {
                if (isCanceledRequest(singleErr)) {
                  throw singleErr;
                }
                if (singleErr?.response?.status === 404) {
                  unavailableIds.add(productId);
                }
              }
            })
          );
        }

        if (signal?.aborted) {
          return {
            ok: false,
            canceled: true,
            hasChanges: false,
            priceChanged: false,
            stockChanged: false,
            removedCount: 0,
            notices: [],
            items: itemsRef.current,
          };
        }

        const latestOutcome = mergeWithLiveProducts(itemsRef.current, liveMap, unavailableIds);

        setItems((prevItems) => {
          const merged = mergeWithLiveProducts(prevItems, liveMap, unavailableIds);
          if (!merged.changed) {
            return prevItems;
          }
          itemsRef.current = merged.items;
          return merged.items;
        });

        if (latestOutcome.hasChanges) {
          setSyncNotices(latestOutcome.notices);
          if (isAuthenticated) {
            persistToServer(latestOutcome.items);
          } else {
            broadcastCartSync(latestOutcome.items, null);
          }
          if (!silent) {
            toast.warning(latestOutcome.notices[0], {
              title: 'Đã cập nhật giỏ hàng theo kho thực tế',
              duration: 5000,
            });
          }
        }

        return {
          ok: true,
          hasChanges: latestOutcome.hasChanges,
          priceChanged: latestOutcome.priceChanged,
          stockChanged: latestOutcome.stockChanged,
          removedCount: latestOutcome.removedCount,
          notices: latestOutcome.notices,
          items: latestOutcome.items,
        };
      } catch (err) {
        if (isCanceledRequest(err)) {
          return {
            ok: false,
            canceled: true,
            hasChanges: false,
            priceChanged: false,
            stockChanged: false,
            removedCount: 0,
            notices: [],
            items: itemsRef.current,
          };
        }
        return {
          ok: false,
          hasChanges: false,
          priceChanged: false,
          stockChanged: false,
          removedCount: 0,
          notices: [],
          items: itemsRef.current,
        };
      } finally {
        if (!signal?.aborted) {
          setSyncing(false);
        }
      }
    },
    [isAuthenticated, persistToServer, broadcastCartSync, toast]
  );

  const getItemQuantity = useCallback(
    (productId) => {
      const targetId = Number(productId);
      const found = items.find((item) => item.id === targetId);
      return found ? found.quantity : 0;
    },
    [items]
  );

  const addToCart = useCallback(
    (product, qty = 1, options = {}) => {
      const silent = Boolean(options?.silent);
      const productId = Number(product?.id ?? product?.product_id);

      if (!product || !Number.isFinite(productId) || productId <= 0) {
        const message = 'Thông tin sản phẩm không hợp lệ.';
        if (!silent) toast.error(message);
        return { ok: false, code: 'INVALID_PRODUCT', message };
      }

      const requestedQty = Math.floor(Number(qty));
      if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
        const message = 'Số lượng thêm vào giỏ hàng phải lớn hơn 0.';
        if (!silent) toast.warning(message);
        return { ok: false, code: 'INVALID_QUANTITY', message };
      }

      const productName = product.name || product.product_name || 'Sản phẩm';
      const stock = Math.max(0, Math.floor(Number(product.stock_quantity ?? 0)));

      if (stock <= 0) {
        const message = `Sản phẩm "${productName}" hiện đang tạm hết hàng.`;
        if (!silent) toast.warning(message);
        return { ok: false, code: 'OUT_OF_STOCK', message, availableStock: 0 };
      }

      const currentList = itemsRef.current;
      const existing = currentList.find((item) => item.id === productId);
      const currentQty = existing ? existing.quantity : 0;
      const nextTotalQty = currentQty + requestedQty;

      if (nextTotalQty > stock) {
        const message =
          currentQty >= stock
            ? `Bạn đã thêm tối đa ${stock} sản phẩm "${productName}" theo số lượng tồn kho hiện có.`
            : `Kho chỉ còn ${stock} sản phẩm "${productName}" (giỏ hàng của bạn đang có ${currentQty}).`;
        if (!silent) toast.warning(message);
        return {
          ok: false,
          code: 'INSUFFICIENT_STOCK',
          message,
          availableStock: stock,
          currentQuantity: currentQty,
        };
      }

      const normalized = normalizeCartItem({
        ...existing,
        ...product,
        id: productId,
        stock_quantity: stock,
        quantity: nextTotalQty,
      });

      const existsInCurrent = currentList.some((i) => i.id === productId);
      const updated = existsInCurrent
        ? currentList.map((i) => (i.id === productId ? normalized : i))
        : [...currentList, normalized];

      itemsRef.current = updated;
      setItems(updated);
      markGuestCartDirty();
      if (!isAuthenticated) {
        broadcastCartSync(updated, null);
      }
      persistToServer(updated);

      return {
        ok: true,
        message: `Đã thêm "${productName}" vào giỏ hàng.`,
        quantity: nextTotalQty,
        item: normalized,
      };
    },
    [isAuthenticated, markGuestCartDirty, persistToServer, broadcastCartSync, toast]
  );

  const updateQuantity = useCallback(
    (productId, qty, options = {}) => {
      const silent = Boolean(options?.silent);
      const targetId = Number(productId);
      const currentList = itemsRef.current;
      const existing = currentList.find((item) => item.id === targetId);

      if (!existing) {
        return {
          ok: false,
          code: 'NOT_IN_CART',
          message: 'Không tìm thấy sản phẩm trong giỏ hàng.',
        };
      }

      const parsedQty = Math.floor(Number(qty));
      if (!Number.isFinite(parsedQty)) {
        return {
          ok: false,
          code: 'INVALID_QUANTITY',
          message: 'Số lượng cập nhật không hợp lệ.',
        };
      }

      if (parsedQty <= 0) {
        const updated = currentList.filter((item) => item.id !== targetId);
        itemsRef.current = updated;
        setItems(updated);
        markGuestCartDirty();
        if (!isAuthenticated) {
          broadcastCartSync(updated, null);
        }
        persistToServer(updated);
        return {
          ok: true,
          removed: true,
          quantity: 0,
          message: `Đã xóa "${existing.name}" khỏi giỏ hàng.`,
        };
      }

      const maxStock = Math.max(0, Math.floor(Number(existing.stock_quantity ?? 0)));

      if (maxStock <= 0 || existing.isOutOfStock) {
        const message = `Sản phẩm "${existing.name}" hiện đã hết hàng hoặc ngừng kinh doanh. Vui lòng xóa khỏi giỏ hàng.`;
        if (!silent) toast.warning(message);
        const updated = currentList.map((item) =>
          item.id === targetId
            ? { ...item, isOutOfStock: true, stock_quantity: 0 }
            : item
        );
        itemsRef.current = updated;
        setItems(updated);
        return {
          ok: false,
          code: 'OUT_OF_STOCK',
          message,
          availableStock: 0,
        };
      }

      if (parsedQty > maxStock) {
        const message = `Sản phẩm "${existing.name}" chỉ còn tối đa ${maxStock} sản phẩm trong kho.`;
        if (!silent) toast.warning(message);

        if (existing.quantity !== maxStock) {
          const updated = currentList.map((item) =>
            item.id === targetId
              ? { ...item, quantity: maxStock, subtotal: item.price * maxStock }
              : item
          );
          itemsRef.current = updated;
          setItems(updated);
          markGuestCartDirty();
          if (!isAuthenticated) {
            broadcastCartSync(updated, null);
          }
          persistToServer(updated);
        }

        return {
          ok: false,
          code: 'INSUFFICIENT_STOCK',
          message,
          availableStock: maxStock,
          quantity: maxStock,
        };
      }

      const updated = currentList.map((item) =>
        item.id === targetId
          ? { ...item, quantity: parsedQty, subtotal: item.price * parsedQty }
          : item
      );
      itemsRef.current = updated;
      setItems(updated);
      markGuestCartDirty();
      if (!isAuthenticated) {
        broadcastCartSync(updated, null);
      }
      persistToServer(updated);

      return {
        ok: true,
        quantity: parsedQty,
        message: 'Đã cập nhật số lượng sản phẩm.',
      };
    },
    [isAuthenticated, markGuestCartDirty, persistToServer, broadcastCartSync, toast]
  );

  const removeFromCart = useCallback(
    (productId) => {
      const targetId = Number(productId);
      const updated = itemsRef.current.filter((item) => item.id !== targetId);
      itemsRef.current = updated;
      setItems(updated);
      markGuestCartDirty();
      if (!isAuthenticated) {
        broadcastCartSync(updated, null);
      }
      persistToServer(updated);
    },
    [isAuthenticated, markGuestCartDirty, persistToServer, broadcastCartSync]
  );

  const clearCart = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
    setSyncNotices([]);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(GUEST_CART_FLAG_KEY);
    }
    broadcastCartSync([], isAuthenticated ? user?.id : null);
    if (isAuthenticated) {
      mutationSeqRef.current += 1;
      customerApi.delete('/cart', { _silentAuthCheck: true }).catch(() => {});
    }
  }, [isAuthenticated, user?.id, broadcastCartSync]);

  const totalItems = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const totalAmount = useMemo(
    () => items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items]
  );

  const hasOutOfStockItems = useMemo(
    () => items.some((item) => Boolean(item.isOutOfStock)),
    [items]
  );

  const value = useMemo(
    () => ({
      items,
      totalItems,
      totalAmount,
      hasOutOfStockItems,
      syncing,
      syncNotices,
      dismissSyncNotices,
      syncCart,
      getItemQuantity,
      addToCart,
      updateQuantity,
      removeFromCart,
      clearCart,
    }),
    [
      items,
      totalItems,
      totalAmount,
      hasOutOfStockItems,
      syncing,
      syncNotices,
      dismissSyncNotices,
      syncCart,
      getItemQuantity,
      addToCart,
      updateQuantity,
      removeFromCart,
      clearCart,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart() phải được sử dụng bên trong <CartProvider>.');
  }
  return ctx;
}
