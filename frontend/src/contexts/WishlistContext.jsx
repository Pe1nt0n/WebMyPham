import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { customerApi, getApiErrorMessage, isCanceledRequest } from '../api/clients';
import { useCustomerAuth } from './PortalAuthContext';
import { useToast } from './ToastContext';

const WishlistContext = createContext(null);

export function WishlistProvider({ children }) {
  const { isAuthenticated, user } = useCustomerAuth();
  const toast = useToast();

  const [wishlistItems, setWishlistItems] = useState([]);
  const [wishlistIdList, setWishlistIdList] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchWishlist = useCallback(
    async ({ signal } = {}) => {
      if (!isAuthenticated) {
        setWishlistItems([]);
        setWishlistIdList([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const res = await customerApi.get('/wishlist', {
          signal,
          _silentAuthCheck: true,
        });
        const payload = res.data?.data || res.data || {};
        const items = Array.isArray(payload.items) ? payload.items : [];
        const ids = Array.isArray(payload.product_ids)
          ? payload.product_ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
          : items.map((item) => Number(item.id ?? item.product_id)).filter((id) => Number.isFinite(id) && id > 0);

        setWishlistItems(items);
        setWishlistIdList(ids);
      } catch (err) {
        if (isCanceledRequest(err)) return;
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated]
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

  const wishlistIds = useMemo(() => new Set(wishlistIdList), [wishlistIdList]);

  const isWishlisted = useCallback(
    (productId) => wishlistIds.has(Number(productId)),
    [wishlistIds]
  );

  const toggleWishlist = useCallback(
    async (productOrId) => {
      const productId =
        typeof productOrId === 'object' && productOrId !== null
          ? Number(productOrId.id ?? productOrId.product_id)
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

      // Cập nhật lạc quan để phản hồi tức thì
      if (currentlySaved) {
        setWishlistIdList((prev) => prev.filter((id) => id !== productId));
        setWishlistItems((prev) =>
          prev.filter((item) => Number(item.id ?? item.product_id) !== productId)
        );
      } else {
        setWishlistIdList((prev) => (prev.includes(productId) ? prev : [...prev, productId]));
      }

      try {
        if (currentlySaved) {
          const res = await customerApi.delete(`/wishlist/${productId}`);
          const nextIds = res.data?.data?.product_ids;
          if (Array.isArray(nextIds)) {
            setWishlistIdList(nextIds.map(Number));
          }
          toast.info('Đã xóa sản phẩm khỏi danh sách yêu thích.');
          return { ok: true, wishlisted: false };
        }

        const res = await customerApi.post(`/wishlist/${productId}`);
        const nextIds = res.data?.data?.product_ids;
        if (Array.isArray(nextIds)) {
          setWishlistIdList(nextIds.map(Number));
        }
        toast.success('Đã thêm sản phẩm vào danh sách yêu thích.');
        // Tải lại danh sách đầy đủ để trang /wishlist luôn mới nhất
        fetchWishlist();
        return { ok: true, wishlisted: true };
      } catch (err) {
        // Hoàn tác khi lỗi mạng/server
        fetchWishlist();
        toast.error(getApiErrorMessage(err, 'Không thể cập nhật danh sách yêu thích.'));
        return { ok: false };
      }
    },
    [isAuthenticated, wishlistIds, toast, fetchWishlist]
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
