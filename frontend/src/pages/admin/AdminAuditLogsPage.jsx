import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Shield,
} from 'lucide-react';
import { adminApi, isCanceledRequest } from '../../api/clients';
import { useToast } from '../../contexts/ToastContext';
import {
  formatDateTime,
  getApiErrorMessage,
  normalizePagination,
} from '../../utils/format';

const TARGET_TYPE_OPTIONS = [
  { value: '', label: 'Tất cả đối tượng' },
  { value: 'USER', label: 'Tài khoản (USER)' },
  { value: 'ORDER', label: 'Đơn hàng (ORDER)' },
  { value: 'PRODUCT', label: 'Sản phẩm (PRODUCT)' },
  { value: 'CATEGORY', label: 'Danh mục (CATEGORY)' },
  { value: 'BRAND', label: 'Thương hiệu (BRAND)' },
  { value: 'VOUCHER', label: 'Mã giảm giá (VOUCHER)' },
  { value: 'AUTH', label: 'Xác thực & Mật khẩu (AUTH)' },
];

const ACTION_LABELS = {
  USER_CREATE: 'Tạo tài khoản',
  USER_UPDATE: 'Cập nhật tài khoản',
  USER_ROLE_CHANGE: 'Thay đổi vai trò',
  USER_STATUS_CHANGE: 'Khóa / Mở khóa tài khoản',
  USER_SOFT_LOCK: 'Khóa mềm tài khoản',
  USER_DELETE: 'Xóa tài khoản',
  ORDER_APPROVE: 'Duyệt đơn hàng',
  ORDER_STATUS_UPDATE: 'Cập nhật giao nhận / thanh toán',
  ORDER_CANCEL: 'Hủy đơn hàng',
  PRODUCT_CREATE: 'Thêm sản phẩm',
  PRODUCT_UPDATE: 'Cập nhật sản phẩm',
  PRODUCT_DELETE: 'Xóa sản phẩm',
  PRODUCT_STOCK_ADJUST: 'Điều chỉnh tồn kho',
  PRODUCT_IMAGE_UPLOAD: 'Tải lên ảnh sản phẩm',
  CATEGORY_CREATE: 'Tạo danh mục',
  CATEGORY_UPDATE: 'Cập nhật danh mục',
  CATEGORY_DELETE: 'Xóa danh mục',
  BRAND_CREATE: 'Tạo thương hiệu',
  BRAND_UPDATE: 'Cập nhật thương hiệu',
  BRAND_DELETE: 'Xóa thương hiệu',
  VOUCHER_CREATE: 'Tạo mã giảm giá',
  VOUCHER_UPDATE: 'Cập nhật mã giảm giá',
  VOUCHER_DELETE: 'Xóa mã giảm giá',
  PASSWORD_CHANGE: 'Đổi mật khẩu',
  PASSWORD_RESET: 'Đặt lại mật khẩu',
};

const ACTION_OPTIONS = [
  { value: '', label: 'Tất cả hành động' },
  ...Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
];

