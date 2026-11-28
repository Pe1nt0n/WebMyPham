import { AlertTriangle, X } from 'lucide-react';

/**
 * Biểu ngữ cảnh báo các thay đổi khi đồng bộ giỏ hàng theo kho & giá bán thực tế.
 * Dùng chung cho CartPage và CheckoutPage.
 * @param {{ notices?: string[], onDismiss?: () => void, className?: string }} props
 */
export function CartSyncNoticeBanner({ notices = [], onDismiss, className = '' }) {
  if (!Array.isArray(notices) || notices.length === 0) return null;

  return (
    <div
      role="alert"
      className={`flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs sm:text-sm text-amber-950 shadow-sm ${className}`.trim()}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-amber-900">
            Giỏ hàng vừa được cập nhật theo số lượng khả dụng và giá niêm yết mới nhất:
          </p>
          <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
            {notices.map((notice, idx) => (
              <li key={idx}>{notice}</li>
            ))}
          </ul>
        </div>
      </div>
      {typeof onDismiss === 'function' && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Đóng thông báo"
          className="rounded-lg p-1 text-amber-700 hover:bg-amber-100 transition-colors shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export default CartSyncNoticeBanner;
