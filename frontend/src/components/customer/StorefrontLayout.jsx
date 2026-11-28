import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Flame,
  Gift,
  Heart,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Package,
  Phone,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  User,
  X,
} from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { isCanceledRequest, publicApi } from '../../api/clients';
import { useCart } from '../../contexts/CartContext';
import { useCustomerAuth } from '../../contexts/PortalAuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWishlist } from '../../contexts/WishlistContext';
import { formatCurrency, isValidEmail } from '../../utils/format';
import { useModalDialog } from '../../utils/useModalDialog';
import { CartDrawer, OPEN_CART_DRAWER_EVENT } from './CartDrawer';
import { OPEN_QUICK_VIEW_EVENT, ProductQuickViewModal } from './ProductQuickViewModal';

const DEFAULT_CATEGORIES = [
  { id: 1, name: 'Chăm sóc da' },
  { id: 2, name: 'Trang điểm' },
  { id: 3, name: 'Chống nắng' },
  { id: 4, name: 'Nước hoa' },
  { id: 5, name: 'Chăm sóc cơ thể & tóc' },
];

const TRENDING_KEYWORDS = [
  'Kem chống nắng La Roche-Posay',
  'Son kem 3CE',
  'Tẩy trang Bí đao Cocoon',
  "Serum BHA Paula's Choice",
  'Nước hoa Miss Dior',
];

const QUICK_SKIN_CONCERNS = ['Da dầu mụn', 'Da nhạy cảm', 'Da khô', 'Da hỗn hợp'];

const POLICY_DETAILS = {
  return14: {
    badge: 'Bảo vệ quyền lợi khách hàng',
    title: 'Chính sách Đổi trả miễn phí 14 ngày',
    summary:
      'Lumière Beauté hỗ trợ đổi hoặc trả hàng miễn phí trong vòng 14 ngày kể từ ngày quý khách nhận hàng, giúp bạn an tâm trải nghiệm dược mỹ phẩm chính ngạch.',
    highlights: [
      'Áp dụng cho sản phẩm còn nguyên niêm phong, tem phụ Tiếng Việt và chưa qua sử dụng.',
      'Hỗ trợ đổi trả trường hợp kích ứng da khi có xác nhận từ bác sĩ hoặc dược sĩ da liễu của Lumière Beauté.',
      'Hoàn tiền nhanh trong 1–3 ngày làm việc qua chuyển khoản hoặc tài khoản thanh toán ban đầu.',
    ],
    icon: CheckCircle2,
  },
  authentic: {
    badge: 'Cam kết chất lượng',
    title: 'Kiểm định Chính ngạch 100% & Tem phụ',
    summary:
      'Toàn bộ mỹ phẩm phân phối tại Lumière Beauté đều được nhập khẩu chính ngạch từ nhà phân phối ủy quyền, bảo quản trong kho lạnh tiêu chuẩn 20–24°C suốt 24/7.',
    highlights: [
      'Đầy đủ hóa đơn VAT, chứng từ nhập khẩu và số công bố mỹ phẩm theo quy định Bộ Y Tế.',
      'Mỗi sản phẩm đều có tem phụ Tiếng Việt ghi rõ thành phần, xuất xứ và hạn sử dụng.',
      'Cam kết đền bù 200% giá trị đơn hàng nếu phát hiện sản phẩm không đạt chuẩn chính hãng.',
    ],
    icon: ShieldCheck,
  },
  shipping2h: {
    badge: 'Vận chuyển tiêu chuẩn Boutique',
    title: 'Chính sách Freeship & Giao hỏa tốc 2H',
    summary:
      'Mọi đơn hàng đều được đóng gói chống sốc tiêu chuẩn Boutique kèm mẫu thử chính hãng phù hợp với tình trạng da.',
    highlights: [
      'Miễn phí vận chuyển tiêu chuẩn toàn quốc cho đơn hàng từ 499.000 ₫.',
      'Phí vận chuyển tiêu chuẩn đồng giá 30.000 ₫ đối với đơn hàng dưới 499.000 ₫.',
      'Hỗ trợ giao hỏa tốc trong 2 giờ tại khu vực nội thành TP. Hồ Chí Minh (khung giờ 08:30 – 20:00).',
    ],
    icon: Truck,
  },
  privacy: {
    badge: 'An toàn dữ liệu',
    title: 'Bảo mật Thông tin & Quyền riêng tư',
    summary:
      'Dữ liệu cá nhân, sổ địa chỉ và lịch sử mua sắm của thành viên Lumière Beauty Club được mã hóa và bảo vệ nghiêm ngặt.',
    highlights: [
      'Thông tin cá nhân chỉ phục vụ cho việc xử lý đơn hàng, giao nhận và tư vấn chăm sóc da theo yêu cầu.',
      'Không chia sẻ, mua bán hoặc trao đổi dữ liệu khách hàng với bất kỳ bên thứ ba nào ngoài đối tác vận chuyển.',
      'Quý khách có thể cập nhật hoặc yêu cầu xóa thông tin tài khoản bất cứ lúc nào trong trang Hồ sơ.',
    ],
    icon: Sparkles,
  },
};

