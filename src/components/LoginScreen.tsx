import React, { useState } from 'react';
import { Lock, User, Eye, EyeOff, ShieldCheck, AlertCircle, AlertTriangle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { clearOfflineSnapshot } from '@/lib/offlineCache';
import { loadSavedLoginId, saveLoginId } from '@/lib/savedLogin';
import { loginIdToEmail } from '@/lib/text';

interface LoginScreenProps {
  version?: string;
  externalError?: string | null;
  onSuccess: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ version, externalError, onSuccess }) => {
  const [loginId, setLoginId] = useState(loadSavedLoginId);
  const [password, setPassword] = useState('');
  const [rememberId, setRememberId] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: loginIdToEmail(loginId),
        password,
      });
      if (signInError) {
        if (signInError.message.toLowerCase().includes('banned')) {
          await clearOfflineSnapshot();
          setError('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ Quản trị viên công ty.');
        } else if (signInError.message.toLowerCase().includes('invalid login')) {
          setError('ID đăng nhập hoặc mật khẩu không chính xác.');
        } else {
          setError(signInError.message);
        }
        return;
      }

      saveLoginId(rememberId ? loginId.trim() : '');
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kết nối máy chủ. Kiểm tra kết nối mạng.');
    } finally {
      setLoading(false);
    }
  };

  const displayError = error || externalError;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0B192C] via-[#13294B] to-[#0B192C] p-6">
      <div className="w-full max-w-[440px] bg-white rounded-2xl shadow-2xl shadow-slate-950/50 overflow-hidden border border-white/15">
        <div className="bg-gradient-to-r from-[#0F213B] via-[#173359] to-[#1D4ED8] px-7 py-6 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-xs flex items-center justify-center font-extrabold text-lg tracking-tight border border-white/25 shrink-0 shadow-xs">
                KT
              </div>
              <div className="min-w-0">
                <h1 className="text-[18px] font-bold leading-snug tracking-tight">KHO GIÁ NGUYÊN LIỆU</h1>
                <p className="text-xs text-blue-100/90 mt-0.5">Công ty TNHH Khải Thừa Việt Nam</p>
              </div>
            </div>
            {version && (
              <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 text-[11px] font-semibold text-blue-50 shrink-0 font-mono">
                {version}
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-7 space-y-5">
          {displayError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{displayError}</span>
            </div>
          )}

          <div>
            <label htmlFor="login-id-input" className="block text-sm font-semibold text-slate-700 mb-1.5">
              ID tài khoản (hoặc Email)
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-id-input"
                type="text"
                required
                autoFocus={!loginId}
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="VD: DAN_XNK"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50/70 focus:bg-white rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password-input" className="block text-sm font-semibold text-slate-700 mb-1.5">
              Mật khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password-input"
                type={showPassword ? 'text' : 'password'}
                required
                autoFocus={Boolean(loginId)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handlePasswordKeyEvent}
                onKeyUp={handlePasswordKeyEvent}
                onBlur={() => setCapsLockOn(false)}
                placeholder="Nhập mật khẩu"
                className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50/70 focus:bg-white rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {capsLockOn && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Phím Caps Lock đang bật — chú ý chữ hoa/thường.</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberId}
                onChange={(e) => setRememberId(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
              />
              <span>Nhớ ID đăng nhập trên máy này</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white font-semibold text-sm shadow-sm inline-flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{loading ? 'Đang đăng nhập...' : 'Đăng nhập hệ thống'}</span>
          </button>

          <div className="pt-3.5 border-t border-slate-100 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Hệ thống nội bộ bảo mật — Tài khoản do Quản trị viên cấp phát.</span>
            </div>
            <div className="text-center text-[11.5px] text-slate-400 pt-0.5">
              Phát triển bởi <strong className="text-slate-600">Dan</strong> · Tra cứu &amp; tính giá nhanh không cần lọc Excel
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
