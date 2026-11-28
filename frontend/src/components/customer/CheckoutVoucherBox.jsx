import { AlertCircle, Tag, Ticket, X } from 'lucide-react';
import { formatCurrency } from '../../utils/format';

/**
 * Khối nhập và chọn nhanh mã giảm giá (Voucher) trong trang Thanh toán.
 */
export function CheckoutVoucherBox({
  publicVouchers = [],
  voucherInput = '',
  onVoucherInputChange,
  appliedVoucher = null,
  discountAmount = 0,
  validatingVoucher = false,
  voucherError = '',
  onApplyVoucher,
  onRemoveVoucher,
}) {
  return (
    <div className="rounded-2xl border border-stone-200/80 bg-white p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-700">
          <Ticket className="h-3.5 w-3.5 text-lumiere-700" />
          <span>Mã giảm giá</span>
        </span>
        {appliedVoucher && (
          <button
            type="button"
            onClick={onRemoveVoucher}
            className="text-[11px] font-semibold text-rose-600 hover:underline"
          >
            Gỡ mã
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={voucherInput}
          onChange={(e) => onVoucherInputChange?.(e.target.value.toUpperCase())}
          placeholder="Nhập mã (VD: LUMIERE10)"
          aria-label="Nhập mã giảm giá"
          className="flex-1 min-w-0 rounded-xl border border-stone-200 bg-stone-50/60 px-3 py-2 text-xs font-mono font-bold uppercase text-stone-900 placeholder:font-sans placeholder:font-normal placeholder:normal-case focus:border-stone-900 focus:bg-white focus:outline-none"
        />
        <button
          type="button"
          disabled={validatingVoucher || !voucherInput.trim()}
          onClick={() => onApplyVoucher?.(voucherInput)}
          className="rounded-xl bg-stone-950 px-4 py-2 text-xs font-bold text-white hover:bg-lumiere-800 disabled:opacity-50 transition-colors shrink-0"
        >
          {validatingVoucher ? 'Đang kiểm tra...' : 'Áp dụng'}
        </button>
      </div>

      {voucherError && (
        <p className="text-[11px] font-medium text-rose-600 flex items-center gap-1">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{voucherError}</span>
        </p>
      )}

      {appliedVoucher && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
          <div className="flex items-center gap-1.5 min-w-0">
            <Tag className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            <span className="font-mono font-bold">{appliedVoucher.code}</span>
            <span className="truncate text-emerald-700">
              (-{formatCurrency(discountAmount)})
            </span>
          </div>
          <button
            type="button"
            onClick={onRemoveVoucher}
            aria-label="Gỡ mã giảm giá"
            className="rounded-md p-0.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {publicVouchers.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-medium text-stone-500">
            Mã ưu đãi có sẵn (bấm để áp dụng nhanh):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {publicVouchers.map((v) => {
              const isApplied = appliedVoucher?.code === v.code;
              const labelDiscount =
                v.discount_type === 'PERCENT'
                  ? `Giảm ${Number(v.discount_value)}%`
                  : `Giảm ${formatCurrency(v.discount_value)}`;
              return (
                <button
                  key={v.id || v.code}
                  type="button"
                  disabled={validatingVoucher}
                  onClick={() => onApplyVoucher?.(v.code)}
                  title={v.description || `${v.code} - ${labelDiscount}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    isApplied
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-dashed border-lumiere-300 bg-lumiere-50/50 text-lumiere-800 hover:border-lumiere-600 hover:bg-lumiere-50'
                  }`}
                >
                  <span className="font-mono font-bold">{v.code}</span>
                  <span className="text-[10px] opacity-80">• {labelDiscount}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default CheckoutVoucherBox;
