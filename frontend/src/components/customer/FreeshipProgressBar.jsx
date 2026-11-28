import { CheckCircle2, Truck } from 'lucide-react';
import {
  formatCurrency,
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
} from '../../utils/format';

/**
 * Thanh tiến trình miễn phí vận chuyển dùng chung cho CartDrawer, CartPage và CheckoutPage.
 * @param {{ subtotal?: number, variant?: 'cart' | 'drawer' | 'checkout', className?: string }} props
 */
export function FreeshipProgressBar({ subtotal = 0, variant = 'cart', className = '' }) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const remaining = Math.max(0, FREE_SHIPPING_THRESHOLD - safeSubtotal);
  const progressPercent =
    safeSubtotal <= 0
      ? 0
      : Math.min(100, Math.round((safeSubtotal / FREE_SHIPPING_THRESHOLD) * 100));
  const unlocked = safeSubtotal >= FREE_SHIPPING_THRESHOLD;

  if (variant === 'drawer') {
    return (
      <div className={`border-b border-stone-200/70 bg-[#FAF8F5] px-5 py-3.5 ${className}`.trim()}>
        {unlocked ? (
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              <strong className="font-semibold">Đơn hàng đã đạt miễn phí vận chuyển!</strong>
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-stone-700">
            <Truck className="h-4 w-4 shrink-0 text-lumiere-700" />
            <span>
              Mua thêm{' '}
              <strong className="font-bold text-lumiere-700">{formatCurrency(remaining)}</strong>{' '}
              để được{' '}
              <strong className="font-semibold text-stone-900">
                miễn phí vận chuyển {formatCurrency(STANDARD_SHIPPING_FEE)}
              </strong>
            </span>
          </div>
        )}

        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200/90">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              unlocked
                ? 'bg-emerald-600'
                : 'bg-gradient-to-r from-stone-900 via-lumiere-700 to-champagne-600'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    );
  }

  if (variant === 'checkout') {
    return (
      <div
        className={`rounded-2xl border border-stone-200/80 bg-[#FAF8F5] px-3.5 py-3 space-y-2 ${className}`.trim()}
      >
        <div className="flex items-center gap-2 text-xs">
          <Truck className="h-4 w-4 text-lumiere-700 shrink-0" />
          {unlocked ? (
            <span className="font-semibold text-emerald-700">
              Đơn hàng đã đạt miễn phí vận chuyển!
            </span>
          ) : (
            <span className="text-stone-700">
              Mua thêm <strong className="text-lumiere-700">{formatCurrency(remaining)}</strong> để
              được miễn phí vận chuyển {formatCurrency(STANDARD_SHIPPING_FEE)}
            </span>
          )}
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200/80">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              unlocked ? 'bg-emerald-600' : 'bg-lumiere-700'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border border-champagne-200 bg-gradient-to-r from-champagne-50/90 via-white to-lumiere-50/60 p-4 sm:px-5 space-y-2.5 ${className}`.trim()}
    >
      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-stone-800">
          <Truck className="h-4 w-4 text-lumiere-700 shrink-0" />
          {unlocked ? (
            <span className="text-emerald-800">
              <strong>Đơn hàng đã đạt miễn phí vận chuyển!</strong> (Tiết kiệm{' '}
              {formatCurrency(STANDARD_SHIPPING_FEE)})
            </span>
          ) : (
            <span>
              Mua thêm <strong className="text-lumiere-700">{formatCurrency(remaining)}</strong> để
              được <strong>miễn phí vận chuyển {formatCurrency(STANDARD_SHIPPING_FEE)}</strong>
            </span>
          )}
        </span>
        <span className="text-xs font-bold text-lumiere-800 shrink-0">{progressPercent}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-champagne-200/60">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            unlocked
              ? 'bg-emerald-600'
              : 'bg-gradient-to-r from-lumiere-600 to-champagne-600'
          }`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}

export default FreeshipProgressBar;
