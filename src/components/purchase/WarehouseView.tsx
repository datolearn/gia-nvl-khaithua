import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  PackagePlus,
  Paperclip,
  RefreshCw,
  Search,
  Trash2,
  Warehouse,
} from 'lucide-react';
import type { Profile, PurchaseOrderBundle, PurchaseReceipt, PurchaseSaleOption } from '@/types';
import {
  DEFAULT_WAREHOUSE_FILTERS,
  PURCHASE_ATTACHMENTS_BUCKET,
  PURCHASE_STATUS,
  attachmentKindFromMeta,
  canDeleteReceipt,
  canRecordReceiptForOrder,
  computeItemProgress,
  computeOrderProgress,
  displayOrderTitle,
  exportPurchaseOrdersExcel,
  filterPurchaseBundles,
  formatPurchaseNo,
  formatSaleLabel,
  isLatePurchaseOrder,
  isWaitingDeliveryOrder,
  type PurchaseFilters,
  type PurchaseSort,
} from '@/lib/purchase';
import {
  deletePurchaseReceipt,
  fetchPurchaseOrderBundles,
  fetchPurchaseSales,
} from '@/lib/purchaseService';
import { formatDateVN, formatMoney } from '@/lib/text';
import { PurchaseAttachmentPreview } from './PurchaseAttachmentPreview';
import { PurchaseReceiptModal } from './PurchaseReceiptModal';

interface WarehouseViewProps {
  profile: Profile;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

function smallFileIcon(name: string, mime?: string) {
  const kind = attachmentKindFromMeta(name, mime);
  if (kind === 'image') return <ImageIcon className="w-3.5 h-3.5 text-sky-600 shrink-0" />;
  if (kind === 'excel') return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />;
}

export const WarehouseView: React.FC<WarehouseViewProps> = ({ profile, onToast }) => {
  const [bundles, setBundles] = useState<PurchaseOrderBundle[]>([]);
  const [sales, setSales] = useState<PurchaseSaleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<PurchaseFilters>(DEFAULT_WAREHOUSE_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    key: string;
    path: string;
    name: string;
    mime?: string;
    size?: number;
  } | null>(null);

  const [receiptModal, setReceiptModal] = useState<{
    open: boolean;
    itemId?: string;
  }>({ open: false });
  const [deletingReceiptId, setDeletingReceiptId] = useState<string | null>(null);

  const loadAll = useCallback(async (quiet = false, focusOrderId?: string) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      // Strictly false: Warehouse never queries confidential supplier/price tables
      const [nextBundles, nextSales] = await Promise.all([
        fetchPurchaseOrderBundles(false),
        fetchPurchaseSales(),
      ]);
      setBundles(nextBundles);
      setSales(nextSales);
      if (focusOrderId) {
        setSelectedId(focusOrderId);
      } else {
        setSelectedId((prev) => {
          if (prev && nextBundles.some((b) => b.order.id === prev)) return prev;
          const firstWaiting = nextBundles.find((b) => isWaitingDeliveryOrder(b.order));
          return firstWaiting?.order.id ?? nextBundles[0]?.order.id ?? null;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách hàng chờ nhập kho.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: bundles.length, waiting: 0, late: 0 };
    for (const b of bundles) {
      map[b.order.status] = (map[b.order.status] ?? 0) + 1;
      if (isWaitingDeliveryOrder(b.order)) map.waiting += 1;
      if (isLatePurchaseOrder(b.order)) map.late += 1;
    }
    return map;
  }, [bundles]);

  const filtered = useMemo(() => filterPurchaseBundles(bundles, filters), [bundles, filters]);

  const selected = useMemo(
    () => bundles.find((b) => b.order.id === selectedId) ?? filtered[0] ?? null,
    [bundles, filtered, selectedId]
  );

  // Pick the first Maket attachment by default when switching orders
  useEffect(() => {
    if (!selected) {
      setSelectedFile(null);
      return;
    }
    const firstAtt = selected.attachments[0];
    if (firstAtt) {
      setSelectedFile({
        key: `att:${firstAtt.id}`,
        path: firstAtt.file_path,
        name: firstAtt.file_name,
        mime: firstAtt.mime_type,
        size: firstAtt.file_size,
      });
    } else {
      const firstPhoto = selected.receipts.find((r) => r.photo_path);
      if (firstPhoto && firstPhoto.photo_path) {
        setSelectedFile({
          key: `rec:${firstPhoto.id}`,
          path: firstPhoto.photo_path,
          name: firstPhoto.photo_name || 'Ảnh phiếu giao',
        });
      } else {
        setSelectedFile(null);
      }
    }
  }, [selected?.order.id, selected?.attachments.length]);

  // Arrow key navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (receiptModal.open) return;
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
  }, [filtered, selected?.order.id, receiptModal.open]);

