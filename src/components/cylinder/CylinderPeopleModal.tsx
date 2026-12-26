import React, { useMemo, useState } from 'react';
import { Loader2, Search, UserCheck, X } from 'lucide-react';
import type { CylinderOrder, Profile } from '@/types';
import { cylinderError, isOpenOrder } from '@/lib/cylinder';
import { changeCylinderSenders, setCylinderBuyer, type CylinderPeople } from '@/lib/cylinderService';
import { displayLoginId, removeVietnameseTones } from '@/lib/text';

interface CylinderPeopleModalProps {
  people: CylinderPeople;
  ownerId: string;
  orders: CylinderOrder[];
  onSaved: () => void;
  onClose: () => void;
}

function accountLabel(p: Profile): string {
  const id = displayLoginId(p.email, p.username);
  return p.full_name && p.full_name !== id ? `${p.full_name} (${id})` : id;
}

export const CylinderPeopleModal: React.FC<CylinderPeopleModalProps> = ({
  people,
  ownerId,
  orders,
  onSaved,
  onClose,
}) => {
  const [buyerId, setBuyerId] = useState(people.buyerId ?? '');
  const [senders, setSenders] = useState(() => new Set(people.senderIds));
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buyerChoices = people.profiles.filter((p) => p.id !== ownerId && (p.is_active || p.id === people.buyerId));
  const candidates = people.profiles.filter(
    (p) => p.id !== ownerId && p.id !== buyerId && (p.is_active || people.senderIds.includes(p.id))
  );
  const shown = candidates.filter((p) =>
    removeVietnameseTones(`${accountLabel(p)} ${p.department}`).includes(removeVietnameseTones(query))
  );
  const allShownPicked = shown.length > 0 && shown.every((p) => senders.has(p.id));

  const counts = useMemo(() => {
    const map = new Map<string, { total: number; open: number }>();
    for (const o of orders) {
      const c = map.get(o.created_by) ?? { total: 0, open: 0 };
      c.total++;
      if (isOpenOrder(o)) c.open++;
      map.set(o.created_by, c);
    }
    return map;
  }, [orders]);

  // The buyer already sees every order, so they are never kept as a sender too
  const picked = candidates.filter((p) => senders.has(p.id)).map((p) => p.id);
  const add = picked.filter((id) => !people.senderIds.includes(id));
  const remove = people.senderIds.filter((id) => !picked.includes(id));
  const buyerChanged = buyerId !== (people.buyerId ?? '');
  const changed = buyerChanged || add.length > 0 || remove.length > 0;

  const toggle = (ids: string[], on: boolean) =>
    setSenders((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (buyerChanged) await setCylinderBuyer(buyerId || null);
      await changeCylinderSenders(add, remove);
      onSaved();
    } catch (err) {
      setError(cylinderError(err, 'Chưa lưu được hết thay đổi.'));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cylinder-people-title"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-orange-50 flex items-center justify-between gap-4 shrink-0">
          <h3 id="cylinder-people-title" className="text-lg font-bold text-slate-900">
            Ai được dùng Đặt trục in
          </h3>
          <button
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-orange-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5 text-[14px] text-slate-700">
          <section className="space-y-2">
            <h4 className="text-[15px] font-bold text-slate-900">Người phụ trách mua trục</h4>
            <p className="text-[13px]">Xem được mọi đơn và file thiết kế. Khi đổi người, người cũ mất quyền xem ngay.</p>
            <select
              autoFocus
              aria-label="Chọn tài khoản phụ trách"
              value={buyerId}
              onChange={(e) => setBuyerId(e.target.value)}
              className="w-full px-3 py-2 text-[14px] font-semibold border border-slate-300 rounded-xl bg-white"
            >
              <option value="">Chưa chỉ định ai</option>
              {buyerChoices.map((p) => (
                <option key={p.id} value={p.id}>
                  {accountLabel(p)}
                  {p.is_active ? '' : ' - đã khóa'}
                </option>
              ))}
            </select>
            <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[13px]">
              Chưa có tài khoản? Vào <strong>Quản trị (Admin) → Tài khoản Nhân viên</strong> để tạo, chọn vai trò{' '}
              <strong>Nhân viên</strong> là đủ. Bạn nên tự đặt mật khẩu cho người phụ trách, vì ai biết mật khẩu thì
              cũng xem được đơn.
            </p>
          </section>

          <section className="space-y-2">
            <h4 className="text-[15px] font-bold text-slate-900">
              Nhân viên được gửi đơn <span className="text-orange-700">({picked.length})</span>
            </h4>
            <p className="text-[13px]">
              Mỗi người chỉ xem được đơn của chính mình. Bỏ chọn thì họ không vào được nữa, đơn đã gửi vẫn còn.
            </p>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Tìm nhân viên"
                  placeholder="Tìm tên, phòng ban..."
                  className="w-full pl-9 pr-3 py-1.5 text-[14px] border border-slate-300 rounded-xl focus:outline-none focus:border-orange-500"
                />
              </div>
              <button
                onClick={() => toggle(shown.map((p) => p.id), !allShownPicked)}
                disabled={shown.length === 0}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[13px] font-semibold whitespace-nowrap cursor-pointer"
              >
                {allShownPicked ? 'Bỏ chọn hết' : 'Chọn hết'}
              </button>
            </div>
            <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {shown.map((p) => {
                const count = counts.get(p.id);
                return (
                  <li key={p.id}>
                    <label className="flex items-center gap-3 px-4 py-2.5 hover:bg-orange-50/60 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={senders.has(p.id)}
                        onChange={(e) => toggle([p.id], e.target.checked)}
                        className="w-4 h-4 accent-orange-600 shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-slate-900 truncate">{accountLabel(p)}</span>
                        <span className="block text-[13px] text-slate-600">
                          {p.department || 'Chưa có phòng ban'}
                          {!p.is_active && <strong className="text-red-700"> · Đã khóa</strong>}
                        </span>
                      </span>
                      {count && (
                        <span className="text-[13px] text-slate-600 text-right whitespace-nowrap">
                          {count.total} đơn
                          {count.open > 0 && <strong className="text-orange-700"> · {count.open} đang làm</strong>}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="px-4 py-6 text-center text-slate-600">Không tìm thấy ai.</li>}
            </ul>
          </section>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div role="alert" className="text-[13px] text-red-700 font-semibold">
            {error}
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-[14px] font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Đóng
            </button>
            <button
              onClick={save}
              disabled={saving || !changed}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-[14px] font-bold cursor-pointer"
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
