import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { customerApi, getApiErrorMessage } from '../../api/clients';
import { ConfirmModal } from '../common/ConfirmModal';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency } from '../../utils/format';

const CUSTOMER_CANCEL_REASONS = [
  'Tôi muốn thay đổi sản phẩm khác',
  'Tôi muốn cập nhật địa chỉ / số điện thoại nhận hàng',
  'Đặt nhầm số lượng hoặc phương thức thanh toán',
];

export function CustomerCancelOrderModal({ isOpen, onClose, order, onCancelled }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen, order?.id]);

  if (!order) return null;

  const handleConfirm = async () => {
    try {
      setLoading(true);
      const trimmed = reason.trim();
      const res = await customerApi.patch(`/orders/my-orders/${order.id}/cancel`, {
        reason: trimmed || undefined,
      });

      toast.success(
        res.data?.message || `Đã hủy đơn hàng #${String(order.id).padStart(4, '0')} thành công.`
      );
      if (onCancelled) onCancelled(res.data?.data);
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không thể hủy đơn hàng này. Vui lòng thử lại.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ConfirmModal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleConfirm}
      loading={loading}
      variant="danger"
      title={`Hủy đơn hàng #${String(order.id).padStart(4, '0')}?`}
      message={`Tổng giá trị: ${formatCurrency(order.total_amount)} • Người nhận: ${order.recipient_name}`}
      confirmText="Xác nhận hủy đơn"
      cancelText="Giữ lại đơn"
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-relaxed text-amber-900 flex items-start gap-2">
          <Info className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          <span>
            Đơn hàng đang ở trạng thái <strong>Chờ xác nhận</strong> nên bạn có thể hủy ngay mà
            không mất phí. Sau khi hủy, bạn vẫn có thể bấm <strong>Mua lại</strong> bất cứ lúc nào.
          </span>
        </div>

        <div>
          <label
            htmlFor="customer-cancel-reason"
            className="block text-xs font-semibold text-stone-700 mb-1"
          >
            Lý do hủy đơn (không bắt buộc)
          </label>
          <textarea
            id="customer-cancel-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Chia sẻ lý do giúp Lumière phục vụ bạn tốt hơn..."
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs text-stone-800 placeholder:text-stone-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/15"
          />
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {CUSTOMER_CANCEL_REASONS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setReason(sample)}
                className="rounded-lg border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition-colors"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>
    </ConfirmModal>
  );
}

export default CustomerCancelOrderModal;
