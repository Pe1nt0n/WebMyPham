import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { getApiErrorMessage, publicApi } from '../../api/clients';
import { useToast } from '../../contexts/ToastContext';

export function ForgotPasswordPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(1); // 1: request code, 2: reset password
  const [identifier, setIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [devResetCode, setDevResetCode] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleRequestCode = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = identifier.trim();
    if (!trimmed) {
      setErrorMsg('Vui lòng nhập Email hoặc Tên đăng nhập tài khoản của bạn.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await publicApi.post('/auth/forgot-password', {
        identifier: trimmed,
      });

      const returnedDevCode = res.data?.data?.dev_reset_code || '';
      setDevResetCode(returnedDevCode);
      setInfoMessage(
        res.data?.message ||
          'Nếu tài khoản tồn tại, mã xác thực 6 chữ số đã được tạo và có hiệu lực trong 15 phút.'
      );
      setStep(2);
      toast.info('Đã tiếp nhận yêu cầu đặt lại mật khẩu.');
    } catch (err) {
      setErrorMsg(
        getApiErrorMessage(err, 'Không thể gửi yêu cầu khôi phục mật khẩu lúc này.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const codeTrimmed = resetCode.trim();
    if (!/^\d{6}$/.test(codeTrimmed)) {
      setErrorMsg('Mã xác thực phải gồm đúng 6 chữ số.');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await publicApi.post('/auth/reset-password', {
        identifier: identifier.trim(),
        reset_code: codeTrimmed,
        new_password: newPassword,
      });

      toast.success(
        res.data?.message ||
          'Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.'
      );
      navigate('/login', { replace: true });
    } catch (err) {
      setErrorMsg(
        getApiErrorMessage(
          err,
          'Không thể đặt lại mật khẩu. Vui lòng kiểm tra lại mã xác thực.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyDevCode = async () => {
    if (!devResetCode) return;
    try {
      await navigator.clipboard.writeText(devResetCode);
      toast.success('Đã sao chép mã xác thực.');
    } catch {
      setResetCode(devResetCode);
      toast.info('Đã điền mã xác thực vào ô nhập.');
    }
  };

  return (
    <div className="py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-xl overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-2xl shadow-stone-950/[0.06]">
        {/* Header Band */}
        <div className="bg-stone-950 px-7 sm:px-10 py-7 text-white">
          <div className="inline-flex items-center gap-2 rounded-full border border-champagne-300/30 bg-champagne-300/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-champagne-200">
            <KeyRound className="h-3.5 w-3.5 text-champagne-300" />
            <span>Khôi phục tài khoản</span>
          </div>
          <h1 className="mt-3 font-serif text-2xl sm:text-3xl font-bold text-white">
            Quên Mật Khẩu?
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-stone-300 leading-relaxed">
            {step === 1
              ? 'Nhập Email hoặc Tên đăng nhập đã đăng ký để nhận mã xác thực 6 chữ số đặt lại mật khẩu.'
              : 'Nhập mã xác thực 6 chữ số và thiết lập mật khẩu mới cho tài khoản Lumière Beauty Club.'}
          </p>

          {/* 2-Step Indicator */}
          <div className="mt-5 flex items-center gap-3 text-xs font-semibold">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                step === 1
                  ? 'bg-white text-stone-950'
                  : 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/30'
              }`}
            >
              {step === 2 ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span>1</span>}
              <span>Xác minh tài khoản</span>
            </span>
            <span className="h-px w-6 bg-white/25" />
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                step === 2
                  ? 'bg-white text-stone-950'
                  : 'bg-white/10 text-stone-400'
              }`}
            >
              <span>2</span>
              <span>Đặt mật khẩu mới</span>
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-7 sm:p-10">
          {errorMsg && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/90 p-3.5 text-xs sm:text-sm text-rose-700"
            >
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-medium">{errorMsg}</span>
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleRequestCode} className="space-y-5">
              <div>
                <label
                  htmlFor="forgot-identifier"
                  className="block text-xs font-bold uppercase tracking-wider text-stone-700 mb-2"
                >
                  Email hoặc Tên đăng nhập
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                  <input
                    id="forgot-identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="VD: khachhang01 hoặc email@domain.com"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50/50 pl-11 pr-4 py-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10 transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-stone-950 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-stone-950/20 hover:bg-lumiere-800 disabled:opacity-65 transition-all"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang tạo mã xác thực...</span>
                  </>
                ) : (
                  <>
                    <span>Gửi mã xác thực</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-5">
              {infoMessage && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs leading-relaxed text-emerald-900">
                  {infoMessage}
                </div>
              )}

              {/* Hộp hiển thị mã xác thực chế độ Dev / Demo */}
              {devResetCode && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                    <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>Mã xác thực (Chế độ Demo / Phát triển)</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-mono text-2xl font-extrabold tracking-[0.25em] text-stone-950">
                      {devResetCode}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setResetCode(devResetCode)}
                        className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 transition-colors"
                      >
                        Điền mã ngay
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyDevCode}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Sao chép</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-code"
                  className="block text-xs font-bold uppercase tracking-wider text-stone-700 mb-2"
                >
                  Mã xác thực (6 chữ số)
                </label>
                <input
                  id="reset-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => {
                    setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Nhập 6 chữ số xác thực..."
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50/50 px-4 py-3.5 font-mono text-base font-bold tracking-[0.2em] text-stone-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-bold uppercase tracking-wider text-stone-700 mb-2"
                >
                  Mật khẩu mới
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="Tối thiểu 6 ký tự..."
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50/50 pl-11 pr-11 py-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-400 hover:text-stone-700"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-bold uppercase tracking-wider text-stone-700 mb-2"
                >
                  Xác nhận mật khẩu mới
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                  <input
                    id="reset-confirm-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="Nhập lại mật khẩu mới..."
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50/50 pl-11 pr-4 py-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setStep(1);
                    setErrorMsg('');
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full border border-stone-200 bg-white px-5 py-3.5 text-xs font-bold text-stone-700 hover:border-stone-400"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Gửi lại mã</span>
                </button>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-stone-950 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-stone-950/20 hover:bg-lumiere-800 disabled:opacity-65 transition-all"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Đang cập nhật mật khẩu...</span>
                    </>
                  ) : (
                    <>
                      <span>Xác nhận đặt lại mật khẩu</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-5 text-xs">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-bold text-stone-700 hover:text-lumiere-700 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Quay lại đăng nhập</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 text-stone-400">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Bảo mật bởi Lumière Beauté</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ForgotPasswordPage;
