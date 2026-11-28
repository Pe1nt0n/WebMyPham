import { Component } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

/**
 * ErrorBoundary toàn cục bảo vệ ứng dụng khỏi màn hình trắng khi xảy ra lỗi runtime không mong muốn.
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra sự cố ngoài ý muốn trong quá trình hiển thị.',
    };
  }

  componentDidCatch(error, errorInfo) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[Lumière ErrorBoundary]', error, errorInfo);
    }
  }

  handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleGoHome = () => {
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FDFBF9] px-4 py-12 text-stone-800">
          <div className="w-full max-w-md rounded-3xl border border-stone-200/90 bg-white p-8 text-center shadow-xl shadow-stone-950/[0.05]">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
              <AlertTriangle className="h-7 w-7" />
            </div>

            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-lumiere-700">
              Lumière Beauté
            </p>
            <h1 className="mt-1.5 font-serif text-2xl font-bold text-stone-950">
              Đã xảy ra lỗi hiển thị
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-stone-600">
              Hệ thống vừa gặp sự cố tạm thời khi tải trang này. Quý khách vui lòng tải lại trang
              hoặc quay về trang chủ để tiếp tục trải nghiệm.
            </p>

            {this.state.errorMessage && (
              <p className="mt-4 rounded-xl border border-stone-200/80 bg-stone-50 px-3.5 py-2 text-xs text-stone-500 break-words">
                Chi tiết kỹ thuật: {this.state.errorMessage}
              </p>
            )}

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={this.handleReload}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-stone-950 px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-lumiere-800 transition-colors"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Tải lại trang</span>
              </button>

              <button
                type="button"
                onClick={this.handleGoHome}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-stone-300 bg-white px-6 py-3 text-xs sm:text-sm font-semibold text-stone-800 hover:border-stone-900 hover:bg-stone-50 transition-colors"
              >
                <Home className="h-4 w-4" />
                <span>Về trang chủ</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
