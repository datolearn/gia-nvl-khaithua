import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  ClipboardCopy,
  Copy,
  Cylinder,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Trash2,
  Undo2,
  User,
  UserCog,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CylinderOrder, CylinderRole, CylinderStatus } from '@/types';
import {
  CYLINDER_STATUS,
  CYLINDER_STEPS,
  cylinderError,
  cylinderMessage,
  exportCylinderOrdersExcel,
  filmText,
  filterCylinderOrders,
  formatBagSize,
  isImageDesign,
  isLateOrder,
  isOpenOrder,
  NO_CYLINDER_FILTERS,
  senderLabel,
  type CylinderFilters,
  type CylinderSort,
} from '@/lib/cylinder';
import {
  deleteCylinderOrder,
  downloadCylinderFile,
  fetchCylinderPeople,
  setCylinderStatus,
  type CylinderPeople,
} from '@/lib/cylinderService';
import { formatDateVN, formatFileSize, formatMoney } from '@/lib/text';
import { CylinderForm } from './CylinderForm';
import { CylinderPeopleModal } from './CylinderPeopleModal';

interface CylinderViewProps {
  role: CylinderRole;
  userId: string;
  orders: CylinderOrder[];
  error: string | null;
  loaded: boolean;
  onChanged: (order: CylinderOrder | null, removedId?: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

type StatusFilter = 'open' | CylinderStatus | 'all';

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'open', label: 'Đang làm' },
  { id: 'new', label: 'Mới gửi' },
  { id: 'received', label: 'Đã nhận' },
  { id: 'ordered', label: 'Đã đặt trục' },
  { id: 'arrived', label: 'Trục đã về' },
  { id: 'cancelled', label: 'Đã hủy' },
  { id: 'all', label: 'Tất cả' },
];

const NEXT_LABEL: Partial<Record<CylinderStatus, string>> = {
  received: 'Đánh dấu đã nhận đơn',
  ordered: 'Đánh dấu đã đặt trục',
  arrived: 'Đánh dấu trục đã về',
};

const PERIODS = [
  { days: 0, label: 'Gửi lúc nào cũng được' },
  { days: 7, label: 'Gửi trong 7 ngày' },
  { days: 30, label: 'Gửi trong 30 ngày' },
  { days: 90, label: 'Gửi trong 90 ngày' },
];

const SORTS: Array<{ id: CylinderSort; label: string }> = [
  { id: 'newest', label: 'Mới gửi trước' },
  { id: 'needed', label: 'Cần sớm trước' },
  { id: 'oldest', label: 'Cũ nhất trước' },
];

const SELECT =
  'px-3 py-1.5 text-[13px] font-semibold text-slate-800 border border-slate-300 rounded-lg bg-white cursor-pointer focus:outline-none focus:border-orange-500';

const MAX_CACHED_FILES = 15;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));

const matches = (o: CylinderOrder, f: StatusFilter) =>
  f === 'all' || (f === 'open' ? isOpenOrder(o) : o.status === f);

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const StatusBadge: React.FC<{ status: CylinderStatus }> = ({ status }) => (
  <span className={`px-2.5 py-0.5 rounded-full text-[12px] font-bold whitespace-nowrap ${CYLINDER_STATUS[status].color}`}>
    {CYLINDER_STATUS[status].label}
  </span>
);

