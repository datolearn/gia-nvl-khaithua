import React, { useEffect, useRef, useState } from 'react';
import { Award, Coffee, Heart, Sparkles, X, PartyPopper } from 'lucide-react';

const MORNING_WISHES = [
  '☀️ Sáng vui vẻ nhé! Hôm nay không cần lục 15 file Excel nữa — báo giá 3 giây, chốt đơn mỏi tay, lương thưởng về ầm ầm!',
  '☕ Chào buổi sáng! Chúc hôm nay gặp toàn khách dễ tính, hỏi giá là chốt, không mặc cả một xu nào!',
  '🌤️ Ngày mới năng lượng nhé! Mở app của Dan lên là thấy nhẹ cả đầu — chúc cả phòng hôm nay nổ đơn tưng bừng!',
];

const NOON_WISHES = [
  '🍱 Trưa rồi! Ăn ngon nghỉ kỹ lấy sức chiều chốt thêm vài cont hàng nữa nhé!',
  '🧋 Giữa ngày vui vẻ! Ai báo giá trúng đơn lớn nhớ tự giác đặt ly trà sữa cho Dan đó nha!',
];

const AFTERNOON_WISHES = [
  '🚀 Chào buổi chiều! Chúc báo giá mượt như nhung, khách gật đầu cái rụp, đúng giờ xách cặp đi về!',
  '✨ Chiều vui vẻ nhé! Đừng để deadline dí — tra giá 3 giây xong việc sớm còn rủ nhau uống trà sữa!',
];

const EVENING_WISHES = [
  '🌙 Giờ này vẫn mở app hả? Đỉnh quá! Xong nhanh còn về nghỉ ngơi kẻo người thương giận nhé!',
  '🌟 Chăm chỉ số 1 phòng luôn! Chúc xử lý gọn lẹ trong 1 nốt nhạc rồi tắt máy thư giãn nhé!',
];

const GOODBYE_WORK_WISHES = [
  '👋 Tạm biệt nhé! Chúc bạn làm việc vui vẻ, khách dễ thương như mới yêu, chốt đơn đều như vắt chanh!',
  '☕ Tắt app nghỉ mắt chút đi! Chúc phần còn lại của ngày thật suôn sẻ — nhớ kèo cà phê với Dan nha!',
  '✨ Xong việc rồi ha? Chúc cả ngày vui vẻ, không ai giục, không ai bắt sửa báo giá lại lần thứ 5!',
];

const GOODBYE_EVENING_WISHES = [
  '🎉 Hết giờ rồi, đóng máy đi về thôi! Chúc buổi tối ăn ngon ngủ kỹ, tạm quên hết bảng giá đi nhé!',
  '🛵 Tạm biệt nhé! Về nhà an toàn, tối thật vui vẻ — mai mở app lên lại cùng Dan chốt đơn tiếp!',
];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function getWelcomeWish(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return pickRandom(MORNING_WISHES);
  if (hour >= 11 && hour < 14) return pickRandom(NOON_WISHES);
  if (hour >= 14 && hour < 18) return pickRandom(AFTERNOON_WISHES);
  return pickRandom(EVENING_WISHES);
}

export function getGoodbyeWish(): string {
  const hour = new Date().getHours();
  if (hour >= 17 || hour < 5) return pickRandom(GOODBYE_EVENING_WISHES);
  return pickRandom(GOODBYE_WORK_WISHES);
}

// ============================================================================
// 1. Startup Welcome Toast (auto-dismisses smoothly, non-blocking)
// ============================================================================
interface WelcomeToastProps {
  message: string;
  userName?: string;
  onClose: () => void;
}