function getActionBadgeClass(action = '') {
  const upper = String(action).toUpperCase();
  if (upper.includes('DELETE') || upper.includes('CANCEL') || upper.includes('LOCK')) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (upper.includes('CREATE') || upper.includes('APPROVE')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (upper.includes('ROLE') || upper.includes('STATUS')) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return 'bg-indigo-50 text-indigo-700 border-indigo-200';
}

export function AdminAuditLogsPage() {
  const toast = useToast();

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [targetType, setTargetType] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });

  const fetchLogs = useCallback(
    async (targetPage = 1, options = {}) => {
      const signal = options?.signal;
      setLoading(true);
      try {
        const params = { page: targetPage, limit: 20 };
        if (targetType) params.target_type = targetType;
        if (actionFilter) params.action = actionFilter;

        const res = await adminApi.get('/admin/audit-logs', { params, signal });
        const payload = res.data?.data;
        const rows = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.logs)
            ? payload.logs
            : Array.isArray(payload?.items)
              ? payload.items
              : [];
        const meta = res.data?.pagination || payload?.pagination || null;

        setLogs(rows);
        setPagination(
          normalizePagination(meta, {
            page: targetPage,
            limit: 20,
            fallbackTotal: rows.length,
          })
        );
      } catch (err) {
        if (isCanceledRequest(err)) return;
        toast.error(getApiErrorMessage(err, 'Không thể tải nhật ký kiểm toán quản trị.'));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [targetType, actionFilter, toast]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchLogs(page, { signal: controller.signal });
    return () => controller.abort();
  }, [page, fetchLogs]);

  const handleTargetChange = (val) => {
    setTargetType(val);
    setPage(1);
  };

  const handleActionChange = (val) => {
    setActionFilter(val);
    setPage(1);
  };

  const handleReset = () => {
    setTargetType('');
    setActionFilter('');
    setPage(1);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Filter Toolbar */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/15">
              <ScrollText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Nhật ký Kiểm toán &amp; Truy vết Thao tác Quản trị
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ghi nhận tự động các thay đổi nhạy cảm về phân quyền, tài khoản và vận hành đơn hàng
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => fetchLogs(page)}
            className="inline-flex self-start sm:self-auto items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 border-t border-slate-100 pt-4">
          <div className="sm:col-span-4">
            <label
              htmlFor="audit-target-type"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Loại đối tượng
            </label>
            <select
              id="audit-target-type"
              value={targetType}
              onChange={(e) => handleTargetChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-600 focus:outline-none"
            >
              {TARGET_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="audit-action-filter"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Loại hành động
            </label>
            <select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(e) => handleActionChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-600 focus:outline-none"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 flex items-end justify-end">
            {(targetType || actionFilter) && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-[38px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Xóa bộ lọc</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Audit Logs Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2.5 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
            <span className="text-sm font-medium">Đang tải nhật ký quản trị...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-16 text-center text-slate-500 space-y-2">
            <ClipboardList className="mx-auto h-10 w-10 text-slate-300" />
            <p className="text-sm font-bold text-slate-700">Chưa có bản ghi nhật ký phù hợp</p>
            <p className="text-xs text-slate-400">
              Thử thay đổi bộ lọc hoặc thực hiện các thao tác quản trị để ghi nhận lịch sử.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Thời gian</th>
                  <th className="px-4 py-3.5">Người thực hiện</th>
                  <th className="px-4 py-3.5">Hành động</th>
                  <th className="px-4 py-3.5">Đối tượng</th>
                  <th className="px-4 py-3.5">Chi tiết thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                          <Shield className="h-3.5 w-3.5" />
                        </div>
                        <div className="text-xs">
                          <p className="font-bold text-slate-900">
                            {log.actor_name || 'Hệ thống'}
                          </p>
                          {log.actor_username && (
                            <p className="font-mono text-[11px] text-slate-400">
                              @{log.actor_username}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        title={ACTION_LABELS[log.action] || log.action}
                        className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 font-mono text-[11px] font-bold ${getActionBadgeClass(
                          log.action
                        )}`}
                      >
                        {log.action}
                      </span>
                      {ACTION_LABELS[log.action] && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {ACTION_LABELS[log.action]}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-xs font-semibold text-slate-700">
                      <span>{log.target_type}</span>
                      {log.target_id != null && (
                        <span className="ml-1 font-mono text-slate-500">#{log.target_id}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 max-w-md">
                      {log.details || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
            <span>
              Trang <strong>{pagination.page}</strong> / {pagination.totalPages} (Tổng{' '}
              <strong>{pagination.total}</strong> bản ghi)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Trang trước</span>
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages || loading}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold hover:bg-slate-100 disabled:opacity-40"
              >
                <span>Trang sau</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default AdminAuditLogsPage;
