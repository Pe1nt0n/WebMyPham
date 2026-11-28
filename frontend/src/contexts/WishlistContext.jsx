import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { customerApi, getApiErrorMessage, isCanceledRequest } from '../api/clients';
import { useCustomerAuth } from './PortalAuthContext';
import { useToast } from './ToastContext';

const WishlistContext = createContext(null);
const WISHLIST_SYNC_CHANNEL = 'lumiere_wishlist_sync';
const WISHLIST_SYNC_STORAGE_KEY = 'lumiere_wishlist_sync_signal';

function normalizeIdList(ids) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
}

export function WishlistProvider({ children }) {
  const { isAuthenticated, user } = useCustomerAuth();
  const toast = useToast();

  const [wishlistItems, setWishlistItems] = useState([]);
  const [wishlistIdList, setWishlistIdList] = useState([]);
  const [loading, setLoading] = useState(false);

  const channelRef = useRef(null);
  const toggleControllerRef = useRef(null);

  const broadcastWishlistSync = useCallback(
    (payload) => {
      if (typeof window === 'undefined' || !user?.id) return;
      const message = {
        ...payload,
        userId: user.id,
        ts: Date.now(),
      };
      if (channelRef.current) {
        try {
          channelRef.current.postMessage(message);
          return;
        } catch {
          // Fallback to localStorage below
        }
      }
      try {
        window.localStorage.setItem(
          WISHLIST_SYNC_STORAGE_KEY,
          JSON.stringify(message)
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    [user?.id]
  );

  const fetchWishlist = useCallback(
    async ({ signal, broadcast = false, silent = false } = {}) => {
      if (!isAuthenticated) {
        setWishlistItems([]);
        setWishlistIdList([]);
        if (!silent) {
          setLoading(false);
        }
        return;
      }

      if (!silent) {
        setLoading(true);
      }
      try {
        const res = await customerApi.get('/wishlist', {
          signal,
          _silentAuthCheck: true,
        });
        if (signal?.aborted) return;

        const payload = res.data?.data || res.data || {};
        const items = Array.isArray(payload.items) ? payload.items : [];
        const ids = Array.isArray(payload.product_ids)
          ? normalizeIdList(payload.product_ids)
          : normalizeIdList(items.map((item) => item.id ?? item.product_id));

        setWishlistItems(items);
        setWishlistIdList(ids);
        if (broadcast) {
          broadcastWishlistSync({
            type: 'WISHLIST_SYNC',
            items,
            productIds: ids,
          });
        }
      } catch (err) {
        if (isCanceledRequest(err)) return;
      } finally {
        if (!silent && !signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [isAuthenticated, broadcastWishlistSync]
  );

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setWishlistItems([]);
      setWishlistIdList([]);
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    fetchWishlist({ signal: controller.signal });
    return () => controller.abort();
  }, [isAuthenticated, user?.id, fetchWishlist]);

  useEffect(() => {
    return () => {
      toggleControllerRef.current?.abort();
    };
  }, []);

  // Đồng bộ danh sách yêu thích giữa các tab trình duyệt
  useEffect(() => {
    if (typeof window === 'undefined' || !isAuthenticated || !user?.id) {
      return undefined;
    }

    const applySyncMessage = (message) => {
      if (!message || Number(message.userId) !== Number(user.id)) return;
      if (Array.isArray(message.productIds)) {
        setWishlistIdList(normalizeIdList(message.productIds));
      }
      if (Array.isArray(message.items)) {
        setWishlistItems(message.items);
      }
    };

    let channel = null;
    if (typeof window.BroadcastChannel === 'function') {
      channel = new window.BroadcastChannel(WISHLIST_SYNC_CHANNEL);
      channelRef.current = channel;
      channel.onmessage = (event) => applySyncMessage(event.data);
    }

    const handleStorage = (event) => {
      if (event.key !== WISHLIST_SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        applySyncMessage(JSON.parse(event.newValue));
      } catch {
        // Ignore malformed cross-tab payloads
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (channel) {
        channel.close();
      }
      channelRef.current = null;
    };
  }, [isAuthenticated, user?.id]);

  const wishlistIds = useMemo(() => new Set(wishlistIdList), [wishlistIdList]);

  const isWishlisted = useCallback(
    (productId) => wishlistIds.has(Number(productId)),
    [wishlistIds]
  );

  const toggleWishlist = useCallback(
    async (productOrId) => {
      const productObj =
        typeof productOrId === 'object' && productOrId !== null ? productOrId : null;
      const productId = productObj
        ? Number(productObj.id ?? productObj.product_id)
        : Number(productOrId);

      if (!Number.isFinite(productId) || productId <= 0) {
        return { ok: false };
      }

      if (!isAuthenticated) {
        toast.info('Vui lòng đăng nhập tài khoản khách hàng để lưu sản phẩm yêu thích.', {
          title: 'Yêu cầu đăng nhập',
        });
        return { ok: false, requiresAuth: true };
      }

      const currentlySaved = wishlistIds.has(productId);
      const prevIds = wishlistIdList;
      const prevItems = wishlistItems;

      const optimisticIds = currentlySaved
        ? prevIds.filter((id) => id !== productId)
        : prevIds.includes(productId)
          ? prevIds
          : [...prevIds, productId];

      const optimisticItems = currentlySaved
        ? prevItems.filter((item) => Number(item.id ?? item.product_id) !== productId)
        : productObj && !prevItems.some((item) => Number(item.id ?? item.product_id) === productId)
          ? [{ ...productObj, id: productId }, ...prevItems]
          : prevItems;

      // Cập nhật lạc quan cả ID list lẫn danh sách chi tiết để phản hồi tức thì
      setWishlistIdList(optimisticIds);
      setWishlistItems(optimisticItems);

      const refreshWithAbort = ({ broadcast = false, silent = false } = {}) => {
        toggleControllerRef.current?.abort();
        const controller = new AbortController();
        toggleControllerRef.current = controller;
        return fetchWishlist({
          signal: controller.signal,
          broadcast,
          silent,
        });
      };

      try {
        if (currentlySaved) {
          const res = await customerApi.delete(`/wishlist/${productId}`);
          const nextIds = Array.isArray(res.data?.data?.product_ids)
            ? normalizeIdList(res.data.data.product_ids)
            : optimisticIds;
          const nextIdSet = new Set(nextIds);
          const nextItems = optimisticItems.filter((item) =>
            nextIdSet.has(Number(item.id ?? item.product_id))
          );
          setWishlistIdList(nextIds);
          setWishlistItems(nextItems);
          toast.info('Đã xóa sản phẩm khỏi danh sách yêu thích.');
          // Đồng bộ ngầm với server (silent: true) và phát sóng trạng thái sạch sau đồng bộ
          refreshWithAbort({ broadcast: true, silent: true });
          return { ok: true, wishlisted: false };
        }

        const res = await customerApi.post(`/wishlist/${productId}`);
        const nextIds = Array.isArray(res.data?.data?.product_ids)
          ? normalizeIdList(res.data.data.product_ids)
          : optimisticIds;
        setWishlistIdList(nextIds);
        toast.success('Đã thêm sản phẩm vào danh sách yêu thích.');
        // Tải lại danh sách đầy đủ ngầm (silent: true, tránh chớp spinner trên WishlistPage) rồi phát sóng trạng thái sạch
        refreshWithAbort({ broadcast: true, silent: true });
        return { ok: true, wishlisted: true };
      } catch (err) {
        setWishlistIdList(prevIds);
        setWishlistItems(prevItems);
        refreshWithAbort({ broadcast: false, silent: true });
        toast.error(getApiErrorMessage(err, 'Không thể cập nhật danh sách yêu thích.'));
        return { ok: false };
      }
    },
    [
      isAuthenticated,
      wishlistIds,
      wishlistIdList,
      wishlistItems,
      toast,
      fetchWishlist,
      broadcastWishlistSync,
    ]
  );

  const value = useMemo(
    () => ({
      wishlistIds,
      wishlistItems,
      wishlistCount: wishlistIds.size,
      loading,
      isWishlisted,
      toggleWishlist,
      refreshWishlist: fetchWishlist,
    }),
    [wishlistIds, wishlistItems, loading, isWishlisted, toggleWishlist, fetchWishlist]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist() phải được sử dụng bên trong <WishlistProvider>.');
  }
  return ctx;
}