export const WelcomeToast: React.FC<WelcomeToastProps> = ({ message, userName, onClose }) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Run once: re-renders of the app must not restart the countdown
  useEffect(() => {
    const t = setTimeout(() => onCloseRef.current(), 5000);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="max-w-md">
      <div className="rounded-2xl bg-gradient-to-r from-[#1F3864] via-blue-900 to-indigo-900 text-white shadow-2xl border border-blue-400/30 p-4 flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0 mt-0.5">
          <Sparkles className="w-5 h-5 text-amber-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <span>Xin chào{userName ? `, ${userName}` : ''}!</span>
          </div>
          <p className="text-[13.5px] font-medium leading-snug text-white mt-1">{message}</p>
          <div className="text-[11px] text-blue-200/80 mt-1.5 flex items-center gap-1">
            <Coffee className="w-3 h-3 text-amber-300" />
            <span>Lời chúc từ tác giả <strong>Dan</strong></span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          title="Đóng lời chúc"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Goodbye Overlay when closing the desktop window
// ============================================================================
interface GoodbyeOverlayProps {
  message: string;
  onCloseNow: () => void;
}

export const GoodbyeOverlay: React.FC<GoodbyeOverlayProps> = ({ message, onCloseNow }) => {
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    const start = Date.now();
    const duration = 1600;
    const timer = setInterval(() => {
      const pct = Math.max(0, 100 - ((Date.now() - start) / duration) * 100);
      setProgress(pct);
    }, 40);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200 text-center">
        <div className="bg-gradient-to-r from-[#1F3864] via-blue-800 to-indigo-700 px-6 py-5 text-white">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-2.5">
            <Heart className="w-6 h-6 text-amber-300 fill-amber-300" />
          </div>
          <h3 className="text-lg font-bold">Tạm biệt & Hẹn gặp lại!</h3>
          <p className="text-xs text-blue-100 mt-0.5">KHO GIÁ NGUYÊN LIỆU — Công ty TNHH Khải Thừa Việt Nam</p>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-[15px] font-bold text-slate-800 leading-relaxed">{message}</p>

          <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900">
            Ý tưởng & Phát triển bởi <strong>Dan</strong> · Nhớ mời tác giả ly cà phê khi chốt đơn lớn nhé ☕
          </div>

          <div className="space-y-2 pt-1">
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-75 rounded-full"
                style={{ width: `${progress}%` }}
              />
            </div>
            <button
              type="button"
              onClick={onCloseNow}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
            >
              Đóng ngay lập tức
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. About & Copyright Modal (plus Easter Egg mode when clicking version 5x!)
// ============================================================================
interface AboutAuthorModalProps {
  version: string;
  easterEgg?: boolean;
  onClose: () => void;
}

export const AboutAuthorModal: React.FC<AboutAuthorModalProps> = ({
  version,
  easterEgg = false,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-6 py-5 text-white flex items-start justify-between gap-3 ${
            easterEgg
              ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500'
              : 'bg-gradient-to-r from-[#1F3864] via-blue-800 to-indigo-800'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
              {easterEgg ? <PartyPopper className="w-6 h-6 text-white" /> : <Award className="w-6 h-6 text-amber-300" />}
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">
                {easterEgg ? '🎉 Phát hiện đồng nghiệp tò mò!' : 'Bản quyền & Tác giả phần mềm'}
              </h3>
              <p className="text-xs text-white/85 mt-0.5">
                KHO GIÁ NGUYÊN LIỆU · {version}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-sm text-slate-700">
          {easterEgg && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold leading-relaxed">
              🎊 Chúc mừng bạn đã bấm trúng bí mật ẩn! Phần mềm này do <strong>Dan</strong> tự lên ý tưởng và xây dựng cho cả phòng đỡ phải mở 15 file Excel mỗi ngày — nhớ mời tác giả ly cà phê nhé! ☕
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 divide-y divide-slate-200/70 text-xs">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Ý tưởng & Phát triển</span>
              <span className="font-bold text-[#1F3864] text-sm">Dan</span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Đơn vị sử dụng</span>
              <span className="font-semibold text-slate-800">Công ty TNHH Khải Thừa Việt Nam</span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium">Phiên bản</span>
              <span className="font-mono font-bold text-blue-700">{version}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200/80 text-xs text-blue-950 space-y-1.5 leading-relaxed">
            <div className="font-bold flex items-center gap-1.5 text-blue-900">
              <Coffee className="w-3.5 h-3.5 text-amber-600" />
              Giấy phép sử dụng nội bộ:
            </div>
            <p>
              • Miễn phí 100% cho toàn thể anh chị em phòng XNK Khải Thừa.
            </p>
            <p>
              • <strong>Phí bản quyền tự nguyện:</strong> 1 ly cà phê hoặc trà sữa khi báo giá trúng đơn lớn ☕🧋
            </p>
            <p className="italic text-blue-800/90">
              • Điều khoản vui: Nghiêm cấm dùng chùa mà không khen đẹp! 😄
            </p>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#1F3864] hover:bg-blue-900 text-white text-xs font-bold transition cursor-pointer"
            >
              Đã rõ, cảm ơn tác giả!
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
