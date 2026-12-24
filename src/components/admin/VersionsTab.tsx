import React, { useMemo, useState } from 'react';
import { RotateCcw, Trash2, CheckCircle2, History, AlertCircle } from 'lucide-react';
import type { PriceCategory, PriceVersion } from '@/types';
import { deleteVersion, rollbackToVersion } from '@/lib/dataService';
import { formatDateVN } from '@/lib/text';

interface VersionsTabProps {
  categories: PriceCategory[];
  versions: PriceVersion[];
  onRefresh: () => Promise<void>;
}

export const VersionsTab: React.FC<VersionsTabProps> = ({ categories, versions, onRefresh }) => {
  const [filterCat, setFilterCat] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const catMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of categories) m[c.code] = c.name;
    return m;
  }, [categories]);

  const filtered = useMemo(() => {
    if (filterCat === 'ALL') return versions;
    return versions.filter((v) => v.category_code === filterCat);
  }, [versions, filterCat]);

  const handleRollback = async (ver: PriceVersion) => {
    if (!confirm(`Khôi phục "${ver.version_label}" làm bản hiện hành cho danh mục này?`)) return;
    setBusyId(ver.id);
    setError(null);
    try {
      await rollbackToVersion(ver.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Khôi phục thất bại');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ver: PriceVersion) => {
    if (ver.is_active) {
      setError('Không thể xóa phiên bản đang hiện hành. Hãy khôi phục bản khác trước.');
      return;
    }
    if (!confirm(`Xóa vĩnh viễn lịch sử "${ver.version_label}"?`)) return;
    setBusyId(ver.id);
    setError(null);
    try {
      await deleteVersion(ver.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa thất bại');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="w-5 h-5 text-blue-700" />
              Lịch sử các đợt phát hành & Khôi phục (Rollback)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Nếu lỡ upload nhầm, bạn có thể bấm <strong>Khôi phục</strong> để quay về phiên bản cũ ngay lập tức.
            </p>
          </div>

          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl px-3 py-2"
          >
            <option value="ALL">Tất cả danh mục ({versions.length} phiên bản)</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Danh mục</th>
                <th className="px-4 py-2.5 text-left">Phiên bản / Nguồn</th>
                <th className="px-4 py-2.5 text-left">Ngày hiệu lực</th>
                <th className="px-4 py-2.5 text-right">Số dòng</th>
                <th className="px-4 py-2.5 text-left">Biến động</th>
                <th className="px-4 py-2.5 text-center">Trạng thái</th>
                <th className="px-4 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 text-xs font-semibold text-slate-700">
                    {catMap[v.category_code] ?? v.category_code}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">{v.version_label}</div>
                    <div className="text-[11px] text-slate-400">{v.source_filename || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-700">
                    {formatDateVN(v.effective_date)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs">
                    {v.item_count.toLocaleString('vi-VN')}
                  </td>
                  <td className="px-4 py-2.5 text-[11px]">
                    <div className="flex flex-wrap gap-1">
                      {(v.diff_summary?.added ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                          +{v.diff_summary.added} mới
                        </span>
                      )}
                      {(v.diff_summary?.increased ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                          ▲{v.diff_summary.increased}
                        </span>
                      )}
                      {(v.diff_summary?.decreased ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                          ▼{v.diff_summary.decreased}
                        </span>
                      )}
                      {(v.diff_summary?.updated ?? 0) >
                        (v.diff_summary?.increased ?? 0) + (v.diff_summary?.decreased ?? 0) && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 font-semibold">
                          {v.diff_summary.updated - v.diff_summary.increased - v.diff_summary.decreased} giá CN/phụ
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    {v.is_active ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Hiện hành
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Lưu trữ</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {!v.is_active && (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => handleRollback(v)}
                          disabled={busyId === v.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Khôi phục
                        </button>
                        <button
                          onClick={() => handleDelete(v)}
                          disabled={busyId === v.id}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Xóa bản lưu trữ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 text-sm">
                    Chưa có phiên bản bảng giá nào được phát hành.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
