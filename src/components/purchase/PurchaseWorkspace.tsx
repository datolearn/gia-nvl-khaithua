import React, { useState } from 'react';
import { ShoppingCart, Warehouse } from 'lucide-react';
import type { Profile } from '@/types';
import { PurchaseView } from './PurchaseView';
import { WarehouseView } from './WarehouseView';
import { SalePurchaseView } from './SalePurchaseView';

interface PurchaseWorkspaceProps {
  profile: Profile;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

export const PurchaseWorkspace: React.FC<PurchaseWorkspaceProps> = ({ profile, onToast }) => {
  const [adminMode, setAdminMode] = useState<'procurement' | 'warehouse'>('procurement');

  if (profile.role === 'procurement') {
    return <PurchaseView profile={profile} onToast={onToast} />;
  }

  if (profile.role === 'warehouse') {
    return <WarehouseView profile={profile} onToast={onToast} />;
  }

  if (profile.role === 'staff') {
    return <SalePurchaseView profile={profile} onToast={onToast} />;
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-500 mr-1">Góc nhìn Admin:</span>
          <button
            type="button"
            onClick={() => setAdminMode('procurement')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              adminMode === 'procurement'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            Thu mua (có giá &amp; NCC)
          </button>
          <button
            type="button"
            onClick={() => setAdminMode('warehouse')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              adminMode === 'warehouse'
                ? 'bg-emerald-700 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Warehouse className="w-3.5 h-3.5" />
            Kho (kiểm &amp; nhập hàng)
          </button>
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">
          Thu mua chỉ thấy màn Thu mua · Kho chỉ thấy màn Kho · Sale chỉ thấy đơn gắn tên mình
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {adminMode === 'procurement' ? (
          <PurchaseView profile={profile} onToast={onToast} />
        ) : (
          <WarehouseView profile={profile} onToast={onToast} />
        )}
      </div>
    </div>
  );
};
