import React, { useState } from 'react';
import { Lock, User, Eye, EyeOff, ShieldCheck, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { clearOfflineSnapshot } from '@/lib/offlineCache';
import { loadSavedLoginId, saveLoginId } from '@/lib/savedLogin';
import { loginIdToEmail } from '@/lib/text';

interface LoginScreenProps {
  externalError?: string | null;
  onSuccess: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ externalError, onSuccess }) => {
  const [loginId, setLoginId] = useState(loadSavedLoginId);
  const [password, setPassword] = useState('');
  const [rememberId, setRememberId] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200/80">
        <div className="bg-gradient-to-r from-blue-800 to-indigo-700 px-8 py-7 text-white">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center font-bold text-xl tracking-tight border border-white/25">
              KT
            </div>
            <div>
              <h1 className="text-xl font-bold leading-tight">KHO GIÁ NGUYÊN LIỆU</h1>
              <p className="text-xs text-blue-100/90 mt-0.5">Công ty TNHH Khải Thừa Việt Nam</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          {displayError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{displayError}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              ID tài khoản (hoặc Email)
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus={!loginId}
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="VD: DAN_XNK"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Mật khẩu</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoFocus={Boolean(loginId)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberId}
                onChange={(e) => setRememberId(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-500 cursor-pointer"
              />
              <span>Nhớ ID đăng nhập trên máy này</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white font-semibold text-sm shadow-sm transition cursor-pointer"
          >
            {loading ? 'Đang đăng nhập...' : 'Đăng nhập hệ thống'}
          </button>

          <div className="pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Hệ thống nội bộ bảo mật — Tài khoản do Quản trị viên cấp phát.</span>
            </div>
            <div className="text-center text-[11px] text-slate-400 pt-1">
              Ý tưởng & Phát triển bởi <strong className="text-blue-800">Dan</strong> · Tạm biệt cảnh mở 15 file Excel 😉
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
