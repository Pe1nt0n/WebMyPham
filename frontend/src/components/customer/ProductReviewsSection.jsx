import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Send,
  Star,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  customerApi,
  getApiErrorMessage,
  isCanceledRequest,
  publicApi,
} from '../../api/clients';
import { useCustomerAuth } from '../../contexts/PortalAuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatDateTime } from '../../utils/format';

const EMPTY_SUMMARY = {
  avg_rating: 0,
  review_count: 0,
  breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
};

/**
 * Khối Đánh giá từ khách hàng (tổng quan điểm sao, phân bố 5->1 sao, form gửi đánh giá & danh sách nhận xét).
 * @param {{ productId: number | string, onSummaryChange?: (summary: object) => void }} props
 */
export function ProductReviewsSection({ productId, onSummaryChange }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user } = useCustomerAuth();
  const toast = useToast();

  const [reviews, setReviews] = useState([]);
  const [reviewSummary, setReviewSummary] = useState(EMPTY_SUMMARY);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const reviewRefreshControllerRef = useRef(null);
  const onSummaryChangeRef = useRef(onSummaryChange);

  useEffect(() => {
    onSummaryChangeRef.current = onSummaryChange;
  }, [onSummaryChange]);

  useEffect(() => {
    return () => {
      reviewRefreshControllerRef.current?.abort();
    };
  }, []);

  const fetchReviews = useCallback(async (targetProductId, signal) => {
    if (!targetProductId) return;
    setReviewsLoading(true);
    try {
      const res = await publicApi.get(`/products/${targetProductId}/reviews`, { signal });
      const payload = res.data?.data || res.data || {};
      const list = Array.isArray(payload.reviews) ? payload.reviews : [];
      const summary = payload.summary || {};
      const nextSummary = {
        avg_rating: Number(summary.avg_rating ?? 0),
        review_count: Number(summary.review_count ?? list.length),
        breakdown: summary.breakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
      };
      setReviews(list);
      setReviewSummary(nextSummary);
      onSummaryChangeRef.current?.(nextSummary);
    } catch (err) {
      if (!isCanceledRequest(err)) {
        setReviews([]);
      }
    } finally {
      if (!signal?.aborted) {
        setReviewsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!productId) return undefined;
    const controller = new AbortController();
    setReviews([]);
    setReviewSummary(EMPTY_SUMMARY);
    setHoverRating(0);
    setReviewError('');
    setReviewComment('');
    setReviewRating(5);

    fetchReviews(productId, controller.signal);
    return () => controller.abort();
  }, [productId, fetchReviews]);

  const handleSubmitReview = async (event) => {
    event.preventDefault();
    if (!productId) return;

    if (!isAuthenticated) {
      toast.info('Vui lòng đăng nhập tài khoản khách hàng để gửi đánh giá sản phẩm.');
      navigate('/login', { state: { from: location } });
      return;
    }

    setSubmittingReview(true);
    setReviewError('');
    try {
      const res = await customerApi.post(`/products/${productId}/reviews`, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      const updatedSummary = res.data?.data?.summary;
      if (updatedSummary) {
        const nextSummary = {
          avg_rating: Number(updatedSummary.avg_rating ?? 0),
          review_count: Number(updatedSummary.review_count ?? 0),
          breakdown: updatedSummary.breakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        };
        setReviewSummary(nextSummary);
        onSummaryChangeRef.current?.(nextSummary);
      }
      reviewRefreshControllerRef.current?.abort();
      const refreshController = new AbortController();
      reviewRefreshControllerRef.current = refreshController;
      await fetchReviews(productId, refreshController.signal);
      setReviewComment('');
      toast.success('Cảm ơn quý khách đã gửi đánh giá sản phẩm!', {
        title: 'Đánh giá thành công',
      });
    } catch (err) {
      const msg = getApiErrorMessage(
        err,
        'Không thể gửi đánh giá sản phẩm. Vui lòng thử lại sau.'
      );
      setReviewError(msg);
      toast.warning(msg, { title: 'Không thể gửi đánh giá' });
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <section
      id="customer-reviews"
      className="mt-14 overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-sm"
    >
      <div className="border-b border-stone-200/80 bg-[#FAF8F5] px-6 py-5 sm:px-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-lumiere-700">
            Verified Reviews
          </span>
          <h2 className="mt-1 font-serif text-xl sm:text-2xl font-bold text-stone-950">
            Đánh giá từ khách hàng
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          <BadgeCheck className="h-3.5 w-3.5" />
          <span>100% Đánh giá từ khách đã nhận hàng</span>
        </span>
      </div>

      <div className="p-6 sm:p-8 lg:p-10 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Cột trái: Điểm trung bình & Phân bố 5 -> 1 sao */}
          <div className="lg:col-span-5 rounded-2xl border border-stone-200/80 bg-[#FAF8F5]/70 p-6 space-y-5">
            <div className="flex items-center gap-5">
              <div className="text-center">
                <p className="text-4xl font-extrabold tracking-tight text-stone-950">
                  {reviewSummary.review_count > 0
                    ? Number(reviewSummary.avg_rating || 0).toFixed(1)
                    : '0.0'}
                </p>
                <div className="mt-1.5 flex items-center justify-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`h-4 w-4 ${
                        reviewSummary.review_count > 0 &&
                        star <= Math.round(reviewSummary.avg_rating || 0)
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-stone-300'
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-1 text-xs font-medium text-stone-500">
                  {reviewSummary.review_count > 0
                    ? `${reviewSummary.review_count} đánh giá`
                    : 'Chưa có đánh giá'}
                </p>
              </div>

              <div className="flex-1 space-y-2 border-l border-stone-200/80 pl-5">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = Number(reviewSummary.breakdown?.[star] || 0);
                  const pct =
                    reviewSummary.review_count > 0
                      ? Math.round((count / reviewSummary.review_count) * 100)
                      : 0;
                  return (
                    <div key={star} className="flex items-center gap-2.5 text-xs">
                      <span className="w-8 font-semibold text-stone-700 flex items-center gap-0.5">
                        <span>{star}</span>
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      </span>
                      <div className="flex-1 h-2 overflow-hidden rounded-full bg-stone-200/80">
                        <div
                          className="h-full rounded-full bg-amber-400 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-7 text-right font-medium text-stone-500 tabular-nums">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Cột phải: Form Viết đánh giá */}
          <div className="lg:col-span-7 rounded-2xl border border-stone-200/80 bg-white p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="font-serif text-lg font-bold text-stone-950 flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-lumiere-700" />
                <span>Viết đánh giá của bạn</span>
              </h3>
              {isAuthenticated && user?.full_name && (
                <span className="text-xs text-stone-500">
                  Đánh giá với tư cách <strong className="text-stone-800">{user.full_name}</strong>
                </span>
              )}
            </div>

            {!isAuthenticated ? (
              <div className="rounded-xl border border-stone-200/80 bg-[#FAF8F5] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="text-xs sm:text-sm text-stone-600">
                  <p className="font-semibold text-stone-900">
                    Đăng nhập để chia sẻ cảm nhận về sản phẩm
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Chỉ khách hàng đã mua và nhận hàng thành công mới có thể đánh giá sản phẩm.
                  </p>
                </div>
                <Link
                  to="/login"
                  state={{ from: location }}
                  className="inline-flex items-center justify-center rounded-full bg-stone-950 px-5 py-2.5 text-xs font-bold text-white hover:bg-lumiere-800 transition-colors shrink-0"
                >
                  Đăng nhập ngay
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-stone-500 mb-2">
                    Mức độ hài lòng
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= (hoverRating || reviewRating);
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          aria-label={`Chọn ${star} sao`}
                          className="p-1 transition-transform hover:scale-110 focus:outline-none"
                        >
                          <Star
                            className={`h-7 w-7 transition-colors ${
                              active
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-stone-300 hover:text-amber-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 text-xs font-semibold text-stone-700">
                      {reviewRating === 5
                        ? 'Tuyệt vời'
                        : reviewRating === 4
                          ? 'Rất hài lòng'
                          : reviewRating === 3
                            ? 'Bình thường'
                            : reviewRating === 2
                              ? 'Chưa hài lòng'
                              : 'Không hài lòng'}
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="review-comment"
                    className="block text-xs font-bold uppercase tracking-wider text-stone-500 mb-1.5"
                  >
                    Nhận xét chi tiết (tùy chọn)
                  </label>
                  <textarea
                    id="review-comment"
                    rows={3}
                    maxLength={1000}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Chia sẻ trải nghiệm về chất kem, độ thẩm thấu, mùi hương hoặc hiệu quả trên làn da của bạn..."
                    className="w-full rounded-xl border border-stone-200 bg-[#FAF8F5]/60 px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
                  />
                </div>

                {reviewError && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{reviewError}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-stone-400">
                    {reviewComment.length}/1000 ký tự
                  </span>
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="inline-flex items-center gap-2 rounded-full bg-stone-950 px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-lumiere-800 disabled:opacity-60 transition-colors"
                  >
                    {submittingReview ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{submittingReview ? 'Đang gửi...' : 'Gửi đánh giá'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Danh sách đánh giá đã xác thực */}
        <div className="border-t border-stone-200/80 pt-6">
          {reviewsLoading ? (
            <div className="flex items-center justify-center py-8 text-sm text-stone-500 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-lumiere-700" />
              <span>Đang tải đánh giá khách hàng...</span>
            </div>
          ) : reviews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF8F5]/60 py-10 px-6 text-center">
              <Star className="mx-auto h-8 w-8 text-stone-300 mb-2" />
              <p className="text-sm font-semibold text-stone-700">
                Chưa có đánh giá nào cho sản phẩm này
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Hãy là khách hàng đầu tiên chia sẻ cảm nhận sau khi nhận hàng thành công!
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {reviews.map((rev) => (
                <article key={rev.id} className="py-5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">
                        {String(rev.user_name || 'KH').trim().charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-stone-900">
                            {rev.user_name || 'Khách hàng Lumière'}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Đã mua hàng</span>
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`h-3.5 w-3.5 ${
                                star <= Number(rev.rating)
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-stone-200'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <span className="text-xs text-stone-400">
                      {formatDateTime(rev.created_at)}
                    </span>
                  </div>

                  {rev.comment && (
                    <p className="mt-3 pl-12 text-sm leading-relaxed text-stone-700 whitespace-pre-line">
                      {rev.comment}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default ProductReviewsSection;
