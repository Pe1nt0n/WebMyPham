import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';

const STEPS = [
  { step: 1, label: 'Giỏ hàng', shortLabel: 'Giỏ hàng', to: '/cart' },
  { step: 2, label: 'Thông tin giao nhận', shortLabel: 'Giao nhận', to: '/checkout' },
  { step: 3, label: 'Hoàn tất đặt hàng', shortLabel: 'Hoàn tất', to: null },
];

/**
 * Thanh tiến trình 3 bước đặt hàng dùng chung cho CartPage và CheckoutPage.
 * @param {{ currentStep?: 1 | 2 | 3 }} props
 */
export function CheckoutStepsBar({ currentStep = 1 }) {
  return (
    <ol
      aria-label="Tiến trình đặt hàng"
      className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm"
    >
      {STEPS.map((item, idx) => {
        const isDone = item.step < currentStep;
        const isActive = item.step === currentStep;
        const connectorClass =
          item.step < currentStep
            ? 'bg-stone-900'
            : item.step === currentStep
              ? 'bg-stone-300'
              : 'bg-stone-200';

        const content = (
          <>
            {isDone ? (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
                <Check className="h-3.5 w-3.5" />
              </span>
            ) : isActive ? (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-950 text-xs font-bold text-white shadow-sm">
                {item.step}
              </span>
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-stone-300 bg-white text-xs font-bold text-stone-400">
                {item.step}
              </span>
            )}
            {item.label === item.shortLabel ? (
              <span>{item.label}</span>
            ) : (
              <>
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.shortLabel}</span>
              </>
            )}
          </>
        );

        return (
          <li
            key={item.step}
            aria-current={isActive ? 'step' : undefined}
            className="flex items-center gap-2 sm:gap-3"
          >
            {isDone && item.to ? (
              <Link
                to={item.to}
                className="flex items-center gap-2 font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
              >
                {content}
              </Link>
            ) : (
              <span
                className={`flex items-center gap-2 ${
                  isDone
                    ? 'font-semibold text-emerald-700'
                    : isActive
                      ? 'font-bold text-stone-950'
                      : 'font-medium text-stone-400'
                }`}
              >
                {content}
              </span>
            )}
            {idx < STEPS.length - 1 && (
              <span aria-hidden="true" className={`h-px w-5 sm:w-8 ${connectorClass}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export default CheckoutStepsBar;
