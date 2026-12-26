import React, { useState } from 'react';
import { Loader2, UserCheck, X } from 'lucide-react';
import type { Profile } from '@/types';
import { cylinderError } from '@/lib/cylinder';
import { setCylinderBuyer } from '@/lib/cylinderService';
import { displayLoginId } from '@/lib/text';

interface CylinderBuyerModalProps {
  profiles: Profile[];
  buyerId: string | null;
  ownerId: string;
  onSaved: () => void;
  onClose: () => void;
}

export const CylinderBuyerModal: React.FC<CylinderBuyerModalProps> = ({
  profiles,
  buyerId,
  ownerId,
  onSaved,
  onClose,
}) => {
  const [selected, setSelected] = useState(buyerId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choices = profiles.filter((p) => p.id !== ownerId && (p.is_active || p.id === buyerId));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await setCylinderBuyer(selected || null);
      onSaved();
    } catch (err) {
      setError(cylinderError(err, 'Chưa lưu được người phụ trách.'));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cylinder-buyer-title"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-orange-50 flex items-center justify-between gap-4">
          <h3 id="cylinder-buyer-title" className="text-lg font-bold text-slate-900">
            Người phụ trách mua trục
          </h3>
          <button
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-orange-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-4 text-[14px] text-slate-700">
          <p>
            Chỉ bạn và người này xem được đơn trục in và file thiết kế. Khi đổi người, người cũ mất quyền xem ngay.
          </p>
          <select
            autoFocus
            aria-label="Chọn tài khoản phụ trách"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="w-full px-3 py-2 text-[14px] font-semibold border border-slate-300 rounded-xl bg-white"
          >
            <option value="">Chưa chỉ định ai</option>
            {choices.map((p) => {
              const id = displayLoginId(p.email, p.username);
              return (
                <option key={p.id} value={p.id}>
                  {p.full_name && p.full_name !== id ? `${p.full_name} (${id})` : id}
                  {p.is_active ? '' : ' - đã khóa'}
                </option>
              );
            })}
          </select>
          <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[13px]">
            Chưa có tài khoản? Vào <strong>Quản trị (Admin) → Tài khoản Nhân viên</strong> để tạo, chọn vai trò{' '}
            <strong>Nhân viên</strong> là đủ. Bạn nên tự đặt mật khẩu cho tài khoản này, vì ai biết mật khẩu thì cũng
            xem được đơn.
          </p>
          {error && (
            <p role="alert" className="text-[13px] text-red-700 font-semibold">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Đóng
            </button>
            <button
              onClick={save}
              disabled={saving || selected === (buyerId ?? '')}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
              Lưu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