  const handleDeleteReceipt = async (receipt: PurchaseReceipt, itemName: string) => {
    if (
      !confirm(
        `Xóa đợt nhập ngày ${formatDateVN(receipt.received_date)} của "${itemName}" (Đạt: ${formatMoney(receipt.qty_good)}, Lỗi: ${formatMoney(receipt.qty_defect)})?\nTrạng thái đơn sẽ tự cập nhật lại theo các đợt còn lại.`
      )
    ) {
      return;
    }
    setDeletingReceiptId(receipt.id);
    try {
      await deletePurchaseReceipt(receipt);
      onToast('Đã xóa đợt nhập kho và cập nhật lại số lượng tồn thiếu.');
      await loadAll(true, receipt.order_id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không xóa được đợt nhập (chỉ xóa được trong 24 giờ sau khi tạo).', 'error');
    } finally {
      setDeletingReceiptId(null);
    }
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      onToast('Không có đơn nào trong danh sách đang lọc để xuất Excel.', 'error');
      return;
    }
    try {
      exportPurchaseOrdersExcel(filtered, false);
      onToast(`Đã xuất ${filtered.length} đơn theo dõi kho ra Excel.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Xuất Excel thất bại.', 'error');
    }
  };

  const statusTabs: Array<{ id: PurchaseFilters['status']; label: string; count: number }> = [
    { id: 'waiting', label: 'Chờ về', count: counts.waiting ?? 0 },
    { id: 'ordered', label: 'Đã đặt', count: counts.ordered ?? 0 },
    { id: 'partial', label: 'Về 1 phần', count: counts.partial ?? 0 },
    { id: 'completed', label: 'Nhập đủ', count: counts.completed ?? 0 },
    { id: 'closed_short', label: 'Đóng thiếu', count: counts.closed_short ?? 0 },
    { id: 'processing', label: 'Chưa đặt', count: counts.processing ?? 0 },
    { id: 'all', label: 'Tất cả', count: counts.all ?? 0 },
  ];

  return (
    <div className="h-full flex bg-slate-50 overflow-hidden">
      {/* Left sidebar: warehouse queue */}
      <aside className="w-[380px] shrink-0 bg-white border-r border-slate-200 flex flex-col min-h-0">
        <div className="p-3.5 border-b border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 flex items-center gap-1.5">
                <Warehouse className="w-4.5 h-4.5 text-emerald-700" />
                Kho — Kiểm &amp; Nhập hàng
              </h2>
              <p className="text-[11px] text-slate-500">
                Đối chiếu Maket theo Sale &amp; ghi nhận từng đợt hàng về
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleExport}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                title="Xuất tiến độ kho ra Excel"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void loadAll(true, selected?.order.id)}
                disabled={refreshing}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-60"
                title="Tải lại danh sách"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              placeholder="Tìm #TM-001, PO, khách, tên hàng, Sale..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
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
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t.label} <span className={active ? 'text-emerald-100' : 'text-slate-400'}>{t.count}</span>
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
              <option value="delivery">Sắp giao</option>
              <option value="newest">Mới nhất</option>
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
              title="Chỉ hiện đơn đã quá ngày giao dự kiến"
            >
              Quá hạn{counts.late > 0 ? ` (${counts.late})` : ''}
            </button>
          </div>
        </div>

        {/* Order cards */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
              <span>Đang tải danh sách hàng chờ nhập...</span>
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
                {filters.status === 'waiting'
                  ? 'Hiện không có đơn nào đang chờ hàng về'
                  : 'Không có đơn phù hợp bộ lọc'}
              </div>
              <p className="text-xs text-slate-500">
                {bundles.length > 0 && filters.status === 'waiting'
                  ? 'Bấm thẻ "Tất cả" hoặc "Nhập đủ" để xem lại lịch sử đơn trước đó.'
                  : 'Khi Thu mua tạo đơn và đánh dấu "Đã đặt hàng", đơn sẽ hiện ở đây.'}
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
              const targetDate = o.expected_delivery_date || o.needed_by;

              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedId(o.id)}
                  className={`w-full text-left px-3.5 py-3 transition cursor-pointer border-l-[3px] ${
                    isSelected
                      ? 'bg-emerald-50/80 border-l-emerald-700'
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

                  <div className="mt-1 flex items-center gap-x-2.5 gap-y-0.5 flex-wrap text-[11.5px] text-slate-700">
                    <span className="font-semibold text-emerald-900">{formatSaleLabel(o)}</span>
                    {o.customer_name && <span className="text-slate-500 truncate max-w-[140px]">{o.customer_name}</span>}
                    {o.po_number && <span className="font-mono text-slate-500">PO: {o.po_number}</span>}
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-blue-700 font-medium inline-flex items-center gap-1">
                      <Paperclip className="w-3 h-3" />
                      {b.attachments.length > 0 ? `${b.attachments.length} tệp Maket` : 'Chưa có Maket'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {targetDate && (
                        <span className={late ? 'text-rose-700 font-semibold' : 'text-slate-500'}>
                          {o.expected_delivery_date ? 'Dự kiến ' : 'Cần '}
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
            <Warehouse className="w-10 h-10 text-slate-300" />
            <div className="text-sm font-semibold text-slate-600">Chọn một đơn bên trái để đối chiếu &amp; nhập kho</div>
            <div className="text-xs text-slate-400">
              Bạn sẽ thấy chi tiết hàng theo Sale, mở xem Maket và ghi nhận từng đợt hàng về
            </div>
          </div>
        ) : (() => {
          const o = selected.order;
          const st = PURCHASE_STATUS[o.status];
          const late = isLatePurchaseOrder(o);
          const prog = computeOrderProgress(selected.items, selected.receipts);
          const canReceive = canRecordReceiptForOrder(o) && selected.items.length > 0;
          const itemMap = new Map(selected.items.map((it) => [it.id, it]));

          return (
            <div className="max-w-5xl mx-auto space-y-4">
              {/* Order Summary Card */}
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

                  {canReceive && (
                    <button
                      type="button"
                      onClick={() => setReceiptModal({ open: true })}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer shadow-xs shrink-0"
                    >
                      <PackagePlus className="w-4 h-4" />
                      Ghi nhận hàng về
                    </button>
                  )}
                </div>

                {!canReceive && (
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center gap-2">
                    <Info className="w-4 h-4 shrink-0 text-blue-700" />
                    <span>
                      {o.status === 'processing'
                        ? 'Đơn đang được Thu mua xử lý (chưa đặt hàng). Khi Thu mua chuyển sang "Đã đặt hàng", Kho mới có thể ghi nhận hàng về.'
                        : o.status === 'closed_short'
                          ? 'Đơn này đã được Thu mua chốt đóng (thiếu), không ghi nhận thêm đợt hàng về.'
                          : 'Đơn này đã bị hủy, không ghi nhận thêm đợt hàng về.'}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-400 font-medium">Sale phụ trách</div>
                    <div className="font-bold text-emerald-900 mt-0.5">{formatSaleLabel(o)}</div>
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
                    <span className="font-bold text-slate-500 uppercase text-[10.5px] mr-1.5">Ghi chú nhận hàng:</span>
                    {o.note}
                  </div>
                )}
              </div>

              {/* Line Items Table (NO prices, NO supplier) */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Chi tiết mặt hàng cần kiểm ({prog.completedItems}/{prog.totalItems} món đủ)
                  </h3>
                  {prog.totalDefect > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                      Tổng hàng lỗi: {formatMoney(prog.totalDefect)}
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Mặt hàng / Quy cách</th>
                        <th className="px-3 py-2.5 text-right">SL đặt</th>
                        <th className="px-3 py-2.5 text-right">Đã về đạt</th>
                        <th className="px-3 py-2.5 text-right">SL lỗi</th>
                        <th className="px-3 py-2.5 text-right">Còn thiếu</th>
                        <th className="px-4 py-2.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selected.items.map((it) => {
                        const p = computeItemProgress(it, selected.receipts);
                        return (
                          <tr key={it.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">{it.item_name}</div>
                              {it.spec && <div className="text-slate-600 mt-0.5">{it.spec}</div>}
                              {it.note && <div className="text-slate-400 italic mt-0.5">{it.note}</div>}
                              <div className="mt-1.5 h-1.5 w-40 bg-slate-200 rounded-full overflow-hidden">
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
                              {p.qtyRemaining > 0 ? (
                                <span className="text-amber-800">{formatMoney(p.qtyRemaining)}</span>
                              ) : (
                                <span className="text-emerald-700">Đủ</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {canReceive ? (
                                <button
                                  type="button"
                                  onClick={() => setReceiptModal({ open: true, itemId: it.id })}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                    p.isComplete
                                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                      : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  }`}
                                >
                                  <PackagePlus className="w-3.5 h-3.5" />
                                  Nhập đợt
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Maket & Reference Files Viewer (NO confidential quotes!) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Paperclip className="w-4 h-4 text-emerald-700" />
                  Maket &amp; Phiếu mua đối chiếu ({selected.attachments.length} tệp)
                </h3>

                {selected.attachments.length === 0 && !selectedFile ? (
                  <div className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                    Đơn này chưa có tệp Maket hay phiếu mua đính kèm.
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
                                path: att.file_path,
                                name: att.file_name,
                                mime: att.mime_type,
                                size: att.file_size,
                              })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                              active
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {smallFileIcon(att.file_name, att.mime_type)}
                            <span className="max-w-[220px] truncate">{att.file_name}</span>
                          </button>
                        );
                      })}
                    </div>

                    {selectedFile && (
                      <PurchaseAttachmentPreview
                        bucket={PURCHASE_ATTACHMENTS_BUCKET}
                        filePath={selectedFile.path}
                        fileName={selectedFile.name}
                        mimeType={selectedFile.mime}
                        fileSize={selectedFile.size}
                      />
                    )}
                  </>
                )}
              </div>

              {/* Warehouse Receiving Batches History */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Lịch sử các đợt đã nhập kho ({selected.receipts.length} đợt)
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Kho có thể xóa đợt nhập nhầm của mình trong vòng 24 giờ
                  </span>
                </div>

                {selected.receipts.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3">
                    Chưa có đợt hàng về nào. Khi hàng giao tới, bấm <strong>Ghi nhận hàng về</strong> để cập nhật.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {selected.receipts.map((r) => {
                      const item = itemMap.get(r.item_id);
                      const removable = canDeleteReceipt(r, profile.id, profile.role);
                      return (
                        <div
                          key={r.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs bg-white"
                        >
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
                                    path: r.photo_path!,
                                    name: r.photo_name || 'Ảnh phiếu giao',
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 font-semibold cursor-pointer hover:bg-blue-100"
                              >
                                <Camera className="w-3 h-3" /> Ảnh phiếu
                              </button>
                            )}
                            {removable && (
                              <button
                                type="button"
                                disabled={deletingReceiptId === r.id}
                                onClick={() => void handleDeleteReceipt(r, item?.item_name ?? 'mặt hàng')}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                                title="Xóa đợt nhập nhầm"
                              >
                                {deletingReceiptId === r.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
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

      {receiptModal.open && selected && (
        <PurchaseReceiptModal
          bundle={selected}
          userId={profile.id}
          initialItemId={receiptModal.itemId}
          onClose={() => setReceiptModal({ open: false })}
          onSaved={() => {
            setReceiptModal({ open: false });
            onToast('Đã ghi nhận đợt hàng về và cập nhật tiến độ đơn.');
            void loadAll(true, selected.order.id);
          }}
        />
      )}
    </div>
  );
};
