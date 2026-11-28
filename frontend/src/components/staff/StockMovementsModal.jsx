import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  History,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { isCanceledRequest, staffApi } from '../../api/clients';
import { useToast } from '../../contexts/ToastContext';
import {
  formatDateTime,
  getApiErrorMessage,
  normalizePagination,
} from '../../utils/format';
import { useModalDialog } from '../../utils/useModalDialog';

export function StockMovementsModal({ isOpen, onClose, product = null }) {
  const toast = useToast();
  const [movements, setMovements] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const fetchControllerRef = useRef(null);

  useModalDialog({ isOpen, onClose });

  const fetchMovements = useCallback(
    async (targetPage = 1, { signal } = {}) => {
      let activeSignal = signal;
      if (!activeSignal) {
        fetchControllerRef.current?.abort();
        const controller = new AbortController();
        fetchControllerRef.current = controller;
        activeSignal = controller.signal;
      }

      setLoading(true);
      try {
        const params = { page: targetPage, limit: 20 };
        if (product?.id) params.product_id = product.id;

        const res = await staffApi.get('/staff/stock-movements', {
          params,
          signal: activeSignal,
        });
        const payload = res.data?.data;
        const rows = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.movements)
            ? payload.movements
            : Array.isArray(payload?.items)
              ? payload.items
              : [];
        const meta = res.data?.pagination || payload?.pagination || null;

        setMovements(rows);
        setPagination(
          normalizePagination(meta, {
            page: targetPage,
            limit: 20,
            fallbackTotal: rows.length,
          })
        );
      } catch (err) {
        if (isCanceledRequest(err)) return;
        toast.error(getApiErrorMessage(err, 'Không thể tải lịch sử biến động tồn kho.'));
      } finally {
        if (!activeSignal?.aborted) {
          setLoading(false);
        }
      }
    },
    [product?.id, toast]
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    setPage(1);
    const controller = new AbortController();
    fetchMovements(1, { signal: controller.signal });
    return () => {
      controller.abort();
      fetchControllerRef.current?.abort();
    };
  }, [isOpen, product?.id, fetchMovements]);

  if (!isOpen) return null;

  const handlePageChange = (nextPage) => {
    if (nextPage < 1 || nextPage > pagination.totalPages || nextPage === page) return;
    setPage(nextPage);
    fetchMovements(nextPage);
  };

  return (
    <div
      className="fixed inset-0 z-[9975] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-movements-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-modal-in">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <History className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="stock-movements-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                {product
                  ? `Lịch sử kho: ${product.name}`
                  : 'Sổ cái Lịch sử Biến động Tồn kho'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Theo dõi chi tiết mọi giao dịch nhập kho, xuất kho bán hàng và hoàn kho hủy đơn
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchMovements(page)}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng lịch sử kho"
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2 text-slate-500 text-sm">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700" />
              <span>Đang tải nhật ký biến động tồn kho...</span>
            </div>
          ) : movements.length === 0 ? (
            <div className="py-16 text-center text-slate-500 space-y-1.5">
              <History className="mx-auto h-8 w-8 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                Chưa có bản ghi biến động tồn kho nào
              </p>
              <p className="text-xs text-slate-400">
                Mọi thao tác điều chỉnh kho, duyệt đơn hoặc hủy đơn sẽ được ghi nhận tự động tại đây.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Thời gian</th>
                    {!product && <th className="px-4 py-3">Sản phẩm</th>}
                    <th className="px-4 py-3 text-center">Biến động</th>
                    <th className="px-4 py-3 text-center">Tồn kho</th>
                    <th className="px-4 py-3">Người thực hiện</th>
                    <th className="px-4 py-3">Lý do / Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.map((mv) => {
                    const delta = Number(mv.change_amount || 0);
                    const isPositive = delta > 0;
                    return (
                      <tr key={mv.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                          {formatDateTime(mv.created_at)}
                        </td>
                        {!product && (
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 line-clamp-1">
                              {mv.product_name || `Sản phẩm #${mv.product_id}`}
                            </p>
                          </td>
                        )}
                        <td className="px-4 py-3 text-center whitespace-nowrap tabular-nums">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                              isPositive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {isPositive ? `+${delta}` : delta}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap tabular-nums text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                            <span className="text-slate-500">{mv.stock_before}</span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <span className="font-bold text-slate-900">{mv.stock_after}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-700 font-medium">
                          {mv.actor_name || 'Hệ thống'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {mv.reason}
                          {mv.order_id && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                              Đơn #{mv.order_id}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Pagination */}
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3 text-xs text-slate-600">
            <span>
              Trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total}{' '}
              bản ghi)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => handlePageChange(page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Trước</span>
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages || loading}
                onClick={() => handlePageChange(page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold hover:bg-slate-100 disabled:opacity-40"
              >
                <span>Sau</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default StockMovementsModal;
