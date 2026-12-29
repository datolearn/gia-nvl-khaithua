import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  PackageCheck,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { Profile, PurchaseOrderBundle, PurchaseSaleOption, PurchaseStatus } from '@/types';
import {
  DEFAULT_PURCHASE_FILTERS,
  PURCHASE_ATTACHMENTS_BUCKET,
  PURCHASE_QUOTES_BUCKET,
  PURCHASE_STATUS,
  attachmentKindFromMeta,
  computeItemProgress,
  computeLineTotal,
  computeOrderCostTotals,
  computeOrderProgress,
  displayOrderTitle,
  exportPurchaseOrdersExcel,
  filterPurchaseBundles,
  formatPurchaseNo,
  formatSaleLabel,
  formatTotalsSummary,
  isLatePurchaseOrder,
  isOpenPurchaseOrder,
  type PurchaseFilters,
  type PurchaseSort,
} from '@/lib/purchase';
import {
  deletePurchaseOrder,
  fetchPurchaseOrderBundles,
  fetchPurchaseSales,
  updatePurchaseOrderStatus,
} from '@/lib/purchaseService';
import { formatDateVN, formatMoney } from '@/lib/text';
import { PurchaseOrderForm } from './PurchaseOrderForm';
import { PurchaseAttachmentPreview } from './PurchaseAttachmentPreview';