function getInitials(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StorefrontLayout({ children }) {
  const { user, isAuthenticated, logout } = useCustomerAuth();
  const { totalItems, totalAmount } = useCart();
  const { wishlistCount } = useWishlist();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [brands, setBrands] = useState([]);
  const [brandDropdownOpen, setBrandDropdownOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [activePolicy, setActivePolicy] = useState(null);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(false);

  const userMenuRef = useRef(null);
  const brandDropdownRef = useRef(null);
  const searchBoxRef = useRef(null);
  const mobileSearchInputRef = useRef(null);
  const pathnameRef = useRef(location.pathname);

  const closePolicyModal = useCallback(() => setActivePolicy(null), []);
  useModalDialog({ isOpen: Boolean(activePolicy), onClose: closePolicyModal });

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  // Tải danh mục & thương hiệu động cho thanh điều hướng Header
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      publicApi.get('/categories', { signal: controller.signal }),
      publicApi.get('/brands', { signal: controller.signal }),
    ])
      .then(([catRes, brandRes]) => {
        const catList = Array.isArray(catRes.data?.data) ? catRes.data.data : [];
        if (catList.length > 0) {
          setCategories(catList);
        }
        const brandList = Array.isArray(brandRes.data?.data) ? brandRes.data.data : [];
        if (brandList.length > 0) {
          setBrands(brandList);
        }
      })
      .catch((err) => {
        if (isCanceledRequest(err)) return;
      });
    return () => controller.abort();
  }, []);

  // Đồng bộ ô tìm kiếm trên Header khi ở trang /products
  useEffect(() => {
    if (location.pathname === '/products') {
      setQuickSearch(searchParams.get('search') || '');
    } else if (!location.pathname.startsWith('/products')) {
      setQuickSearch('');
    }
  }, [location.pathname, searchParams]);

  // Đóng mọi dropdown / drawer khi chuyển route
  useEffect(() => {
    setUserMenuOpen(false);
    setBrandDropdownOpen(false);
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    setSearchFocused(false);
    setCartDrawerOpen(false);
    setQuickViewProduct(null);
    setActivePolicy(null);
  }, [location.pathname, location.search]);

  // Đóng dropdown tài khoản & gợi ý tìm kiếm & dropdown thương hiệu khi click ra ngoài hoặc bấm Escape
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
        setSearchFocused(false);
      }
      if (brandDropdownRef.current && !brandDropdownRef.current.contains(event.target)) {
        setBrandDropdownOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
        setSearchFocused(false);
        setBrandDropdownOpen(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Lắng nghe custom event mở Mini-Cart & Quick-View toàn trang (chỉ render 1 instance duy nhất)
  useEffect(() => {
    const handleOpenCartDrawer = () => {
      if (pathnameRef.current === '/cart') return;
      setQuickViewProduct(null);
      setCartDrawerOpen(true);
    };

    const handleOpenQuickView = (event) => {
      const targetProduct = event?.detail?.product;
      if (!targetProduct) return;
      setCartDrawerOpen(false);
      setQuickViewProduct(targetProduct);
    };

    window.addEventListener(OPEN_CART_DRAWER_EVENT, handleOpenCartDrawer);
    window.addEventListener(OPEN_QUICK_VIEW_EVENT, handleOpenQuickView);
    return () => {
      window.removeEventListener(OPEN_CART_DRAWER_EVENT, handleOpenCartDrawer);
      window.removeEventListener(OPEN_QUICK_VIEW_EVENT, handleOpenQuickView);
    };
  }, []);

  const closeCartDrawer = useCallback(() => setCartDrawerOpen(false), []);
  const closeQuickView = useCallback(() => setQuickViewProduct(null), []);

  const handleQuickViewAdded = useCallback(() => {
    if (pathnameRef.current !== '/cart') {
      setCartDrawerOpen(true);
    }
  }, []);

  const executeKeywordSearch = (keyword) => {
    const trimmed = String(keyword || '').trim();
    setQuickSearch(trimmed);
    setSearchFocused(false);
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);

    if (!trimmed) {
      navigate('/products');
      return;
    }
    const nextParams = new URLSearchParams();
    nextParams.set('search', trimmed);
    navigate(`/products?${nextParams.toString()}`);
  };

  const handleQuickSearchSubmit = (event) => {
    event.preventDefault();
    executeKeywordSearch(quickSearch);
  };

  const handleLogout = async () => {
    await logout();
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    toast.info('Hẹn gặp lại quý khách tại Lumière Beauté.');
    navigate('/');
  };

  const handleNewsletterSubmit = (event) => {
    event.preventDefault();
    const email = newsletterEmail.trim();
    if (!isValidEmail(email)) {
      toast.warning('Vui lòng nhập địa chỉ email hợp lệ để nhận ưu đãi thành viên.');
      return;
    }
    setNewsletterSubscribed(true);
    setNewsletterEmail('');
    toast.success('Chào mừng bạn gia nhập Lumière Beauty Club! Ưu đãi 10% đã được gửi qua email.', {
      title: 'Đăng ký bản tin thành công',
    });
  };

  const showPolicyInfo = (policyKey) => {
    const policy = POLICY_DETAILS[policyKey];
    if (policy) {
      setActivePolicy(policy);
    }
  };

  const activeCategoryId = location.pathname === '/products' ? searchParams.get('category_id') || '' : '';
  const activeBrandId = location.pathname === '/products' ? searchParams.get('brand_id') || '' : '';
  const activeBrand = useMemo(
    () => brands.find((b) => String(b.id) === String(activeBrandId)),
    [brands, activeBrandId]
  );
  const activeMaxPrice = location.pathname === '/products' ? searchParams.get('max_price') || '' : '';
  const activeSort = location.pathname === '/products' ? searchParams.get('sort') || '' : '';
  const isAllProductsActive =
    location.pathname === '/products' &&
    !activeCategoryId &&
    !activeBrandId &&
    activeMaxPrice !== '300000' &&
    activeSort !== 'newest';

  return (
    <div className="min-h-screen flex flex-col bg-[#FDFBF9] text-stone-800 selection:bg-lumiere-200 selection:text-lumiere-950">
      {/* 1. Top Promo Bar Thương Mại Thật */}
      <div className="bg-stone-950 text-stone-100 text-[11px] tracking-wide border-b border-stone-900 no-print">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 font-medium">
            <Sparkles className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
            <span className="truncate sm:whitespace-normal">
              MIỄN PHÍ VẬN CHUYỂN ĐƠN TỪ 499.000 ₫ • TẶNG SAMPLE CHÍNH HÃNG
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3.5 ml-auto text-stone-300">
            <a
              href="tel:19006886"
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
            >
              <Phone className="h-3 w-3 text-champagne-300" />
              <span>Hotline Bác sĩ Da liễu: 1900 6886</span>
            </a>
            <span className="text-stone-700">|</span>
            <Link
              to="/orders"
              className="inline-flex items-center gap-1.5 font-medium text-stone-200 hover:text-white transition-colors"
            >
              <Package className="h-3 w-3 text-champagne-300" />
              <span>Tra cứu đơn hàng</span>
            </Link>
          </div>
        </div>
      </div>

      {/* 2. Header 2 Tầng Chuẩn E-Commerce Cao Cấp (Sephora / Olive Young) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200/80 shadow-sm shadow-stone-950/[0.02] no-print">
        {/* Tầng 1: Main Header Bar */}
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex min-h-[4.5rem] py-3 items-center justify-between gap-3 lg:gap-8">
            {/* Logo Editorial Sang Trọng */}
            <Link
              to="/"
              aria-label="Lumière Beauté - Trang chủ"
              className="group flex flex-col items-start shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumiere-400 focus-visible:ring-offset-2"
            >
              <span className="font-serif text-2xl sm:text-[26px] font-bold tracking-[0.26em] text-stone-950 leading-none transition-colors group-hover:text-lumiere-800">
                LUMIÈRE
              </span>
              <span className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.34em] text-stone-500">
                BEAUTÉ
              </span>
            </Link>

            {/* Thanh Tìm Kiếm Trung Tâm + Dropdown Từ Khóa Xu Hướng */}
            <div ref={searchBoxRef} className="hidden sm:block flex-1 max-w-xl relative">
              <form onSubmit={handleQuickSearchSubmit} className="relative flex items-center">
                <Search className="pointer-events-none absolute left-4 h-4 w-4 text-stone-400" />
                <input
                  type="text"
                  value={quickSearch}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Tìm kiếm kem chống nắng, serum BHA, son 3CE, nước hoa..."
                  aria-label="Tìm kiếm mỹ phẩm chính hãng"
                  className="w-full rounded-full border border-stone-200/90 bg-[#FAF8F5] pl-11 pr-24 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-all focus:border-stone-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-stone-950/[0.04]"
                />
                {quickSearch && (
                  <button
                    type="button"
                    onClick={() => setQuickSearch('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-[4.5rem] p-1 text-stone-400 hover:text-stone-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  className="absolute right-1.5 rounded-full bg-stone-950 px-4 py-1.5 text-xs font-semibold tracking-wide text-white transition-colors hover:bg-lumiere-800"
                >
                  Tìm
                </button>
              </form>

              {/* Dropdown gợi ý từ khóa xu hướng */}
              {searchFocused && (
                <div className="absolute left-0 right-0 top-full mt-2 overflow-hidden rounded-2xl border border-stone-200/90 bg-white p-4 shadow-2xl shadow-stone-950/12 animate-fade-in z-50">
                  <div className="flex items-center justify-between pb-2.5 border-b border-stone-100">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-900">
                      <TrendingUp className="h-3.5 w-3.5 text-lumiere-700" />
                      <span>Từ khóa xu hướng</span>
                    </span>
                    <span className="text-[11px] text-stone-400">Gợi ý tìm kiếm nhanh</span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {TRENDING_KEYWORDS.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => executeKeywordSearch(kw)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-stone-200/90 bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-stone-700 transition-all hover:border-stone-900 hover:bg-stone-950 hover:text-white"
                      >
                        <Flame className="h-3 w-3 text-lumiere-600 shrink-0" />
                        <span>{kw}</span>
                      </button>
                    ))}
                  </div>

                  <div className="mt-3.5 pt-3 border-t border-stone-100 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-stone-400">Theo làn da:</span>
                    {QUICK_SKIN_CONCERNS.map((skin) => (
                      <Link
                        key={skin}
                        to={`/products?skin_type=${encodeURIComponent(skin)}`}
                        onClick={() => setSearchFocused(false)}
                        className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:bg-lumiere-50 hover:text-lumiere-800"
                      >
                        {skin}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Khu vực phải: Tìm kiếm nhanh mobile + Tài khoản + Giỏ hàng + Mobile Menu */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Nút mở tìm kiếm trực tiếp trên Mobile (< sm) */}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setMobileSearchOpen((prev) => !prev);
                }}
                aria-label={mobileSearchOpen ? 'Đóng thanh tìm kiếm' : 'Tìm kiếm nhanh'}
                aria-expanded={mobileSearchOpen}
                className={`inline-flex sm:hidden items-center justify-center rounded-full border p-2 transition-all ${
                  mobileSearchOpen
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-200/90 bg-[#FAF8F5] text-stone-800 hover:border-stone-400 hover:bg-white'
                }`}
              >
                {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </button>

              {/* Tài khoản thành viên */}
              {isAuthenticated && user ? (
                <div className="relative hidden sm:block" ref={userMenuRef}>
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((prev) => !prev)}
                    className="inline-flex items-center gap-2 rounded-full border border-stone-200/90 bg-white pl-1.5 pr-3 py-1.5 text-sm font-medium text-stone-800 transition-all hover:border-stone-400"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-950 text-[11px] font-bold tracking-wider text-white">
                      {getInitials(user.full_name)}
                    </span>
                    <span className="max-w-[120px] truncate text-xs font-semibold text-stone-900">
                      {user.full_name}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-stone-400 transition-transform ${
                        userMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {userMenuOpen && (
                    <div className="absolute right-0 mt-2 w-64 origin-top-right overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-2xl shadow-stone-950/12 animate-fade-in z-50">
                      <div className="bg-[#FAF8F5] px-4 py-3.5 border-b border-stone-200/80">
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-lumiere-700">
                          Lumière Beauty Club
                        </p>
                        <p className="mt-0.5 text-sm font-bold text-stone-950 truncate">
                          {user.full_name}
                        </p>
                        <p className="text-xs text-stone-500 truncate">
                          {user.email || `@${user.username}`}
                        </p>
                      </div>

                      <div className="p-1.5">
                        <Link
                          to="/profile"
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950"
                        >
                          <User className="h-4 w-4 text-stone-500" />
                          <span>Hồ sơ của tôi</span>
                        </Link>
                        <Link
                          to="/orders"
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950"
                        >
                          <Package className="h-4 w-4 text-stone-500" />
                          <span>Đơn mua của tôi</span>
                        </Link>
                        <Link
                          to="/wishlist"
                          className="flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950"
                        >
                          <span className="flex items-center gap-2.5">
                            <Heart className="h-4 w-4 text-rose-500" />
                            <span>Sản phẩm yêu thích</span>
                          </span>
                          {wishlistCount > 0 && (
                            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              {wishlistCount}
                            </span>
                          )}
                        </Link>
                      </div>

                      <div className="border-t border-stone-100 p-1.5">
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>Đăng xuất</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="hidden sm:flex items-center gap-1.5">
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-950"
                  >
                    <User className="h-4 w-4 text-stone-500" />
                    <span>Đăng nhập</span>
                  </Link>
                  <Link
                    to="/register"
                    className="rounded-full border border-stone-950 bg-stone-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-lumiere-800 hover:bg-lumiere-800"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}

              {/* Nút Yêu thích (Wishlist) */}
              <Link
                to="/wishlist"
                aria-label={`Danh sách yêu thích (${wishlistCount} sản phẩm)`}
                title={`Danh sách yêu thích (${wishlistCount})`}
                className="group relative inline-flex items-center justify-center rounded-full border border-stone-200/90 bg-[#FAF8F5] p-2 text-stone-800 transition-all hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
              >
                <Heart
                  className={`h-4 w-4 sm:h-[18px] sm:w-[18px] transition-transform group-hover:scale-105 ${
                    wishlistCount > 0 ? 'fill-rose-500 text-rose-500' : ''
                  }`}
                />
                {wishlistCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {wishlistCount > 99 ? '99+' : wishlistCount}
                  </span>
                )}
              </Link>

              {/* Nút Giỏ hàng mở Mini-Cart trượt bên phải */}
              <button
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                aria-label={`Mở giỏ hàng (${totalItems} sản phẩm)`}
                title={`Giỏ hàng: ${totalItems} sản phẩm (${formatCurrency(totalAmount)})`}
                className="group relative inline-flex items-center gap-2.5 rounded-full border border-stone-200/90 bg-[#FAF8F5] px-3.5 py-2 text-xs font-semibold text-stone-900 transition-all hover:border-stone-900 hover:bg-white"
              >
                <div className="relative">
                  <ShoppingBag className="h-4 w-4 sm:h-[18px] sm:w-[18px] text-stone-900 transition-transform group-hover:scale-105" />
                  <span
                    className={`absolute -top-2 -right-2.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold transition-colors ${
                      totalItems > 0
                        ? 'bg-lumiere-700 text-white'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {totalItems > 99 ? '99+' : totalItems}
                  </span>
                </div>
                <span className="hidden xl:inline pl-1 font-bold text-stone-900">
                  {totalItems > 0 ? formatCurrency(totalAmount) : 'Giỏ hàng'}
                </span>
              </button>

              {/* Nút Menu trên Mobile */}
              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  setMobileMenuOpen((prev) => !prev);
                }}
                aria-label="Mở menu điều hướng"
                className="inline-flex lg:hidden items-center justify-center rounded-full border border-stone-200 bg-white p-2 text-stone-800 hover:bg-stone-100"
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Thanh tìm kiếm nhanh trên Mobile (< sm) */}
        {mobileSearchOpen && (
          <div className="sm:hidden border-t border-stone-200/80 bg-white px-4 py-3 animate-fade-in">
            <form onSubmit={handleQuickSearchSubmit} className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-stone-400" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Tìm kem chống nắng, serum, son 3CE..."
                aria-label="Tìm kiếm mỹ phẩm nhanh"
                className="w-full rounded-full border border-stone-200/90 bg-[#FAF8F5] pl-10 pr-24 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
              />
              {quickSearch && (
                <button
                  type="button"
                  onClick={() => setQuickSearch('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-[4.25rem] p-1 text-stone-400 hover:text-stone-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-1.5 rounded-full bg-stone-950 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-lumiere-800"
              >
                Tìm
              </button>
            </form>
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {TRENDING_KEYWORDS.slice(0, 4).map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => executeKeywordSearch(kw)}
                  className="shrink-0 rounded-full border border-stone-200/80 bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:border-stone-900 hover:bg-stone-950 hover:text-white"
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Tầng 2: Category Navigation Bar trên Desktop (Không để overflow-x-auto để tránh lỗi cắt xén dropdown) */}
        <div className="hidden lg:block border-t border-stone-100 bg-white/95 relative z-30">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <nav
              aria-label="Danh mục mỹ phẩm chính"
              className="relative flex items-center justify-between gap-4 py-2.5 text-[13px]"
            >
              <div className="flex items-center gap-5 xl:gap-7">
                <Link
                  to="/products"
                  className={`whitespace-nowrap font-semibold transition-colors ${
                    isAllProductsActive
                      ? 'text-lumiere-700'
                      : 'text-stone-800 hover:text-lumiere-700'
                  }`}
                >
                  Tất cả sản phẩm
                </Link>

                {/* Dropdown Duyệt Thương Hiệu Chính Hãng */}
                {brands.length > 0 && (
                  <div className="relative" ref={brandDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setBrandDropdownOpen((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap font-semibold transition-colors py-1 ${
                        activeBrandId || brandDropdownOpen
                          ? 'text-lumiere-700 font-bold'
                          : 'text-stone-800 hover:text-lumiere-700'
                      }`}
                    >
                      {activeBrand ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-lumiere-50 px-2.5 py-0.5 text-xs text-lumiere-800 font-bold border border-lumiere-200">
                          <span>Hãng: {activeBrand.name}</span>
                        </span>
                      ) : (
                        <span>Thương hiệu</span>
                      )}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${
                          brandDropdownOpen ? 'rotate-180 text-lumiere-700' : 'text-stone-400'
                        }`}
                      />
                    </button>

                    {brandDropdownOpen && (
                      <div className="absolute left-0 top-full mt-2 w-[480px] sm:w-[520px] rounded-2xl border border-stone-200/90 bg-white p-4 shadow-2xl shadow-stone-950/15 animate-fade-in z-50">
                        <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                          <div className="flex items-center gap-2">
                            <Sparkles className="h-4 w-4 text-lumiere-600" />
                            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-stone-900">
                              Thương hiệu chính hãng ({brands.length})
                            </span>
                          </div>
                          <Link
                            to="/products"
                            onClick={() => setBrandDropdownOpen(false)}
                            className="text-[11px] font-semibold text-lumiere-700 hover:text-lumiere-900 hover:underline inline-flex items-center gap-1"
                          >
                            <span>Xem tất cả SP</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 max-h-[360px] overflow-y-auto pr-1">
                          {brands.map((b) => {
                            const isSelected = String(activeBrandId) === String(b.id);
                            return (
                              <Link
                                key={b.id}
                                to={`/products?brand_id=${b.id}`}
                                onClick={() => setBrandDropdownOpen(false)}
                                className={`group flex items-center justify-between rounded-xl px-3 py-2.5 border transition-all ${
                                  isSelected
                                    ? 'border-lumiere-600 bg-lumiere-50/90 text-lumiere-900 font-bold shadow-xs'
                                    : 'border-stone-100 bg-[#FAF8F5]/70 hover:border-stone-300 hover:bg-white text-stone-800'
                                }`}
                              >
                                <div className="flex flex-col min-w-0 pr-2">
                                  <span
                                    className={`text-xs truncate transition-colors ${
                                      isSelected
                                        ? 'font-bold text-lumiere-900'
                                        : 'font-semibold text-stone-900 group-hover:text-lumiere-800'
                                    }`}
                                  >
                                    {b.name}
                                  </span>
                                  {b.origin && (
                                    <span className="text-[10px] text-stone-500 font-medium">
                                      {b.origin}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    isSelected
                                      ? 'bg-lumiere-700 text-white'
                                      : 'bg-stone-200/80 text-stone-600 group-hover:bg-stone-200'
                                  }`}
                                >
                                  {b.product_count ?? 0} sp
                                </span>
                              </Link>
                            );
                          })}
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-500">
                          <span className="flex items-center gap-1.5 font-medium text-stone-600">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            <span>100% Chính hãng • Đầy đủ hoá đơn VAT</span>
                          </span>
                          <Link
                            to="/products"
                            onClick={() => setBrandDropdownOpen(false)}
                            className="font-semibold text-stone-800 hover:text-lumiere-700"
                          >
                            Lọc nâng cao →
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {categories.map((cat) => {
                  const isCatActive = String(activeCategoryId) === String(cat.id);
                  // Nếu khách đang chọn xem thương hiệu X, kiểm tra xem X có sản phẩm thuộc danh mục này không
                  const brandSupportsCategory =
                    activeBrandId &&
                    Array.isArray(cat.brand_ids) &&
                    cat.brand_ids.includes(Number(activeBrandId));

                  // Giữ nguyên brand_id để không bị reset khi chuyển danh mục
                  const categoryUrl = brandSupportsCategory
                    ? `/products?category_id=${cat.id}&brand_id=${activeBrandId}`
                    : `/products?category_id=${cat.id}`;

                  return (
                    <Link
                      key={cat.id}
                      to={categoryUrl}
                      className={`whitespace-nowrap transition-colors ${
                        isCatActive
                          ? 'font-bold text-lumiere-700'
                          : 'font-medium text-stone-600 hover:text-stone-950'
                      }`}
                    >
                      {cat.name}
                    </Link>
                  );
                })}
              </div>

              <div className="flex items-center gap-5 shrink-0 pl-4 border-l border-stone-200/80">
                <Link
                  to={
                    activeBrandId
                      ? `/products?brand_id=${activeBrandId}&sort=newest`
                      : '/products?sort=newest'
                  }
                  className={`whitespace-nowrap font-semibold transition-colors ${
                    activeSort === 'newest'
                      ? 'text-lumiere-700'
                      : 'text-stone-700 hover:text-stone-950'
                  }`}
                >
                  Hàng mới về
                </Link>
                <Link
                  to={
                    activeBrandId
                      ? `/products?brand_id=${activeBrandId}&max_price=300000`
                      : '/products?max_price=300000'
                  }
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                    activeMaxPrice === '300000'
                      ? 'bg-lumiere-700 text-white'
                      : 'bg-lumiere-50 text-lumiere-800 hover:bg-lumiere-100'
                  }`}
                >
                  <Gift className="h-3 w-3" />
                  <span>Ưu đãi dưới 300K</span>
                </Link>
              </div>
            </nav>
          </div>
        </div>

        {/* Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-stone-200/80 bg-white px-4 py-4 space-y-4 animate-fade-in max-h-[82vh] overflow-y-auto">
            {/* Tìm kiếm trên Mobile */}
            <form onSubmit={handleQuickSearchSubmit} className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-stone-400" />
              <input
                type="text"
                aria-label="Tìm kiếm mỹ phẩm trên thiết bị di động"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Tìm kem chống nắng, son 3CE, serum..."
                className="w-full rounded-full border border-stone-200 bg-[#FAF8F5] pl-10 pr-20 py-2.5 text-sm text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="absolute right-1.5 rounded-full bg-stone-950 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Tìm
              </button>
            </form>

            {/* Từ khóa xu hướng trên Mobile */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                Xu hướng tìm kiếm
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TRENDING_KEYWORDS.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => executeKeywordSearch(kw)}
                    className="rounded-full border border-stone-200 bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-medium text-stone-700"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            </div>

            {/* Danh mục sản phẩm trên Mobile */}
            <div className="border-t border-stone-100 pt-3 space-y-1">
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                Danh mục mua sắm
              </p>
              <Link
                to="/products"
                className="block rounded-xl px-3 py-2 text-sm font-semibold text-stone-900 hover:bg-stone-50"
              >
                Tất cả sản phẩm
              </Link>
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/products?category_id=${cat.id}`}
                  className="block rounded-xl px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 hover:text-stone-950"
                >
                  {cat.name}
                </Link>
              ))}
              <Link
                to="/products?sort=newest"
                className="block rounded-xl px-3 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
              >
                Hàng mới về
              </Link>
              <Link
                to="/products?max_price=300000"
                className="flex items-center justify-between rounded-xl bg-lumiere-50/80 px-3 py-2 text-sm font-semibold text-lumiere-800"
              >
                <span>Ưu đãi dưới 300K</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Duyệt theo Thương hiệu chính hãng trên Mobile */}
            {brands.length > 0 && (
              <div className="border-t border-stone-100 pt-3 space-y-2">
                <div className="flex items-center justify-between px-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                    Thương hiệu chính hãng ({brands.length})
                  </p>
                  <Link
                    to="/products"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[11px] font-semibold text-lumiere-700 hover:underline"
                  >
                    Xem tất cả
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {brands.map((b) => {
                    const isSelected = String(activeBrandId) === String(b.id);
                    return (
                      <Link
                        key={b.id}
                        to={`/products?brand_id=${b.id}`}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                          isSelected
                            ? 'border-lumiere-700 bg-lumiere-700 text-white'
                            : 'border-stone-200 bg-[#FAF8F5] text-stone-800 hover:border-stone-400'
                        }`}
                      >
                        {b.name}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tiện ích đơn hàng & Tài khoản trên Mobile */}
            <div className="border-t border-stone-100 pt-3 space-y-2.5">
              <div className="flex items-center justify-between px-2 text-xs text-stone-600">
                <a href="tel:19006886" className="inline-flex items-center gap-1.5 font-medium">
                  <Phone className="h-3.5 w-3.5 text-lumiere-700" />
                  <span>Hotline: 1900 6886</span>
                </a>
                <Link to="/orders" className="font-semibold text-stone-900">
                  Tra cứu đơn hàng →
                </Link>
              </div>

              {isAuthenticated && user ? (
                <div className="rounded-2xl border border-stone-200/80 bg-[#FAF8F5] p-3 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-950 text-xs font-bold text-white">
                      {getInitials(user.full_name)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-stone-950 truncate">{user.full_name}</p>
                      <p className="text-xs text-stone-500 truncate">
                        {user.email || `@${user.username}`}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to="/profile"
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-800"
                    >
                      <User className="h-3.5 w-3.5" />
                      <span>Hồ sơ của tôi</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/login"
                    className="rounded-xl border border-stone-300 bg-white py-2.5 text-center text-xs font-semibold text-stone-900"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    to="/register"
                    className="rounded-xl bg-stone-950 py-2.5 text-center text-xs font-semibold text-white"
                  >
                    Đăng ký thành viên
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* 3. Nội dung chính của trang */}
      <main className="flex-1">{children || <Outlet />}</main>

      {/* 4. Footer 4 Cột Chuẩn Thương Hiệu Mỹ Phẩm Lớn */}
      <footer className="bg-stone-950 text-stone-300 border-t border-stone-900 no-print">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
            {/* Cột 1: Về Lumière Beauté */}
            <div className="lg:col-span-3 space-y-4">
              <Link
                to="/"
                aria-label="Lumière Beauté - Trang chủ"
                className="inline-block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-champagne-400 focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950"
              >
                <span className="block font-serif text-2xl font-bold tracking-[0.26em] text-white">
                  LUMIÈRE
                </span>
                <span className="mt-1 block text-[9.5px] font-medium uppercase tracking-[0.34em] text-champagne-300">
                  BEAUTÉ
                </span>
              </Link>

              <p className="text-xs leading-relaxed text-stone-400">
                Điểm đến mua sắm dược mỹ phẩm khoa học, trang điểm cao cấp và nước hoa chính ngạch từ
                Pháp, Hàn Quốc, Nhật Bản & Bắc Mỹ. Bảo quản kho lạnh tiêu chuẩn 20–24°C suốt 24/7.
              </p>

              <div className="space-y-2 pt-1 text-xs text-stone-300">
                <a
                  href="tel:19006886"
                  className="flex items-center gap-2.5 hover:text-white transition-colors"
                >
                  <Phone className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
                  <span>Hotline Bác sĩ Da liễu: 1900 6886</span>
                </a>
                <a
                  href="mailto:concierge@lumierebeaute.vn"
                  className="flex items-center gap-2.5 hover:text-white transition-colors"
                >
                  <Mail className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
                  <span>concierge@lumierebeaute.vn</span>
                </a>
              </div>
            </div>

            {/* Cột 2: Dịch vụ Khách hàng */}
            <div className="lg:col-span-3 space-y-3.5">
              <h3 className="text-xs font-bold uppercase tracking-[0.18em] text-white">
                Dịch Vụ Khách Hàng
              </h3>
              <ul className="space-y-2.5 text-xs text-stone-400">
                <li>
                  <button
                    type="button"
                    onClick={() => showPolicyInfo('return14', 'Chính sách Đổi trả 14 ngày')}
                    className="text-left hover:text-white transition-colors"
                  >
                    Chính sách đổi trả miễn phí 14 ngày
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => showPolicyInfo('authentic', 'Kiểm định Chính ngạch 100%')}
                    className="text-left hover:text-white transition-colors"
                  >
                    Cam kết kiểm định chính ngạch & Tem phụ
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => showPolicyInfo('shipping2h', 'Vận chuyển & Giao nhanh 2H')}
                    className="text-left hover:text-white transition-colors"
                  >
                    Chính sách Freeship & Giao hỏa tốc 2H
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => showPolicyInfo('privacy', 'Chính sách Bảo mật Thông tin')}
                    className="text-left hover:text-white transition-colors"
                  >
                    Bảo mật thông tin & Quyền riêng tư
                  </button>
                </li>
                <li>
                  <Link to="/orders" className="hover:text-white transition-colors">
                    Tra cứu hành trình đơn hàng
                  </Link>
                </li>
                <li>
                  <Link to="/products" className="hover:text-white transition-colors">
                    Danh mục thương hiệu phân phối
                  </Link>
                </li>
              </ul>
            </div>

            {/* Cột 3: Hệ thống Flagship Showroom */}
            <div className="lg:col-span-3 space-y-3.5">
              <h3 className="text-xs font-bold uppercase tracking-[0.18em] text-white">
                Flagship Showroom
              </h3>
              <ul className="space-y-3.5 text-xs text-stone-400">
                <li className="space-y-1">
                  <p className="font-semibold text-stone-200 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
                    <span>Boutique An Dương Vương</span>
                  </p>
                  <p className="pl-5 leading-relaxed">
                    273 An Dương Vương, Phường 3, Quận 5, TP. Hồ Chí Minh
                  </p>
                </li>
                <li className="space-y-1">
                  <p className="font-semibold text-stone-200 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
                    <span>Maison Lumière Đồng Khởi</span>
                  </p>
                  <p className="pl-5 leading-relaxed">
                    88 Đồng Khởi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh
                  </p>
                </li>
                <li className="flex items-center gap-2 pt-0.5 text-stone-400">
                  <Clock className="h-3.5 w-3.5 text-champagne-300 shrink-0" />
                  <span>Mở cửa: 08:30 – 22:00 (Thứ 2 – Chủ Nhật)</span>
                </li>
              </ul>
            </div>

            {/* Cột 4: Bản tin Beauty Club nhận ưu đãi 10% */}
            <div className="lg:col-span-3 space-y-3.5">
              <h3 className="text-xs font-bold uppercase tracking-[0.18em] text-white">
                Lumière Beauty Club
              </h3>
              <p className="text-xs leading-relaxed text-stone-400">
                Đăng ký nhận ưu đãi <strong className="text-champagne-200 font-semibold">10%</strong>{' '}
                cho đơn hàng đầu tiên, lịch ra mắt bộ sưu tập giới hạn và cẩm nang da liễu chuyên sâu.
              </p>

              {newsletterSubscribed ? (
                <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-3.5 py-3 text-xs text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Cảm ơn bạn đã tham gia Lumière Beauty Club. Mã ưu đãi thành viên mới đã được kích hoạt!
                  </span>
                </div>
              ) : (
                <form onSubmit={handleNewsletterSubmit} className="space-y-2">
                  <div className="relative flex items-center">
                    <input
                      type="email"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      placeholder="Nhập địa chỉ email của bạn..."
                      aria-label="Email đăng ký bản tin Beauty Club"
                      className="w-full rounded-xl border border-stone-800 bg-stone-900/90 pl-3.5 pr-11 py-2.5 text-xs text-white placeholder:text-stone-500 focus:border-champagne-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Đăng ký nhận ưu đãi 10%"
                      className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-champagne-500 text-stone-950 transition-colors hover:bg-champagne-400"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-stone-500">
                    Bằng việc đăng ký, bạn đồng ý nhận thông tin ưu đãi từ Lumière Beauté.
                  </p>
                </form>
              )}
            </div>
          </div>

          {/* Dải Phương thức thanh toán & Bản quyền cuối trang */}
          <div className="mt-12 border-t border-stone-800/90 pt-6 flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-xs text-stone-500 text-center md:text-left">
              © 2026 Lumière Beauté Vietnam. All rights reserved. Hệ thống phân phối mỹ phẩm chính ngạch.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="mr-1 text-[11px] text-stone-500">Thanh toán an toàn:</span>
              <span className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-stone-200">
                COD
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-sky-300">
                VietQR
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-pink-300">
                MoMo
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-champagne-200">
                <CreditCard className="h-3 w-3" />
                <span>Visa / Mastercard</span>
              </span>
            </div>
          </div>
        </div>
      </footer>

      {/* Mini-Cart trượt bên phải (duy nhất 1 instance toàn trang) */}
      <CartDrawer isOpen={cartDrawerOpen} onClose={closeCartDrawer} />

      {/* Xem nhanh sản phẩm Quick-View Modal (duy nhất 1 instance toàn trang) */}
      <ProductQuickViewModal
        product={quickViewProduct}
        onClose={closeQuickView}
        onAddedToCart={handleQuickViewAdded}
      />

      {/* Hộp thoại Chi tiết Chính sách Dịch vụ */}
      {activePolicy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-4 backdrop-blur-xs animate-fade-in no-print"
          onClick={closePolicyModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="policy-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-stone-200/80 bg-[#FAF8F5] px-6 py-5">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-stone-200/80 bg-white text-lumiere-700">
                  {activePolicy.icon ? <activePolicy.icon className="h-5 w-5" /> : null}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-lumiere-700">
                    {activePolicy.badge}
                  </p>
                  <h2
                    id="policy-modal-title"
                    className="mt-0.5 font-serif text-xl font-bold text-stone-950 leading-snug"
                  >
                    {activePolicy.title}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={closePolicyModal}
                aria-label="Đóng hộp thoại chính sách"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200/80 bg-white text-stone-500 transition-colors hover:border-stone-400 hover:text-stone-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4">
              <p className="text-sm leading-relaxed text-stone-700">{activePolicy.summary}</p>
              <ul className="space-y-2.5">
                {activePolicy.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-xs sm:text-sm text-stone-600">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-lumiere-700" />
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
              <div className="rounded-2xl border border-stone-200/80 bg-[#FAF8F5] px-4 py-3 text-xs text-stone-600 flex flex-wrap items-center justify-between gap-2">
                <span>Cần hỗ trợ trực tiếp từ Lumière Beauté?</span>
                <a
                  href="tel:19006886"
                  className="font-semibold text-lumiere-700 hover:text-lumiere-900 hover:underline"
                >
                  Hotline 1900 6886
                </a>
              </div>
            </div>

            <div className="flex justify-end border-t border-stone-200/80 bg-white px-6 py-4">
              <button
                type="button"
                onClick={closePolicyModal}
                className="rounded-full bg-stone-950 px-6 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-lumiere-800"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default StorefrontLayout;
