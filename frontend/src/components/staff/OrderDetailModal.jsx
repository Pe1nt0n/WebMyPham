import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  Loader2,
  MapPin,
  PackageCheck,
  Phone,
  Printer,
  ShieldCheck,
  Truck,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { isCanceledRequest, staffApi } from '../../api/clients';
import { ProductImage } from '../common/ProductImage';
import { useToast } from '../../contexts/ToastContext';
import {
  formatCurrency,
  formatDateTime,
  getApiErrorMessage,
  getFulfillmentRank,
  PAYMENT_METHOD_CONFIG,
} from '../../utils/format';
import { useModalDialog } from '../../utils/useModalDialog';
import { CancelOrderModal } from './CancelOrderModal';
import {
  getStaffOrderStatusMeta,
  getStaffPaymentStatusMeta,
} from './staffHelpers';
import { triggerStaffSidebarRefresh } from './StaffLayout';

const QUICK_APPROVE_NOTES = [
  'Đã xác nhận thông tin người nhận và đóng gói xuất kho',
  'Đã đối soát thanh toán chuyển khoản - Xuất kho giao hàng',
  'Đóng gói chống sốc tiêu chuẩn Lumière Cosmetics',
];

const FULFILLMENT_STEPS = [
  { key: 'PENDING', label: 'Chờ xác nhận', rank: 1 },
  { key: 'APPROVED', label: 'Đã duyệt & Xuất kho', rank: 2 },
  { key: 'SHIPPING', label: 'Đang giao hàng', rank: 3 },
  { key: 'DELIVERED', label: 'Đã giao hàng', rank: 4 },
];