interface PurchaseViewProps {
  profile: Profile;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

function smallFileIcon(name: string, mime?: string) {
  const kind = attachmentKindFromMeta(name, mime);
  if (kind === 'image') return <ImageIcon className="w-3.5 h-3.5 text-sky-600 shrink-0" />;
  if (kind === 'excel') return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />;
}

export const PurchaseView: React.FC<PurchaseViewProps> = ({ profile, onToast }) => {
  const [bundles, setBundles] = useState<PurchaseOrderBundle[]>([]);
  const [sales, setSales] = useState<PurchaseSaleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<PurchaseFilters>(DEFAULT_PURCHASE_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    key: string;
    bucket: string;
    path: string;
    name: string;
    mime?: string;
    size?: number;
  } | null>(null);

  const [formState, setFormState] = useState<{ open: boolean; editing?: PurchaseOrderBundle }>({ open: false });
  const [busyAction, setBusyAction] = useState(false);

  const loadAll = useCallback(async (quiet = false, focusOrderId?: string) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [nextBundles, nextSales] = await Promise.all([
        fetchPurchaseOrderBundles(true),
        fetchPurchaseSales(),
      ]);
      setBundles(nextBundles);
      setSales(nextSales);
      if (focusOrderId) {
        setSelectedId(focusOrderId);
      } else {
        setSelectedId((prev) => {
          if (prev && nextBundles.some((b) => b.order.id === prev)) return prev;
          return nextBundles[0]?.order.id ?? null;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu thu mua.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: bundles.length, open: 0, late: 0 };
    for (const b of bundles) {
      counts[b.order.status] = (counts[b.order.status] ?? 0) + 1;
      if (isOpenPurchaseOrder(b.order)) counts.open += 1;
      if (isLatePurchaseOrder(b.order)) counts.late += 1;
    }
    return counts;
  }, [bundles]);

  const filtered = useMemo(() => filterPurchaseBundles(bundles, filters), [bundles, filters]);

  const selected = useMemo(
    () => bundles.find((b) => b.order.id === selectedId) ?? filtered[0] ?? null,
    [bundles, filtered, selectedId]
  );

  // Pick a sensible default preview file whenever selected order changes
  useEffect(() => {
    if (!selected) {
      setSelectedFile(null);
      return;
    }
    const firstAtt = selected.attachments[0];
    if (firstAtt) {
      setSelectedFile({
        key: `att:${firstAtt.id}`,
        bucket: PURCHASE_ATTACHMENTS_BUCKET,
        path: firstAtt.file_path,
        name: firstAtt.file_name,
        mime: firstAtt.mime_type,
        size: firstAtt.file_size,
      });
    } else if (selected.orderCost?.quote_file_path) {
      setSelectedFile({
        key: `quote:${selected.order.id}`,
        bucket: PURCHASE_QUOTES_BUCKET,
        path: selected.orderCost.quote_file_path,
        name: selected.orderCost.quote_file_name || 'Báo giá NCC',
      });
    } else {
      setSelectedFile(null);
    }
  }, [selected?.order.id, selected?.attachments.length, selected?.orderCost?.quote_file_path]);

  // Arrow key navigation through the filtered list
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (formState.open) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (filtered.length === 0) return;
      e.preventDefault();
      const idx = filtered.findIndex((b) => b.order.id === selected?.order.id);
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(filtered.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
      setSelectedId(filtered[nextIdx].order.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered, selected?.order.id, formState.open]);

  const handleStatusChange = async (bundle: PurchaseOrderBundle, next: PurchaseStatus, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusyAction(true);
    try {
      await updatePurchaseOrderStatus(bundle.order.id, next);
      onToast(`Đã chuyển ${formatPurchaseNo(bundle.order.order_no)} sang "${PURCHASE_STATUS[next].label}".`);
      await loadAll(true, bundle.order.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Đổi trạng thái thất bại.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = async (bundle: PurchaseOrderBundle) => {
    const code = formatPurchaseNo(bundle.order.order_no);
    if (!confirm(`Xóa vĩnh viễn đơn ${code}? Toàn bộ dòng hàng và file đính kèm của đơn này sẽ bị xóa.`)) return;
    setBusyAction(true);
    try {
      await deletePurchaseOrder(bundle);
      onToast(`Đã xóa đơn ${code}.`);
      await loadAll(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không xóa được đơn.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      onToast('Không có đơn nào trong danh sách đang lọc để xuất Excel.', 'error');
      return;
    }
    try {
      exportPurchaseOrdersExcel(filtered, true);
      onToast(`Đã xuất ${filtered.length} đơn thu mua ra Excel.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Xuất Excel thất bại.', 'error');
    }
  };

  const statusTabs: Array<{ id: PurchaseFilters['status']; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: statusCounts.all ?? 0 },
    { id: 'open', label: 'Đang mở', count: statusCounts.open ?? 0 },
    { id: 'processing', label: 'Đang xử lý', count: statusCounts.processing ?? 0 },
    { id: 'ordered', label: 'Đã đặt', count: statusCounts.ordered ?? 0 },
    { id: 'partial', label: 'Về 1 phần', count: statusCounts.partial ?? 0 },
    { id: 'completed', label: 'Nhập đủ', count: statusCounts.completed ?? 0 },
    { id: 'closed_short', label: 'Đóng thiếu', count: statusCounts.closed_short ?? 0 },
    { id: 'cancelled', label: 'Đã hủy', count: statusCounts.cancelled ?? 0 },
  ];

  return (
    <div className="h-full flex bg-slate-50 overflow-hidden">
      {/* Left sidebar: order list & filters */}
      <aside className="w-[380px] shrink-0 bg-white border-r border-slate-200 flex flex-col min-h-0">
        <div className="p-3.5 border-b border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 flex items-center gap-1.5">
                <PackageCheck className="w-4.5 h-4.5 text-blue-700" />
                Quản lý Thu mua
              </h2>
              <p className="text-[11px] text-slate-500">
                <Lock className="w-3 h-3 inline -mt-0.5 mr-0.5 text-amber-600" />
                Có hiển thị giá mua &amp; NCC (chỉ Thu mua/Admin)
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleExport}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                title="Xuất danh sách đang lọc ra Excel"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void loadAll(true, selected?.order.id)}
                disabled={refreshing}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-60"
                title="Tải lại dữ liệu"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setFormState({ open: true })}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer shadow-2xs"
              >
                <Plus className="w-4 h-4" />
                Tạo đơn
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              placeholder="Tìm #TM-001, PO, khách, mặt hàng, NCC..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {statusTabs.map((t) => {
              const active = filters.status === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, status: t.id }))}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t.label} <span className={active ? 'text-blue-100' : 'text-slate-400'}>{t.count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={filters.saleUserId}
              onChange={(e) => setFilters((f) => ({ ...f, saleUserId: e.target.value }))}
              className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              aria-label="Lọc theo Sale"
            >
              <option value="">Tất cả Sale</option>
              {sales.map((s) => (
                <option key={s.id} value={s.id}>
                  {(s.full_name || s.username || 'Sale') + (s.department ? ` (${s.department})` : '')}
                </option>
              ))}
            </select>
            <select
              value={filters.sort}
              onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as PurchaseSort }))}
              className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              aria-label="Sắp xếp"
            >
              <option value="newest">Mới nhất</option>
              <option value="delivery">Sắp giao</option>
              <option value="updated">Vừa cập nhật</option>
              <option value="oldest">Cũ nhất</option>
            </select>
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, lateOnly: !f.lateOnly }))}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0 ${
                filters.lateOnly
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
              }`}
              title="Chỉ hiện đơn trễ ngày giao dự kiến / ngày cần hàng"
            >
              Quá hạn{statusCounts.late > 0 ? ` (${statusCounts.late})` : ''}
            </button>
          </div>
        </div>

        {/* Order cards */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              <span>Đang tải danh sách đơn thu mua...</span>
            </div>
          )}

          {!loading && error && (
            <div className="p-4 m-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && filtered.length === 0 && (
            <div className="py-14 px-6 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-700">
                {bundles.length === 0 ? 'Chưa có đơn thu mua nào' : 'Không tìm thấy đơn phù hợp bộ lọc'}
              </div>
              <p className="text-xs text-slate-500">
                {bundles.length === 0
                  ? 'Bấm "Tạo đơn" để nhập đơn đầu tiên (hỗ trợ 1 món hoặc gộp nhiều món kèm Maket).'
                  : 'Thử xóa từ khóa hoặc chuyển bộ lọc trạng thái về "Tất cả".'}
              </p>
            </div>
          )}

          {!loading &&
            filtered.map((b) => {
              const o = b.order;
              const isSelected = selected?.order.id === o.id;
              const st = PURCHASE_STATUS[o.status];
              const prog = computeOrderProgress(b.items, b.receipts);
              const late = isLatePurchaseOrder(o);
              const supplier = b.orderCost?.supplier_name?.trim();
              const targetDate = o.expected_delivery_date || o.needed_by;

              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedId(o.id)}
                  className={`w-full text-left px-3.5 py-3 transition cursor-pointer border-l-[3px] ${
                    isSelected
                      ? 'bg-blue-50/80 border-l-blue-700'
                      : 'bg-white hover:bg-slate-50 border-l-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-bold font-mono text-slate-700">
                        {formatPurchaseNo(o.order_no)}
                      </span>
                      {late && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                          <AlertTriangle className="w-2.5 h-2.5" /> Quá hạn
                        </span>
                      )}
                    </div>
                    <span className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold shrink-0 ${st.badge}`}>
                      {st.shortLabel}
                    </span>
                  </div>

                  <div className="text-[13px] font-semibold text-slate-900 truncate">
                    {displayOrderTitle(o, b.items)}
                  </div>

                  <div className="mt-1 flex items-center gap-x-2.5 gap-y-0.5 flex-wrap text-[11.5px] text-slate-600">
                    <span>{formatSaleLabel(o)}</span>
                    {o.po_number && <span className="font-mono text-slate-500">PO: {o.po_number}</span>}
                    {b.attachments.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-blue-700 font-medium">
                        <Paperclip className="w-3 h-3" /> {b.attachments.length}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-amber-800 truncate flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5 shrink-0" />
                      {supplier || 'Chưa ghi NCC'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {targetDate && (
                        <span className={late ? 'text-rose-700 font-semibold' : 'text-slate-500'}>
                          {o.expected_delivery_date ? 'Giao ' : 'Cần '}
                          {formatDateVN(targetDate)}
                        </span>
                      )}
                      <span className="font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                        {prog.completedItems}/{prog.totalItems} đủ
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
        </div>
      </aside>

      {/* Right detail pane */}
      <section className="flex-1 min-w-0 overflow-y-auto p-5">
        {!selected ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
            <PackageCheck className="w-10 h-10 text-slate-300" />
            <div className="text-sm font-semibold text-slate-600">Chọn một đơn bên trái để xem chi tiết</div>
            <div className="text-xs text-slate-400">Hoặc bấm &quot;Tạo đơn&quot; để nhập đơn thu mua mới</div>
          </div>
        ) : (() => {
          const o = selected.order;
          const st = PURCHASE_STATUS[o.status];
          const late = isLatePurchaseOrder(o);
          const prog = computeOrderProgress(selected.items, selected.receipts);
          const totals = computeOrderCostTotals(selected);
          const quotePath = selected.orderCost?.quote_file_path ?? null;
          const itemMap = new Map(selected.items.map((it) => [it.id, it]));

          return (
            <div className="max-w-5xl mx-auto space-y-4">
              {/* Order Header Card */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-xs font-bold font-mono">
                        {formatPurchaseNo(o.order_no)}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${st.badge}`}>
                        {st.label}
                      </span>
                      {late && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                          <AlertTriangle className="w-3.5 h-3.5" /> Quá hạn giao
                        </span>
                      )}
                    </div>
                    <h1 className="text-lg font-bold text-slate-900">
                      {displayOrderTitle(o, selected.items)}
                    </h1>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {o.status === 'processing' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleStatusChange(selected, 'ordered')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        <Send className="w-3.5 h-3.5" /> Đánh dấu Đã đặt hàng
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setFormState({ open: true, editing: selected })}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Sửa đơn
                    </button>
                    {(o.status === 'ordered' || o.status === 'partial') && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStatusChange(
                            selected,
                            'closed_short',
                            `Chốt đóng đơn ${formatPurchaseNo(o.order_no)} khi hàng chưa về đủ?\nKho sẽ ngừng ghi nhận đợt nhập mới cho đơn này.`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-xs font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Chốt đóng (thiếu)
                      </button>
                    )}
                    {isOpenPurchaseOrder(o) && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStatusChange(
                            selected,
                            'cancelled',
                            `Hủy đơn ${formatPurchaseNo(o.order_no)}?`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Hủy đơn
                      </button>
                    )}
                    {(o.status === 'cancelled' || o.status === 'closed_short') && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStatusChange(
                            selected,
                            selected.receipts.length > 0 ? 'partial' : 'processing'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Mở lại đơn
                      </button>
                    )}
                    {(o.status === 'processing' || o.status === 'cancelled') && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDelete(selected)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl hover:bg-rose-50 text-rose-600 text-xs font-semibold cursor-pointer"
                        title="Xóa vĩnh viễn đơn này"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-400 font-medium">Sale phụ trách</div>
                    <div className="font-semibold text-slate-800 mt-0.5">{formatSaleLabel(o)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-medium">Khách hàng</div>
                    <div className="font-semibold text-slate-800 mt-0.5">{o.customer_name || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-medium">Mã PO</div>
                    <div className="font-semibold font-mono text-slate-800 mt-0.5">{o.po_number || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-medium">Ngày cần hàng</div>
                    <div className="font-semibold text-slate-800 mt-0.5">{formatDateVN(o.needed_by)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-medium">Giao dự kiến</div>
                    <div className={`font-semibold mt-0.5 ${late ? 'text-rose-700' : 'text-slate-800'}`}>
                      {formatDateVN(o.expected_delivery_date)}
                    </div>
                  </div>
                </div>

                {o.note && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                    <span className="font-bold text-slate-500 uppercase text-[10.5px] mr-1.5">Ghi chú chung:</span>
                    {o.note}
                  </div>
                )}
              </div>

              {/* Confidential Supplier & Price Card */}
              <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    Thông tin MẬT — NCC &amp; Giá mua (ẩn hoàn toàn với Kho &amp; Sale)
                  </div>
                  <div className="text-sm font-extrabold text-amber-950 font-mono">
                    {formatTotalsSummary(totals)}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-amber-800/80 font-medium">NCC chính: </span>
                    <strong className="text-slate-900">{selected.orderCost?.supplier_name || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-amber-800/80 font-medium">Số PO mua NCC: </span>
                    <strong className="font-mono text-slate-900">{selected.orderCost?.supplier_po || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-amber-800/80 font-medium">Tiền tệ: </span>
                    <strong className="text-slate-900">{selected.orderCost?.currency ?? 'VND'}</strong>
                  </div>
                </div>
                {selected.orderCost?.internal_note && (
                  <div className="text-xs text-amber-950 bg-white/70 border border-amber-200/80 rounded-lg px-3 py-2">
                    <strong>Ghi chú nội bộ:</strong> {selected.orderCost.internal_note}
                  </div>
                )}
              </div>

              {/* Line Items Table */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Mặt hàng đặt mua ({prog.completedItems}/{prog.totalItems} món đủ)
                  </h3>
                  {prog.totalDefect > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                      Có {formatMoney(prog.totalDefect)} hàng lỗi
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Mặt hàng / Quy cách</th>
                        <th className="px-3 py-2.5 text-right">Đặt</th>
                        <th className="px-3 py-2.5 text-right">Đã về đạt</th>
                        <th className="px-3 py-2.5 text-right">Lỗi</th>
                        <th className="px-3 py-2.5 text-right">Còn thiếu</th>
                        <th className="px-3 py-2.5 text-right bg-amber-50/70 text-amber-900">Đơn giá</th>
                        <th className="px-4 py-2.5 text-right bg-amber-50/70 text-amber-900">Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selected.items.map((it) => {
                        const p = computeItemProgress(it, selected.receipts);
                        const cost = selected.itemCostsByItemId[it.id];
                        const cur = cost?.currency ?? selected.orderCost?.currency ?? 'VND';
                        const lineTotal = computeLineTotal(it.qty_ordered, cost?.unit_price);
                        return (
                          <tr key={it.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">{it.item_name}</div>
                              {it.spec && <div className="text-slate-600 mt-0.5">{it.spec}</div>}
                              {it.note && <div className="text-slate-400 italic mt-0.5">{it.note}</div>}
                              {cost?.supplier_name && (
                                <div className="text-amber-800 mt-0.5 flex items-center gap-1">
                                  <Lock className="w-2.5 h-2.5" /> NCC riêng: {cost.supplier_name}
                                </div>
                              )}
                              <div className="mt-1.5 h-1.5 w-36 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${p.isComplete ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                  style={{ width: `${p.pctGood}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-slate-800 whitespace-nowrap font-mono">
                              {formatMoney(p.qtyOrdered)} {it.unit}
                            </td>
                            <td className="px-3 py-3 text-right font-bold text-emerald-700 whitespace-nowrap font-mono">
                              {formatMoney(p.qtyGood)}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-rose-600 whitespace-nowrap font-mono">
                              {p.qtyDefect > 0 ? formatMoney(p.qtyDefect) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-bold text-slate-900 whitespace-nowrap font-mono">
                              {p.qtyRemaining > 0 ? formatMoney(p.qtyRemaining) : (
                                <span className="text-emerald-700">Đủ</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right bg-amber-50/40 font-mono text-amber-950 whitespace-nowrap">
                              {cost?.unit_price !== null && cost?.unit_price !== undefined
                                ? `${formatMoney(cost.unit_price, cur)} ${cur}`
                                : '—'}
                            </td>
                            <td className="px-4 py-3 text-right bg-amber-50/40 font-bold font-mono text-amber-950 whitespace-nowrap">
                              {lineTotal !== null ? `${formatMoney(lineTotal, cur)} ${cur}` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Maket & Attachments Viewer */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Paperclip className="w-4 h-4 text-blue-700" />
                    Maket, Phiếu mua &amp; Báo giá ({selected.attachments.length + (quotePath ? 1 : 0)} tệp)
                  </h3>
                </div>

                {selected.attachments.length === 0 && !quotePath && !selectedFile ? (
                  <div className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                    Đơn này chưa đính kèm Maket, file phiếu mua hay báo giá.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.attachments.map((att) => {
                        const key = `att:${att.id}`;
                        const active = selectedFile?.key === key;
                        return (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() =>
                              setSelectedFile({
                                key,
                                bucket: PURCHASE_ATTACHMENTS_BUCKET,
                                path: att.file_path,
                                name: att.file_name,
                                mime: att.mime_type,
                                size: att.file_size,
                              })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                              active
                                ? 'bg-blue-50 border-blue-400 text-blue-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {smallFileIcon(att.file_name, att.mime_type)}
                            <span className="max-w-[200px] truncate">{att.file_name}</span>
                          </button>
                        );
                      })}

                      {quotePath && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedFile({
                              key: `quote:${o.id}`,
                              bucket: PURCHASE_QUOTES_BUCKET,
                              path: quotePath,
                              name: selected.orderCost?.quote_file_name || 'Báo giá NCC',
                            })
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                            selectedFile?.key === `quote:${o.id}`
                              ? 'bg-amber-100 border-amber-500 text-amber-950'
                              : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100/70'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span className="max-w-[200px] truncate">
                            Báo giá: {selected.orderCost?.quote_file_name || 'File mật'}
                          </span>
                        </button>
                      )}
                    </div>

                    {selectedFile && (
                      <PurchaseAttachmentPreview
                        bucket={selectedFile.bucket}
                        filePath={selectedFile.path}
                        fileName={selectedFile.name}
                        mimeType={selectedFile.mime}
                        fileSize={selectedFile.size}
                      />
                    )}
                  </>
                )}
              </div>

              {/* Receiving Batches History */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Lịch sử Kho xác nhận hàng về ({selected.receipts.length} đợt)
                </h3>
                {selected.receipts.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3">
                    Chưa có đợt hàng về nào do Kho ghi nhận.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {selected.receipts.map((r) => {
                      const item = itemMap.get(r.item_id);
                      return (
                        <div key={r.id} className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs bg-white">
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-slate-900">
                              {formatDateVN(r.received_date)} — {item?.item_name ?? 'Mặt hàng'}
                            </div>
                            <div className="text-slate-500">
                              Người nhận: <strong>{r.received_by_name || 'Kho'}</strong>
                              {r.note ? ` · ${r.note}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold font-mono">
                              Đạt: {formatMoney(r.qty_good)} {item?.unit ?? ''}
                            </span>
                            {r.qty_defect > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold font-mono">
                                Lỗi: {formatMoney(r.qty_defect)}
                              </span>
                            )}
                            {r.photo_path && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedFile({
                                    key: `rec:${r.id}`,
                                    bucket: PURCHASE_ATTACHMENTS_BUCKET,
                                    path: r.photo_path!,
                                    name: r.photo_name || 'Ảnh phiếu giao',
                                  })
                                }
                                className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 font-semibold cursor-pointer hover:bg-blue-100"
                              >
                                Ảnh phiếu
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </section>

      {formState.open && (
        <PurchaseOrderForm
          userId={profile.id}
          sales={sales}
          existing={formState.editing}
          onClose={() => setFormState({ open: false })}
          onSaved={(savedId) => {
            const wasEdit = Boolean(formState.editing);
            setFormState({ open: false });
            onToast(wasEdit ? 'Đã cập nhật đơn thu mua.' : 'Đã tạo đơn thu mua mới.');
            void loadAll(true, savedId);
          }}
        />
      )}
    </div>
  );
};