export const CylinderView: React.FC<CylinderViewProps> = ({
  role,
  userId,
  orders,
  error,
  loaded,
  onChanged,
  onRefresh,
  onToast,
}) => {
  const isOwner = role === 'owner';
  const canSend = role !== 'buyer';
  const seesEveryone = role !== 'sender';
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [filters, setFilters] = useState<CylinderFilters>(NO_CYLINDER_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<{ order: CylinderOrder | null; duplicateFrom?: CylinderOrder | null } | null>(null);
  const [people, setPeople] = useState<CylinderPeople | null>(null);
  const [peopleModal, setPeopleModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ kind: 'cancel' | 'delete'; order: CylinderOrder } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [preview, setPreview] = useState<{ order: CylinderOrder; url: string; isImage: boolean } | null>(null);
  const [previewZoom, setPreviewZoom] = useState<'fit' | number>('fit');
  const [previewRotate, setPreviewRotate] = useState<0 | 90 | 180 | 270>(0);
  const [imgNatural, setImgNatural] = useState<{ w: number; h: number } | null>(null);
  const fileUrlCacheRef = useRef<Map<string, string>>(new Map());
  const listRef = useRef<HTMLUListElement>(null);

  const loadPeople = useCallback(async () => {
    try {
      setPeople(await fetchCylinderPeople());
    } catch (err) {
      console.error('Cylinder buyer lookup failed:', err);
    }
  }, []);

  useEffect(() => {
    if (isOwner) loadPeople();
  }, [isOwner, loadPeople]);

  useEffect(() => {
    const cache = fileUrlCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const stepPreviewZoom = useCallback((delta: number) => {
    setPreviewZoom((curr) => clampZoom(curr === 'fit' ? (delta > 0 ? 1.25 : 0.75) : curr + delta));
  }, []);

  const resetPreviewView = useCallback(() => {
    setPreviewZoom('fit');
    setPreviewRotate(0);
  }, []);

  const rotatePreview = useCallback(() => {
    setPreviewRotate((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270);
  }, []);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreview(null);
      } else if (preview.isImage) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          stepPreviewZoom(ZOOM_STEP);
        } else if (e.key === '-') {
          e.preventDefault();
          stepPreviewZoom(-ZOOM_STEP);
        } else if (e.key === '0') {
          e.preventDefault();
          resetPreviewView();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          rotatePreview();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview, stepPreviewZoom, resetPreviewView, rotatePreview]);

  useEffect(() => {
    if (!confirmAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy === null) setConfirmAction(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmAction, busy]);

  const setFilterField = (change: Partial<CylinderFilters>) => setFilters((prev) => ({ ...prev, ...change }));
  const filtered = useMemo(() => filterCylinderOrders(orders, filters), [orders, filters]);
  const visible = useMemo(() => filtered.filter((o) => matches(o, filter)), [filtered, filter]);
  const isFiltered = Boolean(filters.query || filters.senderId || filters.days || filters.lateOnly);
  const lateCount = orders.filter((o) => isLateOrder(o)).length;

  const senders = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    // Newest first, so a renamed sender appears under the latest name
    for (const o of orders) {
      const entry = map.get(o.created_by);
      if (entry) entry.count++;
      else map.set(o.created_by, { label: senderLabel(o), count: 1 });
    }
    return Array.from(map, ([id, v]) => ({ id, ...v })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }, [orders]);

  const selected = visible.find((o) => o.id === selectedId) ?? visible[0] ?? null;
  const buyer = people?.profiles.find((p) => p.id === people.buyerId) ?? null;

  // ArrowUp / ArrowDown keyboard navigation across the visible order list
  useEffect(() => {
    if (form || confirmAction || peopleModal || preview || visible.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      const idx = selected ? visible.findIndex((o) => o.id === selected.id) : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(visible.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextOrder = visible[nextIdx];
      if (!nextOrder) return;
      setSelectedId(nextOrder.id);
      listRef.current?.querySelector(`[data-order-id="${nextOrder.id}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [form, confirmAction, peopleModal, preview, visible, selected]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const run = async (key: string, failMsg: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (err) {
      onToast(cylinderError(err, failMsg), 'error');
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = (order: CylinderOrder, status: CylinderStatus) =>
    run(status, 'Chưa đổi được trạng thái.', async () => {
      const saved = await setCylinderStatus(order, status);
      if (!saved) {
        await onRefresh();
        onToast('Đơn vừa được thay đổi. Hãy xem lại nội dung mới rồi bấm lại.', 'error');
        return;
      }
      onChanged(saved);
      setSelectedId(saved.id);
      if (!matches(saved, filter)) setFilter(isOpenOrder(saved) ? 'open' : saved.status);
      onToast(`${saved.name}: ${CYLINDER_STATUS[status].label}`);
    });

  const cancelOrder = (order: CylinderOrder) => setConfirmAction({ kind: 'cancel', order });

  const removeOrder = (order: CylinderOrder) => setConfirmAction({ kind: 'delete', order });

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    const { kind, order } = confirmAction;
    if (kind === 'cancel') {
      await changeStatus(order, 'cancelled');
    } else {
      await run('delete', 'Chưa xóa được đơn.', async () => {
        await deleteCylinderOrder(order);
        const cached = fileUrlCacheRef.current.get(order.file_path);
        if (cached) {
          URL.revokeObjectURL(cached);
          fileUrlCacheRef.current.delete(order.file_path);
        }
        onChanged(null, order.id);
        onToast(`Đã xóa đơn ${order.name}.`);
      });
    }
    setConfirmAction(null);
  };

  const triggerDownload = (url: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    onToast(`Đang lưu ${fileName} vào thư mục Downloads.`);
  };

  const getCachedFileUrl = async (order: CylinderOrder): Promise<string> => {
    const cache = fileUrlCacheRef.current;
    const hit = cache.get(order.file_path);
    if (hit) {
      cache.delete(order.file_path);
      cache.set(order.file_path, hit);
      return hit;
    }
    const blob = await downloadCylinderFile(order);
    const url = URL.createObjectURL(blob);
    cache.set(order.file_path, url);
    if (cache.size > MAX_CACHED_FILES) {
      for (const key of cache.keys()) {
        if (key === order.file_path || key === preview?.order.file_path) continue;
        const oldUrl = cache.get(key);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        cache.delete(key);
        break;
      }
    }
    return url;
  };

  const openFile = (order: CylinderOrder) =>
    run('view', 'Chưa mở được file thiết kế.', async () => {
      const url = await getCachedFileUrl(order);
      setPreviewZoom('fit');
      setPreviewRotate(0);
      setImgNatural(null);
      setPreview({ order, url, isImage: isImageDesign(order) });
    });

  const saveFile = (order: CylinderOrder) =>
    run('download', 'Chưa tải được file thiết kế.', async () => {
      const url = await getCachedFileUrl(order);
      triggerDownload(url, order.file_name);
    });

  const exportVisible = () => {
    if (visible.length === 0) return;
    try {
      exportCylinderOrdersExcel(visible);
      onToast(`Đã xuất ${visible.length} đơn trục in ra file Excel.`);
    } catch (err) {
      onToast(cylinderError(err, 'Chưa xuất được file Excel.'), 'error');
    }
  };

  const copyMessage = async (order: CylinderOrder) => {
    try {
      await navigator.clipboard.writeText(cylinderMessage(order));
      onToast('Đã copy tin nhắn, dán vào Zalo hoặc email được rồi.');
    } catch {
      onToast('Máy không cho copy. Hãy thử lại.', 'error');
    }
  };

  const handleSaved = (order: CylinderOrder) => {
    onToast(form?.order ? `Đã lưu đơn ${order.name}.` : `Đã gửi đơn trục in ${order.name}.`);
    onChanged(order);
    setForm(null);
    setFilters(NO_CYLINDER_FILTERS);
    setFilter('open');
    setSelectedId(order.id);
  };

  const renderDetail = (o: CylinderOrder) => {
    const stepIdx = CYLINDER_STEPS.indexOf(o.status);
    const next = stepIdx >= 0 ? CYLINDER_STEPS[stepIdx + 1] : undefined;
    const prev = stepIdx > 1 ? CYLINDER_STEPS[stepIdx - 1] : undefined;
    const late = isLateOrder(o);
    const canEdit = canSend && (o.status === 'new' || o.status === 'received');
    // Once the cylinders are ordered, only the owner can still call it off
    const canCancel = isOwner || canEdit;
    const specs: Array<[string, React.ReactNode]> = [
      ['Người gửi', o.created_by === userId ? `${senderLabel(o)} - bạn` : senderLabel(o)],
      ['Kích thước túi', <span className="text-[18px] font-bold">{formatBagSize(o)} cm</span>],
      ['Cấu trúc', o.structure || '—'],
      ['Gấp miệng', o.mouth_fold_cm ? `${formatMoney(o.mouth_fold_cm)} cm` : 'Không có'],
      ['Khoảng cách 2 quai', o.handle_gap_cm ? `${formatMoney(o.handle_gap_cm)} cm` : 'Không có'],
      ['Màng', o.film ? filmText(o.film) : '—'],
      ['Túi mẫu', o.has_sample ? 'Khách có túi mẫu' : 'Khách không có túi mẫu'],
      [
        'Căn cứ in ấn',
        <span className="flex flex-wrap items-center gap-1.5">
          {o.colors.map((c) => (
            <span key={c} className="px-2.5 py-0.5 rounded-lg bg-slate-800 text-white font-bold">
              {c}
            </span>
          ))}
          <span className="text-orange-700 font-bold">{o.colors.length} màu</span>
        </span>,
      ],
      ['Hóa đơn xuất cho', o.invoice_company || '—'],
      [
        'Ngày cần trục',
        o.needed_by ? (
          <span className={late ? 'text-red-700 font-bold' : ''}>
            {formatDateVN(o.needed_by)}
            {late && ' (đã quá ngày)'}
          </span>
        ) : (
          '—'
        ),
      ],
      ['Ghi chú', o.note ? <span className="whitespace-pre-wrap">{o.note}</span> : '—'],
    ];

    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xl font-bold text-slate-900 break-words">{o.name}</h3>
            <div className="text-[13px] text-slate-600 mt-0.5">
              Đơn số {o.order_no} · <strong className="text-slate-900">{senderLabel(o)}</strong> gửi lúc{' '}
              {dateTime(o.created_at)}
              {o.revised_at && (
                <strong className="text-rose-700"> · Đã sửa lúc {dateTime(o.revised_at)}</strong>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canSend && (
              <button
                onClick={() => setForm({ order: null, duplicateFrom: o })}
                title="Tạo đơn mới điền sẵn thông số của đơn này (cần chọn file thiết kế mới)"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-[14px] font-bold cursor-pointer"
              >
                <Copy className="w-4 h-4 text-orange-600" />
                Nhân bản
              </button>
            )}
            <button
              onClick={() => copyMessage(o)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[14px] font-bold cursor-pointer"
            >
              <ClipboardCopy className="w-4 h-4" />
              Copy tin nhắn
            </button>
          </div>
        </div>

        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          {o.status === 'cancelled' ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] text-slate-700">
                <StatusBadge status="cancelled" /> lúc {dateTime(o.status_at)}
              </span>
              {canSend && (
                <span className="flex gap-2">
                  <button
                    onClick={() => changeStatus(o, 'new')}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-[13px] font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Mở lại đơn
                  </button>
                  <button
                    onClick={() => removeOrder(o)}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[13px] font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa hẳn
                  </button>
                </span>
              )}
            </div>
          ) : (
            <>
              <ol className="grid grid-cols-4 gap-2">
                {CYLINDER_STEPS.map((s, i) => {
                  const done = i <= stepIdx;
                  return (
                    <li key={s} aria-current={i === stepIdx ? 'step' : undefined}>
                      <div className={`h-1.5 rounded-full mb-1.5 ${done ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                      <div
                        className={`text-[13px] flex items-center gap-1 ${
                          i === stepIdx ? 'font-bold text-slate-900' : done ? 'text-slate-700' : 'text-slate-500'
                        }`}
                      >
                        {done && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        {CYLINDER_STATUS[s].label}
                      </div>
                      {i === stepIdx && i > 0 && (
                        <div className="text-[12px] text-slate-600">{dateTime(o.status_at)}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
              {seesEveryone && (next || prev) && (
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {next && (
                    <button
                      onClick={() => changeStatus(o, next)}
                      disabled={busy !== null}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[14px] font-bold cursor-pointer disabled:opacity-60 ${
                        isOwner
                          ? 'bg-white border border-emerald-600 text-emerald-800 hover:bg-emerald-50'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {busy === next ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      {NEXT_LABEL[next]}
                    </button>
                  )}
                  {prev && (
                    <button
                      onClick={() => changeStatus(o, prev)}
                      disabled={busy !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-slate-600 hover:bg-slate-200 text-[13px] font-semibold cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      Bấm nhầm, quay lại "{CYLINDER_STATUS[prev].label}"
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
          {isImageDesign(o) ? (
            <ImageIcon className="w-8 h-8 text-rose-600 shrink-0" />
          ) : (
            <FileText className="w-8 h-8 text-rose-600 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-slate-900 truncate" title={o.file_name}>
              {o.file_name}
            </div>
            <div className="text-[13px] text-slate-600">File thiết kế · {formatFileSize(o.file_size)}</div>
          </div>
          <button
            onClick={() => openFile(o)}
            disabled={busy !== null}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-[14px] font-bold cursor-pointer"
          >
            {busy === 'view' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
            Xem file
          </button>
          <button
            onClick={() => saveFile(o)}
            disabled={busy !== null}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-[14px] font-bold cursor-pointer"
          >
            {busy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Tải về
          </button>
        </div>

        <dl className="text-[14.5px]">
          {specs.map(([label, value], i) => (
            <div key={label} className={`grid grid-cols-[180px_1fr] gap-4 px-6 py-2.5 ${i % 2 ? 'bg-slate-50' : ''}`}>
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-slate-900 font-semibold min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>

        {canSend && o.status !== 'cancelled' && (
          <div className="px-6 py-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                onClick={() => setForm({ order: o })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[13px] font-semibold cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" /> Sửa đơn
              </button>
            )}
            {canCancel && (
              <button
                onClick={() => cancelOrder(o)}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[13px] font-semibold cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" /> Hủy đơn
              </button>
            )}
            {!canEdit && (
              <span className="text-[13px] text-slate-600">
                {isOwner
                  ? 'Trục đã đặt nên đơn không sửa được nữa.'
                  : 'Trục đã đặt nên đơn không sửa hay hủy được nữa. Cần đổi thì liên hệ người phụ trách.'}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Cylinder className="w-5 h-5 text-orange-600" />
              Đặt trục in
            </h2>
            <p className="text-[13px] text-slate-600 mt-0.5">
              {isOwner
                ? 'Bạn và người phụ trách xem mọi đơn, người gửi chỉ xem đơn của mình.'
                : role === 'buyer'
                  ? 'Bạn xem được đơn của mọi người gửi.'
                  : 'Đơn của bạn chỉ có bạn, người quản lý và người phụ trách mua trục xem được.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Kiểm tra và tải đơn trục in mới nhất ngay lập tức"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 text-slate-700 text-[13.5px] font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-orange-600' : ''}`} />
              Làm mới
            </button>
            {isOwner && (
              <button
                onClick={() => setPeopleModal(true)}
                disabled={!people}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-[14px] font-semibold cursor-pointer"
              >
                <UserCog className="w-4 h-4 text-orange-600" />
                {buyer ? (
                  <span>
                    Phụ trách: <strong>{buyer.full_name || buyer.username}</strong> · {people?.senderIds.length} người gửi
                  </span>
                ) : (
                  'Quản lý người dùng'
                )}
              </button>
            )}
            {canSend && (
              <button
                onClick={() => setForm({ order: null })}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[14px] font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Đặt trục mới
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((f) => {
            const count = filtered.filter((o) => matches(o, f.id)).length;
            return (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                  filter === f.id ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label} ({count})
              </button>
            );
          })}
          <div className="relative w-72 ml-auto">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => setFilterField({ query: e.target.value })}
              aria-label="Tìm đơn trục in"
              placeholder={seesEveryone ? 'Tìm #số đơn, mẫu, màu, người gửi...' : 'Tìm #số đơn, tên mẫu, mã màu...'}
              className="w-full pl-9 pr-8 py-1.5 text-[14px] bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-orange-500"
            />
            {filters.query && (
              <button
                type="button"
                onClick={() => setFilterField({ query: '' })}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Management filters */}
      <div className="bg-white border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center gap-2 shrink-0">
        {seesEveryone && (
          <select
            aria-label="Lọc theo người gửi"
            value={filters.senderId}
            onChange={(e) => setFilterField({ senderId: e.target.value })}
            className={`${SELECT} max-w-[240px]`}
          >
            <option value="">Mọi người gửi ({orders.length})</option>
            {senders.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label} ({x.count})
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Lọc theo thời gian gửi"
          value={filters.days}
          onChange={(e) => setFilterField({ days: Number(e.target.value) })}
          className={SELECT}
        >
          {PERIODS.map((x) => (
            <option key={x.days} value={x.days}>
              {x.label}
            </option>
          ))}
        </select>
        <button
          onClick={() => setFilterField({ lateOnly: !filters.lateOnly })}
          aria-pressed={filters.lateOnly}
          className={`px-3 py-1.5 rounded-lg border text-[13px] font-semibold cursor-pointer ${
            filters.lateOnly
              ? 'bg-red-600 border-red-600 text-white'
              : lateCount > 0
                ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          Quá ngày cần ({lateCount})
        </button>
        {isFiltered && (
          <button
            onClick={() => setFilters({ ...NO_CYLINDER_FILTERS, sort: filters.sort })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Xóa lọc
          </button>
        )}
        <div className="flex items-center gap-2 ml-auto">
          <button
            onClick={exportVisible}
            disabled={visible.length === 0}
            title="Xuất các đơn trục in đang lọc ra file Excel (.xlsx)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 text-[13px] font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Xuất Excel ({visible.length})
          </button>
          <select
            aria-label="Sắp xếp"
            value={filters.sort}
            onChange={(e) => setFilterField({ sort: e.target.value as CylinderSort })}
            className={SELECT}
          >
            {SORTS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-950 px-6 py-2 text-[13px] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          {error}
        </div>
      )}
      {isOwner && people && !buyer?.is_active && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-950 px-6 py-2 text-[13px] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            {buyer
              ? 'Tài khoản của người phụ trách đang bị khóa nên họ không xem được đơn.'
              : 'Chưa có người phụ trách mua trục, nên chưa ai nhận đơn.'}{' '}
            <button onClick={() => setPeopleModal(true)} className="font-bold underline cursor-pointer">
              Chọn người phụ trách
            </button>
          </span>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-600 gap-2 p-6 text-center">
          {loaded ? (
            <>
              <Cylinder className="w-10 h-10 text-slate-300" />
              <div className="text-[15px] font-semibold text-slate-800">
                {orders.length === 0 ? 'Chưa có đơn trục in nào' : 'Không có đơn nào khớp'}
              </div>
              <p className="text-[13px]">
                {orders.length > 0
                  ? 'Thử chọn trạng thái khác hoặc bấm "Xóa lọc".'
                  : canSend
                    ? 'Bấm "Đặt trục mới" để gửi thông tin và file thiết kế.'
                    : 'Khi có đơn mới, app sẽ báo cho bạn.'}
              </p>
            </>
          ) : (
            !error && <Loader2 className="w-6 h-6 animate-spin text-orange-600" />
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          <ul
            ref={listRef}
            className="w-[340px] shrink-0 overflow-y-auto border-r border-slate-200 bg-white divide-y divide-slate-100"
          >
            {visible.map((o) => {
              const late = isLateOrder(o);
              const imgFile = isImageDesign(o);
              return (
                <li key={o.id} data-order-id={o.id}>
                  <button
                    onClick={() => setSelectedId(o.id)}
                    aria-current={selected?.id === o.id ? 'true' : undefined}
                    className={`w-full text-left px-4 py-3 border-l-4 transition cursor-pointer ${
                      selected?.id === o.id ? 'border-orange-600 bg-orange-50' : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 flex items-baseline gap-1.5">
                        <span className="text-[11.5px] font-mono font-bold text-slate-500 shrink-0">#{o.order_no}</span>
                        <span className="text-[14.5px] font-bold text-slate-900 break-words min-w-0">{o.name}</span>
                      </span>
                      <StatusBadge status={o.status} />
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-700 mt-1">
                      <span className="font-medium">
                        {formatBagSize(o)} cm · {o.colors.length} màu
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold">
                        {imgFile ? 'Ảnh' : 'PDF'}
                      </span>
                      {o.revised_at && (
                        <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[11px] font-bold">
                          Đã sửa
                        </span>
                      )}
                    </span>
                    {seesEveryone && (
                      <span className="flex items-center gap-1 text-[12.5px] text-slate-700 mt-0.5">
                        <User className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                        <span className="truncate">{senderLabel(o)}</span>
                      </span>
                    )}
                    <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500 mt-0.5">
                      <span>Gửi {formatDateVN(o.created_at)}</span>
                      {o.needed_by && (
                        <span className={late ? 'text-red-700 font-bold' : ''}>· Cần {formatDateVN(o.needed_by)}</span>
                      )}
                      {late && (
                        <span className="px-1.5 py-0.2 rounded bg-red-600 text-white text-[10.5px] font-bold">
                          Quá hạn
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex-1 min-w-0 overflow-y-auto p-5">{selected && renderDetail(selected)}</div>
        </div>
      )}

      {form && (
        <CylinderForm
          order={form.order}
          duplicateFrom={form.duplicateFrom}
          orders={orders}
          onSaved={handleSaved}
          onConflict={async () => {
            setForm(null);
            await onRefresh();
            onToast(
              'Đơn vừa được người khác thay đổi. App đã tải lại bản mới nhất, bạn kiểm tra lại trước khi sửa.',
              'error'
            );
          }}
          onClose={() => setForm(null)}
        />
      )}

      {confirmAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => busy === null && setConfirmAction(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cylinder-confirm-title"
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 bg-rose-50 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <h3 id="cylinder-confirm-title" className="text-base font-bold text-slate-900">
                {confirmAction.kind === 'cancel' ? 'Xác nhận hủy đơn trục in' : 'Xác nhận xóa vĩnh viễn đơn'}
              </h3>
            </div>
            <div className="px-6 py-4 text-[14px] text-slate-700 space-y-2">
              <p>
                {confirmAction.kind === 'cancel' ? (
                  <>
                    Hủy đơn trục in <strong>"{confirmAction.order.name}"</strong>? Người phụ trách mua trục sẽ thấy đơn
                    đã hủy (bạn vẫn có thể mở lại sau).
                  </>
                ) : (
                  <>
                    Xóa hẳn đơn <strong>"{confirmAction.order.name}"</strong> và file thiết kế đính kèm? Thao tác này
                    không khôi phục lại được.
                  </>
                )}
              </p>
            </div>
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busy !== null}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-[13.5px] font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Quay lại
              </button>
              <button
                type="button"
                autoFocus
                onClick={executeConfirmAction}
                disabled={busy !== null}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[13.5px] font-bold cursor-pointer"
              >
                {busy !== null && <Loader2 className="w-4 h-4 animate-spin" />}
                {confirmAction.kind === 'cancel' ? 'Xác nhận hủy đơn' : 'Xóa vĩnh viễn'}
              </button>
            </div>
          </div>
        </div>
      )}

      {peopleModal && people && (
        <CylinderPeopleModal
          people={people}
          ownerId={userId}
          orders={orders}
          onClose={() => {
            setPeopleModal(false);
            // A save that failed halfway may still have changed something
            loadPeople();
          }}
          onSaved={() => {
            setPeopleModal(false);
            onToast('Đã lưu người dùng Đặt trục in.');
            loadPeople();
          }}
        />
      )}

      {preview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`File thiết kế ${preview.order.file_name}`}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="min-w-0 mr-auto">
                <h3 className="text-[15px] font-bold text-slate-900 truncate">{preview.order.file_name}</h3>
                <div className="text-[12px] text-slate-500">
                  {formatFileSize(preview.order.file_size)}
                  {preview.isImage && ' · Phím tắt: +/- phóng thu, R xoay 90°, 0 vừa màn hình, Ctrl+Cuộn'}
                </div>
              </div>
              {preview.isImage && (
                <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-0.5 shrink-0">
                  <button
                    onClick={() => stepPreviewZoom(-ZOOM_STEP)}
                    disabled={typeof previewZoom === 'number' && previewZoom <= MIN_ZOOM}
                    title="Thu nhỏ (-)"
                    aria-label="Thu nhỏ"
                    className="p-1.5 rounded-md text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="px-2 text-[12.5px] font-mono font-bold text-slate-700 min-w-[56px] text-center">
                    {previewZoom === 'fit' ? 'Vừa' : `${Math.round(previewZoom * 100)}%`}
                  </span>
                  <button
                    onClick={() => stepPreviewZoom(ZOOM_STEP)}
                    disabled={typeof previewZoom === 'number' && previewZoom >= MAX_ZOOM}
                    title="Phóng to (+)"
                    aria-label="Phóng to"
                    className="p-1.5 rounded-md text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <div className="w-px h-4 bg-slate-200 mx-0.5" />
                  <button
                    onClick={resetPreviewView}
                    disabled={previewZoom === 'fit' && previewRotate === 0}
                    title="Vừa màn hình (0)"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[12.5px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Vừa
                  </button>
                  <button
                    onClick={rotatePreview}
                    title="Xoay 90° theo chiều kim đồng hồ (R)"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[12.5px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Xoay
                  </button>
                </div>
              )}
              <button
                onClick={() => triggerDownload(preview.url, preview.order.file_name)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <Download className="w-4 h-4" />
                Tải về
              </button>
              <button
                autoFocus
                onClick={() => setPreview(null)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Order specs bar for quick artwork verification */}
            <div className="px-5 py-2 border-b border-orange-200/80 bg-orange-50/70 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-slate-800 shrink-0">
              <span className="font-bold text-slate-900">
                #{preview.order.order_no} · {preview.order.name}
              </span>
              <span>
                Kích thước: <strong className="font-mono">{formatBagSize(preview.order)} cm</strong>
              </span>
              {preview.order.film && (
                <span>
                  Màng: <strong>{preview.order.film}</strong>
                </span>
              )}
              <span className="flex flex-wrap items-center gap-1">
                <span>Màu ({preview.order.colors.length}):</span>
                {preview.order.colors.map((c) => (
                  <span key={c} className="px-1.5 py-0.2 rounded bg-slate-800 text-white text-[11.5px] font-bold">
                    {c}
                  </span>
                ))}
              </span>
            </div>

            {preview.isImage ? (
              <div
                onWheel={(e) => {
                  if (!e.ctrlKey) return;
                  e.preventDefault();
                  stepPreviewZoom(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
                }}
                className={`flex-1 min-h-0 bg-slate-100 ${
                  previewZoom === 'fit' ? 'p-4 flex items-center justify-center overflow-hidden' : 'overflow-auto p-6'
                }`}
              >
                {previewZoom === 'fit' ? (
                  <img
                    src={preview.url}
                    alt={preview.order.file_name}
                    onLoad={(e) =>
                      setImgNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                    }
                    onClick={() => setPreviewZoom(1.5)}
                    style={{ transform: previewRotate ? `rotate(${previewRotate}deg)` : undefined }}
                    className={`${
                      previewRotate % 180 === 90 ? 'max-w-[70vh] max-h-[78vw]' : 'max-w-full max-h-full'
                    } object-contain cursor-zoom-in rounded shadow-sm bg-white transition-transform`}
                  />
                ) : (
                  (() => {
                    const swapped = previewRotate % 180 === 90;
                    const scaledW = imgNatural ? Math.round(imgNatural.w * previewZoom) : undefined;
                    const scaledH = imgNatural ? Math.round(imgNatural.h * previewZoom) : undefined;
                    const boxW = swapped ? scaledH : scaledW;
                    const boxH = swapped ? scaledW : scaledH;
                    return (
                      <div className="min-w-full min-h-full flex items-center justify-center">
                        <div
                          style={boxW && boxH ? { width: boxW, height: boxH } : undefined}
                          className="relative flex items-center justify-center shrink-0"
                        >
                          <img
                            src={preview.url}
                            alt={preview.order.file_name}
                            onLoad={(e) =>
                              setImgNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                            }
                            onClick={resetPreviewView}
                            style={{
                              width: scaledW,
                              height: scaledH,
                              maxWidth: 'none',
                              transform: previewRotate ? `rotate(${previewRotate}deg)` : undefined,
                            }}
                            className="cursor-zoom-out rounded shadow-md bg-white"
                          />
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            ) : (
              <iframe
                src={preview.url}
                title={preview.order.file_name}
                className="flex-1 w-full border-0 bg-slate-100"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
