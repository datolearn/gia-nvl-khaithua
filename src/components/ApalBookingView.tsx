import React, { useState } from 'react';
import {
  Ship,
  ExternalLink,
  RefreshCw,
  Copy,
  Check,
  Loader2,
  WifiOff,
  Info,
} from 'lucide-react';

export const APAL_BOOKING_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSfuQCgpvcKbjdntemwdDp5BBMzaMj1eOAToHkwEEvqTqfmQ8w/viewform';

const APAL_BOOKING_EMBED_URL = `${APAL_BOOKING_URL}?embedded=true`;

interface ApalBookingViewProps {
  isOffline: boolean;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

export const ApalBookingView: React.FC<ApalBookingViewProps> = ({ isOffline, onToast }) => {
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const handleReload = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(APAL_BOOKING_URL);
      setCopied(true);
      onToast('Đã sao chép link Cổng Booking APAL');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Không thể sao chép vào clipboard', 'error');
    }
  };

  const handleOpenExternal = async () => {
    try {
      if ('__TAURI_INTERNALS__' in window) {
        const { open } = await import('@tauri-apps/plugin-shell');
        await open(APAL_BOOKING_URL);
      } else {
        window.open(APAL_BOOKING_URL, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(APAL_BOOKING_URL, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* Top Toolbar */}
      <div className="bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Ship className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 leading-tight">Cổng Booking APAL</h2>
            <p className="text-xs text-slate-500 truncate">
              Điền trực tiếp biểu mẫu đặt booking APAL ngay trong ứng dụng
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
            title="Tải lại biểu mẫu để tạo booking mới"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-600' : ''}`} />
            Tải lại form
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
            title="Sao chép đường link gốc"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? 'Đã chép' : 'Chép link'}
          </button>

          <button
            type="button"
            onClick={handleOpenExternal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            title="Mở biểu mẫu bằng trình duyệt Chrome / Edge ngoài máy"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Mở trình duyệt
          </button>
        </div>
      </div>

      {/* Subtle Helper Note */}
      <div className="bg-teal-50/80 border-b border-teal-200/80 px-5 py-1.5 text-[11.5px] text-teal-900 flex items-center gap-2 shrink-0">
        <Info className="w-3.5 h-3.5 text-teal-600 shrink-0" />
        <span>
          Nếu biểu mẫu yêu cầu đăng nhập tài khoản Google hoặc tải tệp đính kèm mà không hiển thị được ở đây, hãy bấm{' '}
          <button
            type="button"
            onClick={handleOpenExternal}
            className="font-bold underline hover:text-teal-700 cursor-pointer"
          >
            Mở trình duyệt
          </button>{' '}
          ở góc trên bên phải.
        </span>
      </div>

      {/* Embedded Form Container */}
      <div className="flex-1 min-h-0 relative bg-slate-100">
        {isOffline ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mb-3">
              <WifiOff className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-800">Đang ở chế độ Offline</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              Cổng Booking APAL cần kết nối Internet để tải và gửi biểu mẫu Google Forms. Hãy kết nối mạng rồi bấm{' '}
              <strong>Tải lại form</strong>.
            </p>
            <button
              type="button"
              onClick={handleReload}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử tải lại
            </button>
          </div>
        ) : (
          <>
            {loading && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-100/90 backdrop-blur-2xs">
                <Loader2 className="w-8 h-8 animate-spin text-teal-600 mb-2" />
                <div className="text-xs font-bold text-slate-700">Đang tải Cổng Booking APAL...</div>
              </div>
            )}
            <iframe
              key={reloadKey}
              src={APAL_BOOKING_EMBED_URL}
              title="Cổng Booking APAL"
              onLoad={() => setLoading(false)}
              className="w-full h-full border-0 bg-white"
              allow="clipboard-read; clipboard-write"
            />
          </>
        )}
      </div>
    </div>
  );
};
