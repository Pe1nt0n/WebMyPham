import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  FolderTree,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { isCanceledRequest, staffApi } from '../../api/clients';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { useToast } from '../../contexts/ToastContext';
import { getApiErrorMessage } from '../../utils/format';
import { useModalDialog } from '../../utils/useModalDialog';

function TaxonomyFormModal({ isOpen, onClose, type, item, onSaved }) {
  const toast = useToast();
  const isBrand = type === 'brands';
  const isEditing = Boolean(item?.id);

  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (item) {
      setName(item.name || '');
      setOrigin(item.origin || '');
      setDescription(item.description || '');
    } else {
      setName('');
      setOrigin('');
      setDescription('');
    }
  }, [isOpen, item]);

  useModalDialog({ isOpen, onClose, disabled: submitting });

  if (!isOpen) return null;

  const entityLabel = isBrand ? 'thương hiệu' : 'danh mục';
  const endpoint = isBrand ? '/staff/brands' : '/staff/categories';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg(`Vui lòng nhập tên ${entityLabel}.`);
      return;
    }

    const payload = {
      name: trimmedName,
      description: description.trim() || null,
    };
    if (isBrand) {
      payload.origin = origin.trim() || null;
    }

    try {
      setSubmitting(true);
      const res = isEditing
        ? await staffApi.put(`${endpoint}/${item.id}`, payload)
        : await staffApi.post(endpoint, payload);

      toast.success(
        res.data?.message ||
          (isEditing
            ? `Đã cập nhật ${entityLabel} thành công.`
            : `Đã thêm ${entityLabel} mới thành công.`)
      );
      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      const msg = getApiErrorMessage(err, `Không thể lưu ${entityLabel}.`);
      setErrorMsg(msg);
      if (err?.response?.status === 409) {
        toast.warning(msg);
      } else {
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9980] flex items-center justify-center p-4 no-print print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="taxonomy-form-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />

      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl animate-modal-in">
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              {isBrand ? <Award className="h-5 w-5" /> : <FolderTree className="h-5 w-5" />}
            </div>
            <div>
              <h3 id="taxonomy-form-title" className="text-base font-bold text-slate-900">
                {isEditing
                  ? `Cập nhật ${entityLabel} #${item.id}`
                  : `Thêm ${entityLabel} mới`}
              </h3>
              <p className="text-xs text-slate-500">
                {isBrand
                  ? 'Quản lý tên thương hiệu, xuất xứ và mô tả hiển thị trên cửa hàng'
                  : 'Quản lý tên nhóm danh mục mỹ phẩm và mô tả phân loại'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {errorMsg}
            </div>
          )}

          <div>
            <label
              htmlFor="taxonomy-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Tên {entityLabel} <span className="text-rose-500">*</span>
            </label>
            <input
              id="taxonomy-name"
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={
                isBrand ? 'VD: La Roche-Posay, Cocoon, 3CE...' : 'VD: Chăm sóc da, Trang điểm...'
              }
              className="w-full rounded-xl border border-slate-200/90 px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          {isBrand && (
            <div>
              <label
                htmlFor="taxonomy-origin"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Xuất xứ / Quốc gia
              </label>
              <input
                id="taxonomy-origin"
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="VD: Pháp, Hàn Quốc, Việt Nam, Mỹ..."
                className="w-full rounded-xl border border-slate-200/90 px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="taxonomy-desc"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Mô tả chi tiết
            </label>
            <textarea
              id="taxonomy-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={`Mô tả ngắn gọn về ${entityLabel}...`}
              className="w-full rounded-xl border border-slate-200/90 px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-slate-200/90 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 transition-colors"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{isEditing ? 'Lưu thay đổi' : 'Tạo mới'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function StaffCatalogMetaPage() {
  const toast = useToast();

  const [activeTab, setActiveTab] = useState('categories'); // 'categories' | 'brands'
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  const [deletingItem, setDeletingItem] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchAllMeta = useCallback(
    async (options = {}) => {
      const signal = options?.signal;
      try {
        setLoading(true);
        const [catRes, brandRes] = await Promise.all([
          staffApi.get('/staff/categories', { signal }),
          staffApi.get('/staff/brands', { signal }),
        ]);
        setCategories(Array.isArray(catRes.data?.data) ? catRes.data.data : []);
        setBrands(Array.isArray(brandRes.data?.data) ? brandRes.data.data : []);
      } catch (err) {
        if (isCanceledRequest(err)) return;
        toast.error(
          getApiErrorMessage(err, 'Không thể tải danh sách danh mục và thương hiệu.')
        );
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
    fetchAllMeta({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchAllMeta]);

  const isBrandTab = activeTab === 'brands';
  const currentList = isBrandTab ? brands : categories;

  const filteredList = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    if (!kw) return currentList;
    return currentList.filter((item) => {
      const nameMatch = String(item.name || '').toLowerCase().includes(kw);
      const descMatch = String(item.description || '').toLowerCase().includes(kw);
      const originMatch = isBrandTab
        ? String(item.origin || '').toLowerCase().includes(kw)
        : false;
      return nameMatch || descMatch || originMatch;
    });
  }, [currentList, searchTerm, isBrandTab]);

  const handleOpenCreate = () => {
    setEditingItem(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
    setFormOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    const endpoint = isBrandTab ? '/staff/brands' : '/staff/categories';
    const label = isBrandTab ? 'thương hiệu' : 'danh mục';
    try {
      setDeleting(true);
      const res = await staffApi.delete(`${endpoint}/${deletingItem.id}`);
      toast.success(res.data?.message || `Đã xóa ${label} "${deletingItem.name}".`);
      setDeletingItem(null);
      await fetchAllMeta();
    } catch (err) {
      const msg = getApiErrorMessage(err, `Không thể xóa ${label} này.`);
      if (err?.response?.status === 409) {
        toast.warning(msg, { title: 'Không thể xóa do có sản phẩm liên kết' });
      } else {
        toast.error(msg);
      }
    } finally {
      setDeleting(false);
    }
  };

  const deletingLinkedCount = Number(deletingItem?.product_count || 0);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Tabs */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Quản trị Danh mục Mỹ phẩm &amp; Thương hiệu Chính hãng
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tạo mới, chỉnh sửa và quản lý cấu trúc phân loại sản phẩm hiển thị trên Cửa hàng
              trực tuyến
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => fetchAllMeta()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>{isBrandTab ? 'Thêm thương hiệu' : 'Thêm danh mục'}</span>
            </button>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="inline-flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 self-start">
            <button
              type="button"
              onClick={() => {
                setActiveTab('categories');
                setSearchTerm('');
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
                activeTab === 'categories'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderTree className="h-4 w-4" />
              <span>Danh mục ({categories.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('brands');
                setSearchTerm('');
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
                activeTab === 'brands'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award className="h-4 w-4" />
              <span>Thương hiệu ({brands.length})</span>
            </button>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                isBrandTab
                  ? 'Tìm tên thương hiệu, xuất xứ...'
                  : 'Tìm tên danh mục, mô tả...'
              }
              className="w-full rounded-xl border border-slate-200/90 bg-slate-50/50 pl-10 pr-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>
      </section>

      {/* Data Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-700" />
            <span className="text-sm font-medium">
              Đang tải dữ liệu {isBrandTab ? 'thương hiệu' : 'danh mục'}...
            </span>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            {isBrandTab ? (
              <Award className="h-11 w-11 text-slate-300 mb-3" />
            ) : (
              <FolderTree className="h-11 w-11 text-slate-300 mb-3" />
            )}
            <p className="text-sm sm:text-base font-bold text-slate-800">
              Không tìm thấy {isBrandTab ? 'thương hiệu' : 'danh mục'} phù hợp
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Thử từ khóa khác hoặc bấm nút &ldquo;
              {isBrandTab ? 'Thêm thương hiệu' : 'Thêm danh mục'}&rdquo; để tạo mới.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3.5 w-20">Mã</th>
                  <th className="px-4 py-3.5">
                    {isBrandTab ? 'Tên thương hiệu' : 'Tên danh mục'}
                  </th>
                  {isBrandTab && <th className="px-4 py-3.5">Xuất xứ</th>}
                  <th className="px-4 py-3.5">Mô tả</th>
                  <th className="px-4 py-3.5 text-center">Số sản phẩm</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredList.map((item) => {
                  const productCount = Number(item.product_count || 0);
                  const hasProducts = productCount > 0;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-4 py-3.5 font-mono text-xs font-bold text-slate-500 tabular-nums">
                        #{item.id}
                      </td>

                      <td className="px-4 py-3.5 font-semibold text-slate-900">
                        {item.name}
                      </td>

                      {isBrandTab && (
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {item.origin ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                              <Globe className="h-3 w-3 text-slate-400" />
                              {item.origin}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      )}

                      <td className="px-4 py-3.5 text-xs text-slate-600 max-w-md">
                        <p className="line-clamp-2">{item.description || '—'}</p>
                      </td>

                      <td className="px-4 py-3.5 text-center whitespace-nowrap tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            hasProducts
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {productCount} sản phẩm
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Sửa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            title={
                              hasProducts
                                ? `Đang có ${productCount} sản phẩm liên kết — không thể xóa`
                                : `Xóa ${isBrandTab ? 'thương hiệu' : 'danh mục'} này`
                            }
                            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                              hasProducts
                                ? 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                                : 'border-rose-200/80 bg-white text-rose-600 hover:bg-rose-50'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Xóa</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Tạo mới / Chỉnh sửa */}
      <TaxonomyFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        type={activeTab}
        item={editingItem}
        onSaved={fetchAllMeta}
      />

      {/* Modal Xác nhận Xóa */}
      <ConfirmModal
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        confirmDisabled={deletingLinkedCount > 0}
        variant={deletingLinkedCount > 0 ? 'warning' : 'danger'}
        title={`Xóa ${isBrandTab ? 'thương hiệu' : 'danh mục'} "${deletingItem?.name || ''}"?`}
        message={
          deletingLinkedCount > 0
            ? `Không thể xóa vì đang có ${deletingLinkedCount} sản phẩm thuộc ${
                isBrandTab ? 'thương hiệu' : 'danh mục'
              } này.`
            : 'Thao tác này sẽ xóa vĩnh viễn bản ghi khỏi hệ thống và không thể hoàn tác.'
        }
        confirmText="Xác nhận xóa"
        cancelText="Đóng"
      >
        {deletingLinkedCount > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <span>
              Vui lòng chuyển toàn bộ <strong>{deletingLinkedCount} sản phẩm</strong> liên kết sang{' '}
              {isBrandTab ? 'thương hiệu' : 'danh mục'} khác tại mục{' '}
              <strong>Danh mục &amp; Kho hàng</strong> trước khi xóa.
            </span>
          </div>
        )}
      </ConfirmModal>
    </div>
  );
}

export default StaffCatalogMetaPage;