export function OrderDetailModal({
  isOpen,
  orderId,
  onClose,
  onOrderUpdated,
}) {
  const toast = useToast();
  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');

  const [approveNote, setApproveNote] = useState('');
  const [approving, setApproving] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [approveError, setApproveError] = useState('');
  const [justApprovedInvoice, setJustApprovedInvoice] = useState(null);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const fetchControllerRef = useRef(null);
  const isBusy = approving || updatingStatus;

  const fetchOrderDetail = useCallback(
    async ({ signal } = {}) => {
      if (!orderId) return;
      let activeSignal = signal;
      if (!activeSignal) {
        fetchControllerRef.current?.abort();
        const controller = new AbortController();
        fetchControllerRef.current = controller;
        activeSignal = controller.signal;
      }

      try {
        setLoading(true);
        setFetchError('');
        const res = await staffApi.get(`/staff/orders/${orderId}`, {
          signal: activeSignal,
        });
        setOrder(res.data?.data || null);
      } catch (err) {
        if (isCanceledRequest(err)) return;
        setFetchError(getApiErrorMessage(err, 'Không thể tải chi tiết đơn hàng.'));
      } finally {
        if (!activeSignal?.aborted) {
          setLoading(false);
        }
      }
    },
    [orderId]
  );

  useEffect(() => {
    if (!isOpen || !orderId) return undefined;
    setApproveNote('');
    setApproveError('');
    setJustApprovedInvoice(null);
    const controller = new AbortController();
    fetchOrderDetail({ signal: controller.signal });
    return () => {
      controller.abort();
      fetchControllerRef.current?.abort();
    };
  }, [isOpen, orderId, fetchOrderDetail]);

  useModalDialog({
    isOpen,
    onClose,
    disabled: isBusy,
  });

  if (!isOpen) return null;

  const handleUpdateOrderStatus = async (payload, fallbackSuccess) => {
    if (!order) return;
    setApproveError('');
    try {
      setUpdatingStatus(true);
      const res = await staffApi.patch(`/staff/orders/${order.id}/status`, payload);
      toast.success(res.data?.message || fallbackSuccess);
      triggerStaffSidebarRefresh();
      await fetchOrderDetail();
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Không thể cập nhật trạng thái đơn hàng.');
      setApproveError(msg);
      toast.error(msg);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleApproveOrder = async () => {
    if (!order) return;
    setApproveError('');

    try {
      setApproving(true);
      const res = await staffApi.patch(`/staff/orders/${order.id}/approve`, {
        note: approveNote.trim() || undefined,
      });

      const createdInvoice = res.data?.data?.invoice || null;
      setJustApprovedInvoice(createdInvoice);

      toast.success(
        res.data?.message ||
          `Đã xác nhận đơn hàng #${order.id}, trừ tồn kho và phát hành hóa đơn bán lẻ.`
      );
      triggerStaffSidebarRefresh();
      await fetchOrderDetail();
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      const msg = getApiErrorMessage(
        err,
        'Không thể xác nhận xuất kho cho đơn hàng này.'
      );
      setApproveError(msg);
      toast.error(msg, { title: 'Không thể xác nhận xuất kho' });
    } finally {
      setApproving(false);
    }
  };

  const handleAfterCancel = async () => {
    setJustApprovedInvoice(null);
    await fetchOrderDetail();
    if (onOrderUpdated) onOrderUpdated();
  };

  const statusMeta = getStaffOrderStatusMeta(order?.status || 'PENDING');
  const statusLabel = statusMeta.label;
  const paymentStatusMeta = getStaffPaymentStatusMeta(order?.payment_status);

  const paymentMeta = order
    ? PAYMENT_METHOD_CONFIG[order.payment_method] || PAYMENT_METHOD_CONFIG.COD
    : PAYMENT_METHOD_CONFIG.COD;

  const currentRank = getFulfillmentRank(order?.status);
  const canCancel = Boolean(
    order && ['PENDING', 'APPROVED', 'SHIPPING'].includes(order.status)
  );
  const canPrintInvoice = Boolean(
    order &&
      ['APPROVED', 'SHIPPING', 'DELIVERED'].includes(order.status) &&
      order.invoice
  );
  const canMarkPaid = Boolean(
    order &&
      order.status !== 'CANCELLED' &&
      (order.payment_status || 'UNPAID') === 'UNPAID'
  );

  const items = Array.isArray(order?.items) ? order.items : [];
  const insufficientItems =
    order?.status === 'PENDING'
      ? items.filter(
          (item) => Number(item.current_stock) < Number(item.quantity)
        )
      : [];
  const isStockSufficient =
    order?.is_stock_sufficient !== undefined
      ? Boolean(order.is_stock_sufficient)
      : insufficientItems.length === 0;
  const hasCancellationAudit = Boolean(
    order?.cancel_reason || order?.cancelled_by_name || order?.cancelled_at
  );

  const restockProductsLink =
    insufficientItems.length === 1
      ? `/staff/products?search=${encodeURIComponent(insufficientItems[0].product_name)}`
      : insufficientItems.every((item) => Number(item.current_stock) <= 0)
        ? '/staff/products?stock_filter=out_of_stock'
        : '/staff/products?sort=stock_asc';

  return (
    <>
      <div
        className="fixed inset-0 z-[9970] flex items-center justify-center p-3 sm:p-5 no-print print:hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-detail-modal-title"
      >
        <div
          className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
          onClick={() => {
            if (!isBusy) onClose();
          }}
        />

        <div className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl animate-modal-in">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-6 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white text-sm font-bold shadow-sm tabular-nums">
                #{orderId}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id="order-detail-modal-title"
                    className="text-base sm:text-lg font-bold text-slate-900"
                  >
                    Đơn đặt hàng #{orderId}
                  </h3>
                  {order && (
                    <>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                        />
                        {statusLabel}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${paymentStatusMeta.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${paymentStatusMeta.dotClass}`}
                        />
                        {paymentStatusMeta.label}
                      </span>
                    </>
                  )}
                </div>
                {order && (
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Thời gian đặt: {formatDateTime(order.order_date)} • Thanh
                    toán:{' '}
                    <span className="font-semibold text-slate-700">
                      {paymentMeta.label}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              aria-label="Đóng hộp thoại"
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {loading && !order ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-emerald-700" />
                <p className="text-sm font-medium text-slate-500">
                  Đang tải thông tin đơn hàng và đối chiếu tồn kho khả dụng...
                </p>
              </div>
            ) : fetchError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                {fetchError}
              </div>
            ) : order ? (
              <>
                {/* Banner xác nhận xuất kho & phát hành hóa đơn thành công */}
                {justApprovedInvoice && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                          <ShieldCheck className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-emerald-950">
                            Đã xác nhận xuất kho &amp; phát hành chứng từ bán lẻ
                          </h4>
                          <p className="mt-0.5 text-xs text-emerald-800 leading-relaxed">
                            Số lượng tồn kho của từng sản phẩm đã được khấu trừ
                            chính xác. Hóa đơn bán lẻ{' '}
                            <span className="font-mono font-bold underline">
                              {justApprovedInvoice.invoice_code}
                            </span>{' '}
                            đã sẵn sàng để in ấn.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(
                            `/staff/invoices/${justApprovedInvoice.id}/print`
                          );
                        }}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
                      >
                        <Printer className="h-4 w-4" />
                        <span>
                          In hóa đơn ({justApprovedInvoice.invoice_code})
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Cảnh báo Không đủ tồn kho để xuất */}
                {order.status === 'PENDING' && !isStockSufficient && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                        <AlertTriangle className="h-5 w-5" />
                      </div>
                      <div className="flex-1 text-xs leading-relaxed text-rose-900">
                        <p className="text-sm font-bold text-rose-950">
                          Không đủ tồn kho để xuất ({insufficientItems.length || 'một số'}{' '}
                          mặt hàng thiếu số lượng khả dụng)
                        </p>
                        <p className="mt-1">
                          Một hoặc nhiều sản phẩm trong đơn có số lượng khách
                          đặt lớn hơn tồn kho hiện có. Hệ thống không cho phép
                          xuất âm kho nhằm đảm bảo tính chính xác của hàng tồn
                          thực tế. Vui lòng nhập bổ sung hàng vào kho trước khi
                          duyệt đơn.
                        </p>
                        <div className="mt-2">
                          <Link
                            to={restockProductsLink}
                            onClick={onClose}
                            className="inline-flex items-center gap-1.5 font-bold text-rose-700 underline hover:text-rose-900"
                          >
                            Mở Danh mục &amp; Kho hàng để nhập bổ sung &rarr;
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Hồ sơ kiểm toán Hủy đơn hàng */}
                {order.status === 'CANCELLED' && hasCancellationAudit && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                        <Ban className="h-4 w-4" />
                      </div>
                      <div className="flex-1 space-y-1 text-xs leading-relaxed text-rose-950">
                        <p className="text-sm font-bold text-rose-950">
                          Thông tin Hủy đơn &amp; Lưu vết Đối soát
                        </p>
                        {order.cancel_reason && (
                          <p>
                            <span className="font-semibold text-rose-800">Lý do hủy: </span>
                            <span>{order.cancel_reason}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-rose-800">
                          {order.cancelled_by_name && (
                            <span>
                              Người thực hiện:{' '}
                              <strong className="font-semibold text-rose-950">
                                {order.cancelled_by_name}
                              </strong>
                            </span>
                          )}
                          {order.cancelled_at && (
                            <span className="tabular-nums">
                              Thời gian hủy:{' '}
                              <strong className="font-semibold text-rose-950">
                                {formatDateTime(order.cancelled_at)}
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Hiển thị thông báo từ chối xuất kho từ máy chủ */}
                {approveError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-100/60 px-4 py-3 text-xs font-medium text-rose-900 flex items-start gap-2.5">
                    <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Yêu cầu xác nhận xuất kho chưa thể thực hiện:
                      </p>
                      <p className="mt-0.5">{approveError}</p>
                    </div>
                  </div>
                )}

                {/* Tiến trình xử lý & giao nhận đơn hàng */}
                {order.status !== 'CANCELLED' && (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {FULFILLMENT_STEPS.map((step, idx) => {
                        const completed = currentRank >= step.rank;
                        const isCurrent = currentRank === step.rank;
                        return (
                          <div
                            key={step.key}
                            className="flex items-center gap-2 min-w-0"
                          >
                            <div
                              className={`flex items-center gap-1.5 text-xs font-semibold ${
                                completed
                                  ? step.key === 'SHIPPING' && isCurrent
                                    ? 'text-sky-700'
                                    : step.key === 'DELIVERED'
                                      ? 'text-teal-700'
                                      : 'text-emerald-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                  completed
                                    ? step.key === 'SHIPPING' && isCurrent
                                      ? 'bg-sky-600 text-white'
                                      : step.key === 'DELIVERED'
                                        ? 'bg-teal-600 text-white'
                                        : 'bg-emerald-600 text-white'
                                    : 'border border-slate-300 bg-white text-slate-400'
                                }`}
                              >
                                {completed ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  step.rank
                                )}
                              </span>
                              <span className="truncate">{step.label}</span>
                            </div>
                            {idx < FULFILLMENT_STEPS.length - 1 && (
                              <div
                                className={`hidden sm:block h-0.5 w-8 lg:w-14 rounded-full ${
                                  currentRank > step.rank
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-200'
                                }`}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2 Cột Thông tin Khách nhận & Chứng từ */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Khách hàng & Giao nhận */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-2.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Thông tin Người nhận &amp; Giao hàng</span>
                    </h4>

                    <div className="space-y-1.5 text-sm">
                      <p className="text-slate-700">
                        <span className="text-slate-500">Người nhận: </span>
                        <strong className="font-semibold text-slate-900">
                          {order.recipient_name}
                        </strong>
                      </p>
                      <p className="text-slate-700 flex items-center gap-1.5 tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        <span className="text-slate-500">Điện thoại: </span>
                        <strong className="font-mono font-semibold text-slate-900">
                          {order.recipient_phone}
                        </strong>
                      </p>
                      <p className="text-slate-700 flex items-start gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 mt-1 shrink-0" />
                        <span>
                          <span className="text-slate-500">Địa chỉ nhận: </span>
                          <span className="font-medium text-slate-800">
                            {order.shipping_address}
                          </span>
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 pt-1.5 border-t border-slate-200/70">
                        Khách hàng thành viên:{' '}
                        <span className="font-semibold text-slate-700">
                          {order.customer_name} (@{order.customer_username})
                        </span>
                      </p>
                      {order.note && (
                        <div className="rounded-xl bg-amber-50/80 border border-amber-200/70 px-3 py-2 text-xs text-amber-900">
                          <span className="font-semibold">
                            Ghi chú của khách:{' '}
                          </span>
                          {order.note}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Thanh toán, Nhân sự xử lý & Hóa đơn */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-2.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <FileCheck2 className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Thông tin Xử lý &amp; Chứng từ Bán lẻ</span>
                    </h4>

                    <div className="space-y-2 text-sm">
                      <p className="text-slate-700 flex flex-wrap items-center gap-1.5">
                        <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                        <span className="text-slate-500">Thanh toán: </span>
                        <span
                          className={`rounded-lg px-2 py-0.5 text-xs font-semibold ${paymentMeta.badgeClass}`}
                        >
                          {paymentMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${paymentStatusMeta.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${paymentStatusMeta.dotClass}`}
                          />
                          {paymentStatusMeta.label}
                        </span>
                      </p>

                      <p className="text-slate-700">
                        <span className="text-slate-500">
                          Nhân sự phụ trách:{' '}
                        </span>
                        {order.staff_name ? (
                          <strong className="font-semibold text-slate-900">
                            {order.staff_name}
                          </strong>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            Đang chờ tiếp nhận
                          </span>
                        )}
                      </p>

                      {order.invoice ? (
                        <div className="mt-2 rounded-xl border border-emerald-200/90 bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs text-slate-500">
                                Chứng từ hóa đơn đã phát hành
                              </p>
                              <p className="font-mono text-sm font-bold text-emerald-700">
                                {order.invoice.invoice_code}
                              </p>
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                Lập lúc:{' '}
                                {formatDateTime(order.invoice.issued_date)}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                navigate(
                                  `/staff/invoices/${order.invoice.id}/print`
                                );
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>Xem &amp; In phiếu</span>
                            </button>
                          </div>

                          {order.invoice.note && (
                            <p className="mt-2 border-t border-slate-100 pt-1.5 text-xs text-slate-600">
                              <span className="font-semibold">
                                Ghi chú chứng từ:{' '}
                              </span>
                              {order.invoice.note}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2.5 text-xs leading-relaxed text-slate-500">
                          Chưa phát hành chứng từ. Hóa đơn bán lẻ kiêm phiếu xuất
                          kho sẽ được khởi tạo tự động ngay khi xác nhận duyệt
                          đơn.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bảng Chi tiết Sản phẩm & Đối soát Tồn kho */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/80">
                  <div className="border-b border-slate-200/80 bg-slate-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      Chi tiết Sản phẩm &amp; Đối soát Tồn kho ({items.length}{' '}
                      mặt hàng)
                    </h4>
                    <span className="text-xs text-slate-500">
                      Đối chiếu trực tiếp số lượng đặt mua với tồn kho khả dụng
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200/80 bg-slate-50/50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Sản phẩm</th>
                          <th className="px-3 py-3 text-right">Đơn giá</th>
                          <th className="px-3 py-3 text-center">SL đặt</th>
                          <th className="px-3 py-3 text-center">
                            Tồn khả dụng
                          </th>
                          <th className="px-3 py-3 text-center">
                            Khả năng đáp ứng
                          </th>
                          <th className="px-4 py-3 text-right">Thành tiền</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {items.map((item) => {
                          const qty = Number(item.quantity);
                          const stock = Number(item.current_stock);
                          const isShortage =
                            order.status === 'PENDING' && stock < qty;

                          return (
                            <tr
                              key={item.id}
                              className={
                                isShortage
                                  ? 'bg-rose-50/70 hover:bg-rose-50'
                                  : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3">
                                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
                                    <ProductImage
                                      src={item.image_url}
                                      alt={item.product_name}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 line-clamp-2">
                                      {item.product_name}
                                    </p>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                      {item.brand_name}
                                      {item.volume ? ` • ${item.volume}` : ''} •
                                      Mã SP #{item.product_id}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              <td className="px-3 py-3 text-right font-medium text-slate-700 whitespace-nowrap tabular-nums">
                                {formatCurrency(item.unit_price)}
                              </td>

                              <td className="px-3 py-3 text-center tabular-nums">
                                <span className="inline-flex min-w-[2.25rem] items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                                  {qty}
                                </span>
                              </td>

                              <td className="px-3 py-3 text-center tabular-nums">
                                <span
                                  className={`inline-flex min-w-[2.25rem] items-center justify-center rounded-lg border px-2.5 py-1 text-xs font-bold ${
                                    isShortage
                                      ? 'border-rose-300 bg-rose-100 text-rose-800'
                                      : stock <= 5
                                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  }`}
                                >
                                  {stock}
                                </span>
                              </td>

                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                {order.status === 'PENDING' ? (
                                  isShortage ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm">
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      <span>
                                        Không đủ tồn kho (Thiếu {qty - stock})
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      <span>Đủ hàng xuất kho</span>
                                    </span>
                                  )
                                ) : (
                                  <span className="text-xs text-slate-500 tabular-nums">
                                    Tồn hiện tại: {stock}
                                  </span>
                                )}
                              </td>

                              <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                                {formatCurrency(item.subtotal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-slate-200/80 bg-slate-50/90 text-xs sm:text-sm">
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-2 text-right font-medium text-slate-600"
                          >
                            Tạm tính tiền hàng:
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                            {formatCurrency(order.subtotal_amount ?? order.total_amount)}
                          </td>
                        </tr>
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-1.5 text-right font-medium text-slate-600"
                          >
                            Phí vận chuyển:
                          </td>
                          <td className="px-4 py-1.5 text-right font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                            {Number(order.shipping_fee || 0) > 0
                              ? formatCurrency(order.shipping_fee)
                              : 'Miễn phí (0 ₫)'}
                          </td>
                        </tr>
                        {Number(order.discount_amount || 0) > 0 && (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-4 py-1.5 text-right font-medium text-emerald-700"
                            >
                              Giảm giá
                              {order.voucher_code ? ` (${order.voucher_code})` : ''}:
                            </td>
                            <td className="px-4 py-1.5 text-right font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                              -{formatCurrency(order.discount_amount)}
                            </td>
                          </tr>
                        )}
                        <tr className="border-t border-slate-200">
                          <td
                            colSpan={5}
                            className="px-4 py-3 text-right text-sm font-semibold text-slate-700"
                          >
                            Tổng giá trị thanh toán:
                          </td>
                          <td className="px-4 py-3 text-right text-base font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                            {formatCurrency(order.total_amount)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Khu vực Xác nhận & Ghi chú chứng từ (khi đơn chờ xác nhận) */}
                {order.status === 'PENDING' && (
                  <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <PackageCheck className="h-4 w-4 text-emerald-700" />
                      <h4 className="text-sm font-bold text-slate-900">
                        Xác nhận Xuất kho &amp; Phát hành Hóa đơn Bán lẻ
                      </h4>
                    </div>

                    <div>
                      <label
                        htmlFor="order-approve-note"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Ghi chú in trên chứng từ hóa đơn (không bắt buộc)
                      </label>
                      <input
                        id="order-approve-note"
                        type="text"
                        value={approveNote}
                        onChange={(e) => setApproveNote(e.target.value)}
                        placeholder={`Xuất kho theo đơn đặt hàng #${order.id}`}
                        className="w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {QUICK_APPROVE_NOTES.map((sample) => (
                          <button
                            key={sample}
                            type="button"
                            onClick={() => setApproveNote(sample)}
                            className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 transition-colors"
                          >
                            + {sample}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Footer Thao tác */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/70 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              {canCancel && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setCancelModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-rose-600 hover:bg-rose-50 hover:border-rose-300 disabled:opacity-50 transition-colors"
                >
                  <Ban className="h-4 w-4" />
                  <span>
                    {order.status === 'PENDING'
                      ? 'Hủy đơn đặt hàng'
                      : 'Hủy đơn & Hoàn nhập kho'}
                  </span>
                </button>
              )}

              {canMarkPaid && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    handleUpdateOrderStatus(
                      { payment_status: 'PAID' },
                      `Đã đánh dấu đơn hàng #${order.id} là Đã thanh toán.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition-colors"
                >
                  {updatingStatus ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4" />
                  )}
                  <span>Đánh dấu đã thanh toán</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onClose}
                className="rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Đóng
              </button>

              {canPrintInvoice && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/staff/invoices/${order.invoice.id}/print`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-800 shadow-sm hover:bg-emerald-50 transition-colors"
                >
                  <Printer className="h-4 w-4" />
                  <span>In HĐ ({order.invoice.invoice_code})</span>
                </button>
              )}

              {order?.status === 'APPROVED' && (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleUpdateOrderStatus(
                        { status: 'SHIPPING' },
                        `Đơn hàng #${order.id} đã chuyển sang trạng thái Đang giao hàng.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-sky-700 disabled:opacity-60 transition-colors"
                  >
                    {updatingStatus ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Truck className="h-4 w-4" />
                    )}
                    <span>Bắt đầu giao hàng</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleUpdateOrderStatus(
                        { status: 'DELIVERED' },
                        `Đơn hàng #${order.id} đã được xác nhận Đã giao hàng.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-60 transition-colors"
                  >
                    {updatingStatus ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <BadgeCheck className="h-4 w-4" />
                    )}
                    <span>Xác nhận đã giao</span>
                  </button>
                </>
              )}

              {order?.status === 'SHIPPING' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    handleUpdateOrderStatus(
                      { status: 'DELIVERED' },
                      `Đơn hàng #${order.id} đã được xác nhận Đã giao hàng.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-60 transition-colors"
                >
                  {updatingStatus ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BadgeCheck className="h-4 w-4" />
                  )}
                  <span>Xác nhận đã giao</span>
                </button>
              )}

              {order?.status === 'PENDING' && (
                <button
                  type="button"
                  disabled={isBusy || !isStockSufficient}
                  onClick={handleApproveOrder}
                  title={
                    !isStockSufficient
                      ? 'Không đủ tồn kho khả dụng để duyệt đơn. Vui lòng nhập bổ sung kho trước.'
                      : 'Xác nhận xuất kho và phát hành hóa đơn bán lẻ'
                  }
                  className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-semibold shadow-sm transition-all ${
                    !isStockSufficient
                      ? 'cursor-not-allowed border border-rose-200 bg-rose-50 text-rose-600'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60'
                  }`}
                >
                  {approving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : !isStockSufficient ? (
                    <AlertTriangle className="h-4 w-4" />
                  ) : (
                    <PackageCheck className="h-4 w-4" />
                  )}
                  <span>
                    {!isStockSufficient
                      ? 'Thiếu tồn kho — Chưa thể duyệt'
                      : 'Xác nhận & Xuất hóa đơn'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal xác nhận hủy đơn */}
      <CancelOrderModal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        order={order}
        onCancelled={handleAfterCancel}
      />
    </>
  );
}

export default OrderDetailModal;
