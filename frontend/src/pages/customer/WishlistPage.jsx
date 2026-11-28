import {
  ArrowRight,
  Check,
  ChevronRight,
  Heart,
  Loader2,
  Lock,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProductImage } from '../../components/common/ProductImage';
import { openCartDrawer } from '../../components/customer/CartDrawer';
import { useCart } from '../../contexts/CartContext';
import { useCustomerAuth } from '../../contexts/PortalAuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWishlist } from '../../contexts/WishlistContext';
import { formatCurrency } from '../../utils/format';

export function WishlistPage() {
  const { isAuthenticated } = useCustomerAuth();
  const { wishlistItems, loading, toggleWishlist } = useWishlist();
  const { addToCart, getItemQuantity } = useCart();
  const toast = useToast();

  const handleAddToCart = (product) => {
    const stock = Math.max(0, Number(product.stock_quantity ?? 0));
    const inCartQty = getItemQuantity(product.id);
    if (stock <= 0 || inCartQty >= stock) return;

    const result = addToCart(product, 1);
    if (result.ok) {
      toast.success(result.message, { title: 'Lumière Beauté' });
      openCartDrawer({ product });
    }
  };

  return (
    <div className="pb-20">
      {/* Header Banner */}
      <div className="border-b border-champagne-200/80 bg-gradient-to-br from-champagne-50 via-white to-lumiere-50/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-7 sm:py-9">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-xs font-medium text-stone-500 mb-3"
          >
            <Link to="/" className="hover:text-lumiere-700 transition-colors">
              Trang chủ
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-stone-400" />
            <span className="font-semibold text-stone-900">Sản phẩm yêu thích</span>
          </nav>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold text-stone-950 flex items-center gap-3">
                <Heart className="h-7 w-7 text-rose-500 fill-rose-500 shrink-0" />
                <span>Danh Sách Yêu Thích</span>
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-stone-600">
                {isAuthenticated
                  ? wishlistItems.length > 0
                    ? `Bạn đang lưu ${wishlistItems.length} sản phẩm mỹ phẩm yêu thích.`
                    : 'Lưu giữ những dòng mỹ phẩm bạn quan tâm để dễ dàng chọn mua bất cứ lúc nào.'
                  : 'Đăng nhập tài khoản thành viên Lumière để đồng bộ danh sách yêu thích của bạn.'}
              </p>
            </div>

            <Link
              to="/products"
              className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-5 py-2.5 text-xs font-bold text-stone-800 hover:border-stone-950 transition-colors"
            >
              <span>Tiếp tục khám phá</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8">
        {!isAuthenticated ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-stone-200/80 bg-white px-6 py-14 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-4">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="font-serif text-2xl font-bold text-stone-950">
              Đăng nhập để xem sản phẩm yêu thích
            </h2>
            <p className="mt-2 text-sm text-stone-500">
              Danh sách yêu thích được lưu trực tiếp vào tài khoản thành viên Lumière Beauté của bạn.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/login"
                state={{ from: { pathname: '/wishlist' } }}
                className="inline-flex items-center gap-2 rounded-full bg-stone-950 px-6 py-3 text-sm font-bold text-white hover:bg-lumiere-800 transition-colors"
              >
                <span>Đăng nhập ngay</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/products"
                className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-6 py-3 text-sm font-bold text-stone-700 hover:border-stone-900 transition-colors"
              >
                <span>Xem cửa hàng</span>
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-stone-500">
            <Loader2 className="h-8 w-8 animate-spin text-lumiere-700" />
            <p className="text-sm font-medium">Đang tải danh sách yêu thích...</p>
          </div>
        ) : wishlistItems.length === 0 ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-stone-200/80 bg-white px-6 py-14 text-center shadow-sm">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 mb-4">
              <Heart className="h-7 w-7" />
            </div>
            <h2 className="font-serif text-2xl font-bold text-stone-950">
              Chưa có sản phẩm yêu thích nào
            </h2>
            <p className="mt-2 text-sm text-stone-500">
              Hãy bấm biểu tượng trái tim trên bất kỳ sản phẩm nào để lưu lại cho chu trình chăm sóc
              da của bạn.
            </p>
            <Link
              to="/products"
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-stone-950 px-7 py-3.5 text-sm font-bold text-white shadow-md hover:bg-lumiere-800 transition-colors"
            >
              <Sparkles className="h-4 w-4" />
              <span>Khám Phá Sản Phẩm Ngay</span>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {wishlistItems.map((product) => {
              const prodId = Number(product.id ?? product.product_id);
              const stock = Math.max(0, Number(product.stock_quantity ?? 0));
              const inCartQty = getItemQuantity(prodId);
              const isOutOfStock = stock <= 0;
              const isMaxInCart = !isOutOfStock && inCartQty >= stock;
              const reviewCount = Math.max(0, Number(product.review_count ?? 0));
              const avgRating = Number(product.avg_rating ?? 0);

              return (
                <article
                  key={prodId}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-sm transition-all hover:border-stone-300 hover:shadow-lg"
                >
                  <div className="relative aspect-[4/4.2] w-full overflow-hidden bg-[#FAF8F5]">
                    <Link to={`/products/${prodId}`} className="block h-full w-full">
                      <ProductImage
                        src={product.image_url}
                        alt={product.name}
                        showFallbackCaption
                        className="h-full w-full transition-transform duration-500 group-hover:scale-105"
                      />
                    </Link>
                    <button
                      type="button"
                      onClick={() => toggleWishlist(prodId)}
                      aria-label={`Bỏ yêu thích ${product.name}`}
                      title="Xóa khỏi yêu thích"
                      className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-rose-200 bg-white/95 text-rose-600 shadow-sm hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-lumiere-700">
                        {product.brand_name || 'Lumière'}
                      </span>
                      {reviewCount > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-stone-600 shrink-0">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          <span>{avgRating.toFixed(1)}</span>
                          <span className="text-stone-400">({reviewCount})</span>
                        </span>
                      ) : (
                        <span className="text-[10.5px] text-stone-400 shrink-0">
                          Chưa có đánh giá
                        </span>
                      )}
                    </div>

                    <Link
                      to={`/products/${prodId}`}
                      className="mt-1.5 line-clamp-2 min-h-[2.45rem] text-sm font-semibold text-stone-900 hover:text-lumiere-700 transition-colors"
                    >
                      {product.name}
                    </Link>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-stone-100 pt-2.5">
                      <span className="text-base font-bold text-stone-950">
                        {formatCurrency(product.price)}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          isOutOfStock ? 'text-stone-400' : 'text-emerald-700'
                        }`}
                      >
                        {isOutOfStock ? 'Tạm hết hàng' : `Còn ${stock}`}
                      </span>
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={isOutOfStock || isMaxInCart}
                        onClick={() => handleAddToCart({ ...product, id: prodId })}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-colors ${
                          isOutOfStock
                            ? 'cursor-not-allowed bg-stone-100 text-stone-400'
                            : isMaxInCart
                              ? 'cursor-not-allowed bg-champagne-100 text-champagne-900'
                              : 'bg-stone-950 text-white hover:bg-lumiere-800'
                        }`}
                      >
                        {isOutOfStock ? (
                          <span>Hết hàng</span>
                        ) : isMaxInCart ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Tối đa ({inCartQty})</span>
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span>Thêm vào giỏ</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default WishlistPage;
