import { lazy, Suspense, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { CartProvider } from './contexts/CartContext';
import { PortalAuthProvider } from './contexts/PortalAuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { WishlistProvider } from './contexts/WishlistContext';
import * as CustomerRoutesModule from './pages/customer/CustomerRoutes';

// Tương thích cả export default lẫn named export; code-split Staff & Admin portals
const CustomerRoutes = CustomerRoutesModule.default || CustomerRoutesModule.CustomerRoutes;
const StaffRoutes = lazy(() =>
  import('./pages/staff/StaffRoutes').then((m) => ({
    default: m.default || m.StaffRoutes,
  }))
);
const AdminRoutes = lazy(() =>
  import('./pages/admin/AdminRoutes').then((m) => ({
    default: m.default || m.AdminRoutes,
  }))
);

function PortalLoadingFallback() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#FDFBF9] text-stone-600">
      <Loader2 className="h-8 w-8 animate-spin text-lumiere-700" />
      <p className="text-sm font-medium">Đang tải không gian làm việc...</p>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);

  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <PortalAuthProvider>
        <WishlistProvider>
          <CartProvider>
            <BrowserRouter>
              <ScrollToTop />
              <ErrorBoundary>
                <Suspense fallback={<PortalLoadingFallback />}>
                  <Routes>
                    <Route path="/admin/*" element={<AdminRoutes />} />
                    <Route path="/staff/*" element={<StaffRoutes />} />
                    <Route path="/*" element={<CustomerRoutes />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </BrowserRouter>
          </CartProvider>
        </WishlistProvider>
      </PortalAuthProvider>
    </ToastProvider>
  );
}
