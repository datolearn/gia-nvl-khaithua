import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { X, TrendingUp, TrendingDown, Minus, Loader2, History } from 'lucide-react';
import type { PriceHistoryPoint, PriceItem } from '@/types';
import { fetchItemPriceHistory } from '@/lib/dataService';
import { mainPriceLabel, secondaryLabel } from '@/lib/priceText';
import { formatDateVN, formatMoney, formatPct } from '@/lib/text';

interface PriceHistoryModalProps {
  item: PriceItem | null;
  onClose: () => void;
}

export const PriceHistoryModal: React.FC<PriceHistoryModalProps> = ({ item, onClose }) => {
  const [history, setHistory] = useState<PriceHistoryPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchItemPriceHistory(item.category_code, item.item_key)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được lịch sử giá (cần kết nối mạng)');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;

  const hasWorkerPrice = history.some((h) => h.worker_price !== null);
  const hasSecondaryPrice = history.some((h) => h.secondary_price !== null);

  const chartData = history.map((pt) => ({
    label: formatDateVN(pt.effective_date),
    version: pt.version_label,
    sell_price: pt.sell_price,
    worker_price: pt.worker_price,
    secondary_price: pt.secondary_price,
  }));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 uppercase tracking-wide">
              <History className="w-3.5 h-3.5" />
              <span>Lịch sử biến động giá · {item.sub_group}</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">{item.item_name}</h3>
            {item.spec && <p className="text-xs text-slate-500 mt-0.5">Quy cách: {item.spec} · ĐVT: {item.unit}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span className="text-sm">Đang tải lịch sử biến động giá...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              {error}
            </div>
          ) : history.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              Chưa có dữ liệu lịch sử cho mặt hàng này.
            </div>
          ) : (
            <>
              {/* Chart */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/80">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-slate-600 uppercase">
                    Biểu đồ đơn giá qua các đợt cập nhật ({item.unit})
                  </span>
                  <span className="text-xs text-slate-500">{history.length} đợt cập nhật</span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                      <YAxis
                        tick={{ fontSize: 12, fill: '#475569' }}
                        tickFormatter={(v) => formatMoney(Number(v), item.currency)}
                        width={76}
                        domain={['auto', 'auto']}
                      />
                      <Tooltip
                        formatter={(val: number, name: string) => [
                          `${formatMoney(val, item.currency)} ${item.unit}`,
                          name,
                        ]}
                        labelFormatter={(label, payload) => {
                          const ver = payload?.[0]?.payload?.version;
                          return ver ? `${label} (${ver})` : label;
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line
                        type="monotone"
                        dataKey="sell_price"
                        name={mainPriceLabel(item) || 'Giá bán'}
                        stroke="#1d4ed8"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#1d4ed8' }}
                        activeDot={{ r: 6 }}
                      />
                      {hasWorkerPrice && (
                        <Line
                          type="monotone"
                          dataKey="worker_price"
                          name="Đơn giá CN"
                          stroke="#059669"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 3.5 }}
                        />
                      )}
                      {hasSecondaryPrice && (
                        <Line
                          type="monotone"
                          dataKey="secondary_price"
                          name={secondaryLabel(item)}
                          stroke="#d97706"
                          strokeWidth={2}
                          dot={{ r: 3.5 }}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Tabular History */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-semibold">Ngày hiệu lực</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Phiên bản</th>
                      {hasWorkerPrice && <th className="px-4 py-2.5 text-right font-semibold">Đơn giá CN</th>}
                      <th className="px-4 py-2.5 text-right font-semibold">{mainPriceLabel(item) || 'Giá bán'}</th>
                      {hasSecondaryPrice && (
                        <th className="px-4 py-2.5 text-right font-semibold">{secondaryLabel(item)}</th>
                      )}
                      <th className="px-4 py-2.5 text-right font-semibold">Biến động kỳ trước</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((pt, idx) => {
                      const prev = idx > 0 ? history[idx - 1].sell_price : null;
                      const curr = pt.sell_price;
                      const diffPct =
                        prev !== null && prev > 0 && curr !== null
                          ? Number((((curr - prev) / prev) * 100).toFixed(2))
                          : null;
                      const diffAbs = prev !== null && curr !== null ? curr - prev : null;

                      return (
                        <tr key={pt.version_id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-medium text-slate-800">
                            {formatDateVN(pt.effective_date)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{pt.version_label}</td>
                          {hasWorkerPrice && (
                            <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                              {formatMoney(pt.worker_price, item.currency)}
                            </td>
                          )}
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-blue-800">
                            {formatMoney(pt.sell_price, item.currency)}
                          </td>
                          {hasSecondaryPrice && (
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-800">
                              {formatMoney(pt.secondary_price, item.currency)}
                            </td>
                          )}
                          <td className="px-4 py-2.5 text-right">
                            {diffPct === null ? (
                              <span className="text-xs text-slate-400">Đợt đầu</span>
                            ) : diffPct > 0 ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full">
                                <TrendingUp className="w-3 h-3" />{formatPct(diffPct)} (+{formatMoney(diffAbs, item.currency)})
                              </span>
                            ) : diffPct < 0 ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                                <TrendingDown className="w-3 h-3" />
                                {formatPct(diffPct)} ({formatMoney(diffAbs, item.currency)})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                                <Minus className="w-3 h-3" /> Không đổi
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
