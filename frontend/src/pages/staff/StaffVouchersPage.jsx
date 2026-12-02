import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Pencil,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { isCanceledRequest, staffApi } from '../../api/clients';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime, getApiErrorMessage } from '../../utils/format';
import { useModalDialog } from '../../utils/useModalDialog';

const EMPTY_FORM = {
  code: '',
  description: '',
  discount_type: 'PERCENT',
  discount_value: '',
  min_order_amount: '0',
  max_discount_amount: '',
  usage_limit: '',
  starts_at: '',
  expires_at: '',
  status: 'ACTIVE',
};

function toDateTimeLocalValue(value) {
  if (!value) return '';
  const str = String(value).trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') : str;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function StaffVouchersPage() {
  const toast = useToast();

  const [vouchers, setVouchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const closeModal = useCallback(() => {
    if (!saving) {
      setModalOpen(false);
      setEditingVoucher(null);
      setFormError('');
    }
  }, [saving]);

  useModalDialog({ isOpen: modalOpen, onClose: closeModal, disabled: saving });

  const fetchVouchers = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      try {
        const res = await staffApi.get('/staff/vouchers', { signal });
        setVouchers(Array.isArray(res.data?.data) ? res.data.data : []);
      } catch (err) {
        if (isCanceledRequest(err)) return;
        toast.error(getApiErrorMessage(err, 'Không thể tải danh sách mã giảm giá.'));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [toast]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchVouchers({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchVouchers]);

  const openCreateModal = () => {
    setEditingVoucher(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (v) => {
    setEditingVoucher(v);
    setForm({
      code: v.code || '',
      description: v.description || '',
      discount_type: v.discount_type || 'PERCENT',
      discount_value: v.discount_value != null ? String(Number(v.discount_value)) : '',
      min_order_amount: v.min_order_amount != null ? String(Number(v.min_order_amount)) : '0',
      max_discount_amount:
        v.max_discount_amount != null ? String(Number(v.max_discount_amount)) : '',
      usage_limit: v.usage_limit != null ? String(Number(v.usage_limit)) : '',
      starts_at: toDateTimeLocalValue(v.starts_at),
      expires_at: toDateTimeLocalValue(v.expires_at),
      status: v.status || 'ACTIVE',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');

    const code = form.code.trim().toUpperCase();
    const discountValue = Number(form.discount_value);
    const minOrder = Number(form.min_order_amount || 0);
    const maxDiscount =
      form.max_discount_amount !== '' ? Number(form.max_discount_amount) : null;
    const usageLimit = form.usage_limit !== '' ? Math.floor(Number(form.usage_limit)) : null;

    if (!code || code.length < 3) {
      setFormError('Mã giảm giá phải có ít nhất 3 ký tự.');
      return;
    }
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      setFormError('Giá trị giảm phải lớn hơn 0.');
      return;
    }
    if (form.discount_type === 'PERCENT' && discountValue > 100) {
      setFormError('Phần trăm giảm giá không được vượt quá 100%.');
      return;
    }
    if (
      form.discount_type === 'PERCENT' &&
      maxDiscount !== null &&
      (!Number.isFinite(maxDiscount) || maxDiscount < 0.01)
    ) {
      setFormError('Mức giảm tối đa phải lớn hơn 0 (tối thiểu 0.01) hoặc để trống.');
      return;
    }
    if (form.starts_at && form.expires_at) {
      const startTime = new Date(form.starts_at).getTime();
      const endTime = new Date(form.expires_at).getTime();
      if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
        setFormError('Thời gian hết hạn hiệu lực phải sau thời gian bắt đầu hiệu lực.');
        return;
      }
    }

    const payload = {
      code,
      description: form.description.trim() || null,
      discount_type: form.discount_type,
      discount_value: discountValue,
      min_order_amount: Number.isFinite(minOrder) && minOrder >= 0 ? minOrder : 0,
      max_discount_amount:
        form.discount_type === 'PERCENT' && maxDiscount !== null && Number.isFinite(maxDiscount)
          ? maxDiscount
          : null,
      usage_limit: usageLimit !== null && Number.isFinite(usageLimit) && usageLimit > 0 ? usageLimit : null,
      starts_at: form.starts_at ? form.starts_at.replace('T', ' ') + ':00' : null,
      expires_at: form.expires_at ? form.expires_at.replace('T', ' ') + ':00' : null,
      status: form.status,
    };

    setSaving(true);
    try {
      if (editingVoucher) {
        await staffApi.put(`/staff/vouchers/${editingVoucher.id}`, payload);
        toast.success(`Đã cập nhật mã giảm giá ${code}.`);
      } else {
        await staffApi.post('/staff/vouchers', payload);
        toast.success(`Đã tạo mới mã giảm giá ${code}.`);
      }
      setModalOpen(false);
      setEditingVoucher(null);
      await fetchVouchers();
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Không thể lưu mã giảm giá.');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await staffApi.delete(`/staff/vouchers/${deleteTarget.id}`);
      toast.success(`Đã xóa mã giảm giá ${deleteTarget.code}.`);
      setDeleteTarget(null);
      await fetchVouchers();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Không thể xóa mã giảm giá.'));
    } finally {
      setDeleting(false);
    }
  };

  const filteredVouchers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(v.code || '').toLowerCase().includes(q) ||
        String(v.description || '').toLowerCase().includes(q)
      );
    });
  }, [vouchers, search, statusFilter]);

  const stats = useMemo(() => {
    const total = vouchers.length;
    const active = vouchers.filter((v) => v.status === 'ACTIVE').length;
    const totalUsed = vouchers.reduce((sum, v) => sum + Number(v.used_count || 0), 0);
    return { total, active, totalUsed };
  }, [vouchers]);

  return (
    <div className="space-y-6">
      {/* Header & KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <Ticket className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng mã giảm giá</p>
            <p className="text-xl font-bold text-slate-900 tabular-nums">{stats.total}</p>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Đang kích hoạt</p>
            <p className="text-xl font-bold text-slate-900 tabular-nums">{stats.active}</p>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Percent className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng lượt khách đã dùng</p>
            <p className="text-xl font-bold text-slate-900 tabular-nums">{stats.totalUsed}</p>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã voucher, mô tả..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            {[
              { key: 'ALL', label: 'Tất cả' },
              { key: 'ACTIVE', label: 'Đang hoạt động' },
              { key: 'INACTIVE', label: 'Tạm ngưng' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg px-3 py-1.5 transition-colors ${
                  statusFilter === tab.key
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchVouchers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Tạo mã giảm giá</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center py-16 gap-2 text-slate-500 text-sm">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
            <span>Đang tải danh sách mã giảm giá...</span>
          </div>
        ) : filteredVouchers.length === 0 ? (
          <div className="py-16 text-center text-slate-500 space-y-2">
            <Tag className="mx-auto h-8 w-8 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">Chưa có mã giảm giá phù hợp</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-auto text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="pl-3.5 pr-2 2xl:pl-4 2xl:pr-3 py-3">
                    Mã &amp; Mô tả
                  </th>
                  <th className="px-2.5 2xl:px-3.5 py-3 whitespace-nowrap">
                    Mức giảm
                  </th>
                  <th className="px-2.5 2xl:px-3.5 py-3 whitespace-nowrap">
                    Điều kiện đơn
                  </th>
                  <th className="px-2 2xl:px-3.5 py-3 text-center whitespace-nowrap">
                    Lượt dùng
                  </th>
                  <th className="px-2.5 2xl:px-3.5 py-3 whitespace-nowrap">
                    Hiệu lực
                  </th>
                  <th className="px-2 2xl:px-3.5 py-3 text-center whitespace-nowrap">
                    Trạng thái
                  </th>
                  <th className="pl-2 pr-3.5 2xl:pl-3 2xl:pr-4 py-3 text-right whitespace-nowrap">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVouchers.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="pl-3.5 pr-2 2xl:pl-4 2xl:pr-3 py-3 align-middle">
                      <div className="max-w-[165px] 2xl:max-w-xs">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800 whitespace-nowrap">
                          <Tag className="h-3 w-3 shrink-0" />
                          {v.code}
                        </span>
                        {v.description && (
                          <p
                            className="mt-1 text-[11px] text-slate-600 line-clamp-2"
                            title={v.description}
                          >
                            {v.description}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="px-2.5 2xl:px-3.5 py-3 align-middle whitespace-nowrap">
                      <p className="text-xs sm:text-[13px] font-bold text-slate-900">
                        {v.discount_type === 'PERCENT'
                          ? `Giảm ${Number(v.discount_value)}%`
                          : `Giảm ${formatCurrency(v.discount_value)}`}
                      </p>
                      {v.discount_type === 'PERCENT' && v.max_discount_amount != null && (
                        <p className="text-[11px] text-slate-500">
                          Tối đa {formatCurrency(v.max_discount_amount)}
                        </p>
                      )}
                    </td>

                    <td className="px-2.5 2xl:px-3.5 py-3 align-middle whitespace-nowrap tabular-nums">
                      <p className="text-[11px] text-slate-500">Đơn tối thiểu</p>
                      <p className="text-xs font-bold text-slate-900 mt-0.5">
                        {formatCurrency(v.min_order_amount || 0)}
                      </p>
                    </td>

                    <td className="px-2 2xl:px-3.5 py-3 align-middle text-center whitespace-nowrap tabular-nums text-xs">
                      <span className="font-bold text-slate-900">{v.used_count || 0}</span>
                      <span className="text-slate-400">
                        {' '}
                        / {v.usage_limit != null ? v.usage_limit : '∞'}
                      </span>
                    </td>

                    <td className="px-2.5 2xl:px-3.5 py-3 align-middle text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                      <div>Từ: {v.starts_at ? formatDateTime(v.starts_at) : 'Ngay lập tức'}</div>
                      <div className="mt-0.5">
                        Đến: {v.expires_at ? formatDateTime(v.expires_at) : 'Không giới hạn'}
                      </div>
                    </td>

                    <td className="px-2 2xl:px-3.5 py-3 align-middle text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold border ${
                          v.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                            v.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {v.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm ngưng'}
                      </span>
                    </td>

                    <td className="pl-2 pr-3.5 2xl:pl-3 2xl:pr-4 py-3 align-middle text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(v)}
                          title="Chỉnh sửa mã"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(v)}
                          title="Xóa mã"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create/Edit Voucher Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="voucher-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={closeModal}
          />
          <div className="relative z-10 w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-modal-in">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 id="voucher-modal-title" className="text-base font-bold text-slate-900">
                {editingVoucher ? `Chỉnh sửa mã ${editingVoucher.code}` : 'Tạo mã giảm giá mới'}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mã giảm giá <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    placeholder="VD: LUMIERE15"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono font-bold uppercase text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Trạng thái
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="ACTIVE">Đang hoạt động (ACTIVE)</option>
                    <option value="INACTIVE">Tạm ngưng (INACTIVE)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mô tả chương trình
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="VD: Giảm 10% tối đa 150K cho đơn từ 300K"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Loại giảm giá
                  </label>
                  <select
                    value={form.discount_type}
                    onChange={(e) => setForm((p) => ({ ...p, discount_type: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="PERCENT">Phần trăm (%)</option>
                    <option value="FIXED">Số tiền cố định (VNĐ)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Giá trị giảm <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    max={form.discount_type === 'PERCENT' ? 100 : undefined}
                    required
                    value={form.discount_value}
                    onChange={(e) => setForm((p) => ({ ...p, discount_value: e.target.value }))}
                    placeholder={form.discount_type === 'PERCENT' ? 'VD: 10' : 'VD: 50000'}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Đơn tối thiểu (₫)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.min_order_amount}
                    onChange={(e) => setForm((p) => ({ ...p, min_order_amount: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Giảm tối đa (₫)
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    disabled={form.discount_type !== 'PERCENT'}
                    value={form.max_discount_amount}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, max_discount_amount: e.target.value }))
                    }
                    placeholder={form.discount_type === 'PERCENT' ? 'Không giới hạn' : '—'}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Giới hạn lượt dùng
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.usage_limit}
                    onChange={(e) => setForm((p) => ({ ...p, usage_limit: e.target.value }))}
                    placeholder="Không giới hạn"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bắt đầu hiệu lực (tùy chọn)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.starts_at}
                    onChange={(e) => setForm((p) => ({ ...p, starts_at: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hết hạn hiệu lực (tùy chọn)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.expires_at}
                    onChange={(e) => setForm((p) => ({ ...p, expires_at: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{editingVoucher ? 'Lưu thay đổi' : 'Tạo mã giảm giá'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        variant="danger"
        title={`Xóa mã giảm giá ${deleteTarget?.code || ''}?`}
        message="Mã giảm giá sẽ bị xóa khỏi hệ thống và khách hàng không thể tiếp tục áp dụng mã này cho đơn hàng mới."
        confirmText="Xóa mã giảm giá"
        cancelText="Giữ lại"
      />
    </div>
  );
}

export default StaffVouchersPage;
