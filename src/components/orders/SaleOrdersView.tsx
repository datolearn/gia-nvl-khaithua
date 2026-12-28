import React, { useMemo, useState } from 'react';
import {
  Lock,
  Plus,
  Upload,
  Download,
  RefreshCw,
  Search,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Ship,
  Wallet,
  Package,
  Copy,
  Edit3,
  Trash2,
  Columns,
  X,
  Factory,
} from 'lucide-react';
import type {
  SaleCurrency,
  SaleOrder,
  SaleOrderInput,
  SalePayment,
  SalePaymentInput,
  SaleShipment,
  SaleShipmentInput,
} from '@/types';
import {
  PAYMENT_STATUS_META,
  PRODUCTION_STATUS_OPTIONS,
  SHIPMENT_STATUS_OPTIONS,
  computeOrderSchedule,
  computePaymentSummary,
  exportSaleOrdersWorkbook,
  formatSaleMoney,
  formatShortDateVN,
  productionStatusBadgeClass,
  todayIsoLocal,
  type OrderScheduleState,
  type ParsedSaleWorkbook,
} from '@/lib/saleOrders';
import {
  deleteSaleOrder,
  deleteSalePayment,
  deleteSaleShipment,
  importSaleWorkbookBatch,
  saveSaleOrder,
  saveSalePayment,
  saveSaleShipment,
} from '@/lib/saleOrderService';
import { removeVietnameseTones } from '@/lib/text';
import {
  SaleImportExcelModal,
  SaleOrderFormModal,
  SalePaymentFormModal,
  SaleShipmentFormModal,
} from './SaleOrderModals';

interface SaleOrdersViewProps {
  userId: string;
  ownerLabel: string;
  orders: SaleOrder[];
  shipments: SaleShipment[];
  payments: SalePayment[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onPutOrder: (saved: SaleOrder | null, removedId?: string) => void;
  onPutShipment: (saved: SaleShipment | null, removedId?: string) => void;
  onPutPayment: (saved: SalePayment | null, removedId?: string) => void;
  onToast: (msg: string, tone?: 'ok' | 'error') => void;
}

type SubTab = 'production' | 'shipping' | 'payment';
type ScheduleFilter = 'ALL' | OrderScheduleState | 'active';

export const SaleOrdersView: React.FC<SaleOrdersViewProps> = ({
  userId,
  ownerLabel,
  orders,
  shipments,
  payments,
  loading,
  error,
  onRefresh,
  onPutOrder,
  onPutShipment,
  onPutPayment,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('production');
  const [selectedCustomer, setSelectedCustomer] = useState<string>('ALL');
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('ALL');
  const [ctnFilter, setCtnFilter] = useState<string>('ALL');
  const [payFilter, setPayFilter] = useState<'ALL' | 'unpaid' | 'deposit_paid' | 'paid' | 'overdue'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [fullColumns, setFullColumns] = useState(false);

  // Modals
  const [orderModal, setOrderModal] = useState<{
    open: boolean;
    editing?: SaleOrder | null;
    duplicateFrom?: SaleOrder | null;
  }>({ open: false });
  const [shipModal, setShipModal] = useState<{
    open: boolean;
    editing?: SaleShipment | null;
    duplicateFrom?: SaleShipment | null;
  }>({ open: false });
  const [payModal, setPayModal] = useState<{ open: boolean; editing?: SalePayment | null }>({ open: false });
  const [importOpen, setImportOpen] = useState(false);

  const today = todayIsoLocal();

  // All customer names across all 3 trackers for autocomplete & pills
  const allCustomers = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => o.customer_name && set.add(o.customer_name));
    shipments.forEach((s) => s.customer_name && set.add(s.customer_name));
    payments.forEach((p) => p.customer_name && set.add(p.customer_name));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [orders, shipments, payments]);

  const orderCustomers = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      map.set(o.customer_name, (map.get(o.customer_name) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [orders]);

  // Precompute schedules + KPI stats
  const ordersWithSched = useMemo(
    () => orders.map((o) => ({ order: o, sched: computeOrderSchedule(o, today) })),
    [orders, today]
  );

  const kpi = useMemo(() => {
    let activeCount = 0;
    let activeQty = 0;
    let delayCount = 0;
    let dueSoonCount = 0;
    let shippedCount = 0;

    for (const { order, sched } of ordersWithSched) {
      if (sched.state === 'shipped') {
        shippedCount++;
      } else {
        activeCount++;
        activeQty += order.qty ?? 0;
        if (sched.state === 'delay') delayCount++;
        else if (sched.state === 'due_soon') dueSoonCount++;
      }
    }

    const activeShipments = shipments.filter((s) => !/đã xuất|loaded/i.test(s.status)).length;

    const unpaidByCurrency = new Map<SaleCurrency, number>();
    let overduePayments = 0;
    for (const p of payments) {
      const { balance, isOverdue } = computePaymentSummary(p, today);
      if (balance > 0) {
        unpaidByCurrency.set(p.currency, (unpaidByCurrency.get(p.currency) ?? 0) + balance);
      }
      if (isOverdue) overduePayments++;
    }

    return {
      activeCount,
      activeQty,
      delayCount,
      dueSoonCount,
      shippedCount,
      activeShipments,
      unpaidByCurrency,
      overduePayments,
    };
  }, [ordersWithSched, shipments, payments, today]);

  const tokens = useMemo(
    () => removeVietnameseTones(searchQuery).toLowerCase().split(/\s+/).filter(Boolean),
    [searchQuery]
  );

  // Filtered Production Orders
  const filteredOrders = useMemo(() => {
    return ordersWithSched.filter(({ order, sched }) => {
      if (selectedCustomer !== 'ALL' && order.customer_name !== selectedCustomer) return false;
      if (scheduleFilter === 'active' && sched.state === 'shipped') return false;
      else if (scheduleFilter !== 'ALL' && scheduleFilter !== 'active' && sched.state !== scheduleFilter) return false;
      if (tokens.length > 0) {
        const hay = removeVietnameseTones(
          `${order.customer_name} ${order.po_number} ${order.product} ${order.production_status} ${order.ship_booking} ${order.packing_status} ${order.note}`
        ).toLowerCase();
        for (const t of tokens) if (!hay.includes(t)) return false;
      }
      return true;
    });
  }, [ordersWithSched, selectedCustomer, scheduleFilter, tokens]);

  // Filtered Shipments
  const filteredShipments = useMemo(() => {
    return shipments.filter((s) => {
      if (selectedCustomer !== 'ALL' && s.customer_name !== selectedCustomer) return false;
      if (ctnFilter !== 'ALL' && s.ctn_type.toUpperCase() !== ctnFilter) return false;
      if (tokens.length > 0) {
        const hay = removeVietnameseTones(
          `${s.customer_name} ${s.po_so} ${s.booking_no} ${s.forwarder} ${s.pod} ${s.status} ${s.note}`
        ).toLowerCase();
        for (const t of tokens) if (!hay.includes(t)) return false;
      }
      return true;
    });
  }, [shipments, selectedCustomer, ctnFilter, tokens]);

  // Filtered Payments
  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (selectedCustomer !== 'ALL' && p.customer_name !== selectedCustomer) return false;
      const { isOverdue } = computePaymentSummary(p, today);
      if (payFilter === 'overdue' && !isOverdue) return false;
      else if (payFilter !== 'ALL' && payFilter !== 'overdue' && p.status !== payFilter) return false;
      if (tokens.length > 0) {
        const hay = removeVietnameseTones(
          `${p.customer_name} ${p.po_invoice} ${p.payment_term} ${p.note}`
        ).toLowerCase();
        for (const t of tokens) if (!hay.includes(t)) return false;
      }
      return true;
    });
  }, [payments, selectedCustomer, payFilter, tokens, today]);

  // Handlers
  const handleSaveOrder = async (input: SaleOrderInput, existingId?: string) => {
    const saved = await saveSaleOrder(
      { ...input, sort_order: existingId ? undefined : orders.length + 1 },
      existingId
    );
    onPutOrder(saved);
    onToast(existingId ? `Đã cập nhật PO ${saved.po_number}` : `Đã thêm PO ${saved.po_number}`);
  };

  const handleQuickOrderStatus = async (order: SaleOrder, nextStatus: string) => {
    try {
      const saved = await saveSaleOrder({ ...order, production_status: nextStatus }, order.id);
      onPutOrder(saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không đổi được trạng thái', 'error');
    }
  };

  const handleDeleteOrder = async (order: SaleOrder) => {
    if (!window.confirm(`Xóa đơn hàng ${order.po_number} (${order.customer_name})?`)) return;
    try {
      await deleteSaleOrder(order.id);
      onPutOrder(null, order.id);
      onToast(`Đã xóa PO ${order.po_number}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa đơn hàng', 'error');
    }
  };

  const handleSaveShipment = async (input: SaleShipmentInput, existingId?: string) => {
    const saved = await saveSaleShipment(
      { ...input, sort_order: existingId ? undefined : shipments.length + 1 },
      existingId
    );
    onPutShipment(saved);
    onToast(existingId ? 'Đã cập nhật lịch tàu' : 'Đã thêm lịch tàu mới');
  };

  const handleQuickShipStatus = async (s: SaleShipment, nextStatus: string) => {
    try {
      const saved = await saveSaleShipment({ ...s, status: nextStatus }, s.id);
      onPutShipment(saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không đổi được trạng thái tàu', 'error');
    }
  };

  const handleDeleteShipment = async (s: SaleShipment) => {
    if (!window.confirm(`Xóa lịch tàu ${s.po_so || s.booking_no} (${s.customer_name})?`)) return;
    try {
      await deleteSaleShipment(s.id);
      onPutShipment(null, s.id);
      onToast('Đã xóa lịch tàu');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa lịch tàu', 'error');
    }
  };

  const handleSavePayment = async (input: SalePaymentInput, existingId?: string) => {
    const saved = await saveSalePayment(
      { ...input, sort_order: existingId ? undefined : payments.length + 1 },
      existingId
    );
    onPutPayment(saved);
    onToast(existingId ? 'Đã cập nhật thanh toán' : 'Đã thêm khoản thanh toán mới');
  };

  const handleMarkPaid = async (p: SalePayment) => {
    try {
      const saved = await saveSalePayment(
        { ...p, status: 'paid', paid_date: p.paid_date || today },
        p.id
      );
      onPutPayment(saved);
      onToast(`Đã đánh dấu thanh toán đủ cho ${p.po_invoice || p.customer_name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể cập nhật thanh toán', 'error');
    }
  };

  const handleDeletePayment = async (p: SalePayment) => {
    if (!window.confirm(`Xóa khoản thanh toán ${p.po_invoice || p.customer_name}?`)) return;
    try {
      await deleteSalePayment(p.id);
      onPutPayment(null, p.id);
      onToast('Đã xóa khoản thanh toán');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa khoản thanh toán', 'error');
    }
  };

  const handleImportWorkbook = async (parsed: ParsedSaleWorkbook, replaceExisting: boolean) => {
    await importSaleWorkbookBatch({
      orders: parsed.orders,
      shipments: parsed.shipments,
      payments: parsed.payments,
      replaceExisting,
      userId,
    });
    await onRefresh();
    onToast(
      `Đã nhập ${parsed.orders.length} đơn SX, ${parsed.shipments.length} lịch tàu, ${parsed.payments.length} thanh toán!`
    );
  };

  const openAddForCurrentTab = () => {
    if (subTab === 'production') {
      setOrderModal({
        open: true,
        editing: null,
        duplicateFrom: null,
      });
    } else if (subTab === 'shipping') {
      setShipModal({ open: true, editing: null, duplicateFrom: null });
    } else {
      setPayModal({ open: true, editing: null });
    }
  };

  const unpaidSummaryText = useMemo(() => {
    if (kpi.unpaidByCurrency.size === 0) return '0';
    return Array.from(kpi.unpaidByCurrency.entries())
      .map(([cur, amt]) => formatSaleMoney(amt, cur))
      .join(' · ');
  }, [kpi.unpaidByCurrency]);

  const renderDelayBadge = (sched: ReturnType<typeof computeOrderSchedule>) => {
    if (sched.state === 'shipped') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" /> Đã xuất
        </span>
      );
    }
    if (sched.state === 'delay') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-300 whitespace-nowrap">
          <AlertTriangle className="w-3 h-3" /> {sched.label}
        </span>
      );
    }
    if (sched.state === 'due_soon') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
          <Clock className="w-3 h-3" /> {sched.label}
        </span>
      );
    }
    if (sched.state === 'on_time') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
          ON TIME
        </span>
      );
    }
    return <span className="text-[11px] text-slate-400">Chưa ETD</span>;
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Top Toolbar & KPI Summary */}
      <div className="bg-white border-b border-slate-200 px-5 py-3.5 space-y-3 shrink-0">
        {/* Row 1: Title + Privacy Badge + Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold text-slate-900">Sổ Theo Dõi Đơn Hàng Cá Nhân</h2>
            <span
              title="Bảo mật tuyệt đối cấp cơ sở dữ liệu (RLS): chỉ tài khoản đang đăng nhập mới xem và sửa được đơn của chính mình, kể cả Admin cũng không thấy."
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              Riêng tư · Chỉ mình bạn ({ownerLabel}) thấy
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAddForCurrentTab}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {subTab === 'production'
                ? 'Thêm PO mới'
                : subTab === 'shipping'
                ? 'Thêm lịch tàu'
                : 'Thêm thanh toán'}
            </button>

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel
            </button>

            <button
              type="button"
              onClick={() => exportSaleOrdersWorkbook(orders, shipments, payments, ownerLabel)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
              title="Xuất toàn bộ ra file Excel (mỗi khách 1 sheet + Shipping + Payment)"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất Excel
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition cursor-pointer"
              title="Tải lại dữ liệu"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        {/* Row 2: 4 Clickable Live KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setSubTab('production');
              setScheduleFilter('active');
            }}
            className="text-left p-3 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-blue-800">
              <span>Đơn đang sản xuất</span>
              <Factory className="w-4 h-4 text-blue-600" />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-blue-950 font-mono">{kpi.activeCount}</span>
              <span className="text-xs text-blue-700 font-semibold">
                PO · {kpi.activeQty.toLocaleString('vi-VN')} pcs
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('production');
              setScheduleFilter('delay');
            }}
            className={`text-left p-3 rounded-xl border transition cursor-pointer ${
              kpi.delayCount > 0
                ? 'border-rose-300 bg-rose-50 hover:bg-rose-100/70'
                : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
            }`}
          >
            <div
              className={`flex items-center justify-between text-xs font-bold ${
                kpi.delayCount > 0 ? 'text-rose-800' : 'text-slate-600'
              }`}
            >
              <span>Cảnh báo Trễ ETD (DELAY)</span>
              <AlertTriangle className={`w-4 h-4 ${kpi.delayCount > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-2xl font-extrabold font-mono ${
                  kpi.delayCount > 0 ? 'text-rose-700' : 'text-slate-700'
                }`}
              >
                {kpi.delayCount}
              </span>
              <span className="text-xs text-slate-600 font-semibold">
                {kpi.dueSoonCount > 0 ? `+ ${kpi.dueSoonCount} sắp đến hạn (≤5 ngày)` : 'Bấm để lọc nhanh'}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('shipping')}
            className="text-left p-3 rounded-xl border border-cyan-200 bg-cyan-50/60 hover:bg-cyan-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-cyan-900">
              <span>Lịch tàu (Shipping Status)</span>
              <Ship className="w-4 h-4 text-cyan-600" />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-cyan-950 font-mono">{shipments.length}</span>
              <span className="text-xs text-cyan-800 font-semibold">
                lô · {kpi.activeShipments} đang xử lý
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('payment')}
            className="text-left p-3 rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
              <span>Công nợ chưa thu (Payment)</span>
              <Wallet className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-1 flex items-baseline gap-2 min-w-0">
              <span className="text-xl font-extrabold text-emerald-950 font-mono truncate">
                {unpaidSummaryText}
              </span>
              {kpi.overduePayments > 0 && (
                <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 shrink-0">
                  {kpi.overduePayments} quá hạn
                </span>
              )}
            </div>
          </button>
        </div>

        {/* Row 3: Sub-tabs + Search + View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setSubTab('production')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === 'production'
                  ? 'bg-[#1F3864] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Tiến độ Sản xuất ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('shipping')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === 'shipping'
                  ? 'bg-cyan-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Ship className="w-3.5 h-3.5" />
              Lịch tàu — Shipping ({shipments.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('payment')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === 'payment'
                  ? 'bg-emerald-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Thanh toán — Payment ({payments.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[240px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm PO, khách hàng, sản phẩm, booking..."
                className="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {subTab === 'production' && (
              <button
                type="button"
                onClick={() => setFullColumns((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  fullColumns
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
                title="Chuyển đổi giữa chế độ tổng quan gọn và đầy đủ 19 cột Excel"
              >
                <Columns className="w-3.5 h-3.5" />
                {fullColumns ? 'Đầy đủ 19 cột' : 'Chế độ Gọn'}
              </button>
            )}
          </div>
        </div>

        {/* Row 4: Customer Filter Pills & Context Filters */}
        {allCustomers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Khách hàng:</span>
            <button
              type="button"
              onClick={() => setSelectedCustomer('ALL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedCustomer === 'ALL'
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Tất cả
            </button>
            {(subTab === 'production'
              ? orderCustomers
              : allCustomers.map((name) => ({ name, count: 0 }))
            ).map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => setSelectedCustomer(c.name)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  selectedCustomer === c.name
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.name}
                {c.count > 0 && (
                  <span
                    className={`ml-1 font-normal ${
                      selectedCustomer === c.name ? 'text-blue-200' : 'text-slate-400'
                    }`}
                  >
                    ({c.count})
                  </span>
                )}
              </button>
            ))}

            {subTab === 'production' && (
              <div className="ml-auto flex flex-wrap items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: 'Mọi tiến độ' },
                    { key: 'delay', label: 'Trễ hạn' },
                    { key: 'due_soon', label: 'Sắp đến hạn' },
                    { key: 'active', label: 'Đang chạy' },
                    { key: 'shipped', label: 'Đã xuất' },
                  ] as { key: ScheduleFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setScheduleFilter(f.key)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      scheduleFilter === f.key
                        ? f.key === 'delay'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {subTab === 'shipping' && (
              <div className="ml-auto flex items-center gap-1">
                {(['ALL', 'FCL', 'LCL', 'AIR'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setCtnFilter(t)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      ctnFilter === t
                        ? 'bg-cyan-700 text-white border-cyan-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {t === 'ALL' ? 'Tất cả loại cont' : t}
                  </button>
                ))}
              </div>
            )}

            {subTab === 'payment' && (
              <div className="ml-auto flex items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: 'Tất cả' },
                    { key: 'unpaid', label: 'Chưa TT' },
                    { key: 'deposit_paid', label: 'Đã cọc' },
                    { key: 'overdue', label: 'Quá hạn' },
                    { key: 'paid', label: 'Đã TT đủ' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setPayFilter(f.key)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      payFilter === f.key
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Offline / Error Banner */}
      {error && (
        <div className="mx-5 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Table Region */}
      <div className="flex-1 min-h-0 overflow-auto p-5 pt-3">
        {/* ======================== SUB-TAB 1: PRODUCTION ======================== */}
        {subTab === 'production' && (
          <>
            {orders.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 p-6 text-center">
                <Package className="w-11 h-11 text-slate-300 mb-2" />
                <div className="font-bold text-slate-800 text-base">
                  Sổ theo dõi đơn hàng của bạn đang trống
                </div>
                <p className="text-xs mt-1 max-w-md leading-relaxed">
                  Bạn có thể bấm <strong>Import Excel</strong> để nạp ngay file theo dõi nhiều khách hàng
                  (TRANSCO, KODIAK, Shipping Status...) hoặc bấm <strong>Thêm PO mới</strong> để tạo trực tiếp.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Upload className="w-4 h-4" /> Import file Excel cũ
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderModal({ open: true })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Thêm PO đầu tiên
                  </button>
                </div>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 text-slate-500">
                <div className="text-sm font-semibold text-slate-700">Không có PO nào khớp bộ lọc</div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomer('ALL');
                    setScheduleFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="mt-2 px-3 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold cursor-pointer"
                >
                  Xem tất cả đơn hàng
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full table-auto border-collapse text-[13px]">
                    <thead className="bg-[#1F3864] text-white text-[11px] uppercase sticky top-0 z-10">
                      <tr className="divide-x divide-white/15">
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Khách hàng</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">PO / Order No</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap min-w-[140px]">Sản phẩm</th>
                        <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Qty</th>

                        {fullColumns ? (
                          <>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Dệt</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">In</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Ép nhiệt</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">May</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">GC về</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Tem nhãn</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Phụ liệu</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Thùng</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Đóng gói</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Booking</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">CRD</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Req. ETD</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Kiểm hàng</th>
                            <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap bg-blue-900">
                              Fty ETD
                            </th>
                          </>
                        ) : (
                          <>
                            <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap min-w-[180px]">
                              Công đoạn SX
                            </th>
                            <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap min-w-[165px]">
                              Vật tư (Tem / Thùng)
                            </th>
                            <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap min-w-[130px]">
                              Đóng gói &amp; Bkg
                            </th>
                            <th className="px-3 py-2.5 text-center font-bold whitespace-nowrap">CRD</th>
                            <th className="px-3 py-2.5 text-center font-bold whitespace-nowrap bg-blue-900">
                              Factory ETD
                            </th>
                          </>
                        )}

                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Trạng thái SX</th>
                        <th className="px-3 py-2.5 text-center font-bold whitespace-nowrap">Cảnh báo</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredOrders.map(({ order, sched }) => {
                        const stageChips = [
                          order.weaving_start && `Dệt: ${order.weaving_start}`,
                          order.printing_start && `In: ${order.printing_start}`,
                          order.heat_seal_start && `Ép: ${order.heat_seal_start}`,
                          order.sewing_start && `May: ${order.sewing_start}`,
                          order.subcontract_return && `GC về: ${order.subcontract_return}`,
                        ].filter(Boolean) as string[];

                        const matChips = [
                          order.label_order && `Tem: ${order.label_order}`,
                          order.other_item_order && `PL: ${order.other_item_order}`,
                          order.carton_order && `Thùng: ${order.carton_order}`,
                        ].filter(Boolean) as string[];

                        return (
                          <tr
                            key={order.id}
                            className={`divide-x divide-slate-100 transition ${
                              sched.state === 'delay'
                                ? 'bg-rose-50/45 hover:bg-rose-50'
                                : 'even:bg-slate-50/70 hover:bg-blue-50/70'
                            }`}
                          >
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-100 text-xs font-bold">
                                {order.customer_name}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {order.po_number}
                            </td>
                            <td className="px-3 py-2.5 text-slate-800">
                              <div className="font-semibold leading-snug">{order.product || '—'}</div>
                              {order.note && (
                                <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]" title={order.note}>
                                  {order.note}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                              {order.qty !== null ? order.qty.toLocaleString('vi-VN') : '—'}
                            </td>

                            {fullColumns ? (
                              <>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.weaving_start || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.printing_start || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.heat_seal_start || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.sewing_start || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.subcontract_return || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.label_order || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.other_item_order || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.carton_order || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.packing_status || '—'}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.ship_booking || '—'}</td>
                                <td className="px-2.5 py-2 text-center font-mono text-xs whitespace-nowrap">{formatShortDateVN(order.crd_date)}</td>
                                <td className="px-2.5 py-2 text-center font-mono text-xs whitespace-nowrap">{formatShortDateVN(order.request_fty_etd)}</td>
                                <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">{order.inspection_date || '—'}</td>
                                <td className="px-2.5 py-2 text-center font-mono text-xs font-bold text-blue-900 bg-blue-50/40 whitespace-nowrap">
                                  {formatShortDateVN(order.factory_etd)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-2 text-xs">
                                  {stageChips.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {stageChips.map((c, i) => (
                                        <span
                                          key={i}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-medium"
                                        >
                                          {c}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-xs">
                                  {matChips.length > 0 ? (
                                    <div className="space-y-0.5">
                                      {matChips.map((m, i) => (
                                        <div key={i} className="text-[11.5px] text-slate-700 leading-tight">
                                          {m}
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-xs">
                                  {order.packing_status || order.ship_booking ? (
                                    <div className="space-y-0.5">
                                      {order.packing_status && (
                                        <div className="text-[11.5px] font-semibold text-slate-700">
                                          {order.packing_status}
                                        </div>
                                      )}
                                      {order.ship_booking && (
                                        <div className="text-[11px] text-cyan-800 font-semibold">
                                          Bkg: {order.ship_booking}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-center font-mono text-xs text-slate-700 whitespace-nowrap">
                                  <div>{formatShortDateVN(order.crd_date)}</div>
                                  {order.inspection_date && order.inspection_date !== '-' && (
                                    <div className="text-[10px] text-slate-400">QC: {order.inspection_date}</div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-center font-mono text-xs font-bold text-blue-900 bg-blue-50/40 whitespace-nowrap">
                                  {formatShortDateVN(order.factory_etd)}
                                </td>
                              </>
                            )}

                            <td className="px-2.5 py-2 whitespace-nowrap">
                              <select
                                value={order.production_status}
                                onChange={(e) => handleQuickOrderStatus(order, e.target.value)}
                                className={`text-xs font-bold px-2 py-1 rounded-lg border cursor-pointer focus:outline-none ${productionStatusBadgeClass(
                                  order.production_status
                                )}`}
                              >
                                <option value="">— Chưa bắt đầu —</option>
                                {PRODUCTION_STATUS_OPTIONS.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                                {order.production_status &&
                                  !(PRODUCTION_STATUS_OPTIONS as readonly string[]).includes(order.production_status) && (
                                    <option value={order.production_status}>{order.production_status}</option>
                                  )}
                              </select>
                            </td>

                            <td className="px-2.5 py-2 text-center whitespace-nowrap">
                              {renderDelayBadge(sched)}
                            </td>

                            <td className="px-2 py-2 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => setOrderModal({ open: true, editing: order })}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                                  title="Chỉnh sửa chi tiết PO"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOrderModal({ open: true, duplicateFrom: order })}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-100/70 transition cursor-pointer"
                                  title="Nhân bản nhanh PO này"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOrder(order)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  title="Xóa PO"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ======================== SUB-TAB 2: SHIPPING ======================== */}
        {subTab === 'shipping' && (
          <>
            {shipments.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 p-6 text-center">
                <Ship className="w-10 h-10 text-slate-300 mb-2" />
                <div className="font-bold text-slate-800">Chưa có lịch tàu (Shipping Status)</div>
                <p className="text-xs mt-1">Bấm <strong>Import Excel</strong> hoặc <strong>Thêm lịch tàu</strong> để bắt đầu theo dõi Booking &amp; Cutoff.</p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full table-auto border-collapse text-[13px]">
                    <thead className="bg-[#164E63] text-white text-[11px] uppercase sticky top-0 z-10">
                      <tr className="divide-x divide-white/15">
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Khách hàng</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">PO / SO</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Booking No</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Forwarder</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">POD</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Loại</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap bg-cyan-900">ETD</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">ETA Đích</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">CY / SI / VGM Cutoff</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">CRD / Loading</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Trạng thái</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredShipments.map((s) => (
                        <tr key={s.id} className="even:bg-slate-50/70 hover:bg-cyan-50/50 transition divide-x divide-slate-100">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-cyan-50 text-cyan-900 border border-cyan-200 text-xs font-bold">
                              {s.customer_name}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">{s.po_so || '—'}</td>
                          <td className="px-3 py-2.5 font-mono text-xs text-slate-800 whitespace-nowrap">{s.booking_no || '—'}</td>
                          <td className="px-3 py-2.5 text-xs font-medium text-slate-700 whitespace-nowrap">{s.forwarder || '—'}</td>
                          <td className="px-3 py-2.5 text-xs font-bold text-slate-800 whitespace-nowrap">{s.pod || '—'}</td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                s.ctn_type === 'LCL'
                                  ? 'bg-amber-100 text-amber-800'
                                  : s.ctn_type === 'AIR'
                                  ? 'bg-violet-100 text-violet-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {s.ctn_type}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono text-xs font-bold text-cyan-900 bg-cyan-50/40 whitespace-nowrap">
                            {formatShortDateVN(s.etd)}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-mono text-xs text-slate-600 whitespace-nowrap">
                            {formatShortDateVN(s.eta)}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {s.cy_cutoff || s.si_cutoff || s.vgm_cutoff ? (
                              <div className="space-y-0.5 text-[11px]">
                                {s.cy_cutoff && (
                                  <div>
                                    <strong className="text-rose-700">CY:</strong> {s.cy_cutoff}
                                  </div>
                                )}
                                {s.si_cutoff && (
                                  <div>
                                    <strong className="text-amber-700">SI:</strong> {s.si_cutoff}
                                  </div>
                                )}
                                {s.vgm_cutoff && (
                                  <div>
                                    <strong className="text-slate-600">VGM:</strong> {s.vgm_cutoff}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center text-xs whitespace-nowrap">
                            <div>{s.crd_date || '—'}</div>
                            {s.loading_date && (
                              <div className="text-[10.5px] text-emerald-700 font-semibold">Load: {s.loading_date}</div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap">
                            <select
                              value={s.status}
                              onChange={(e) => handleQuickShipStatus(s, e.target.value)}
                              className="text-xs font-bold px-2 py-1 rounded-lg border border-slate-300 bg-white cursor-pointer"
                            >
                              <option value="">— Chưa chọn —</option>
                              {SHIPMENT_STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                              {s.status && !(SHIPMENT_STATUS_OPTIONS as readonly string[]).includes(s.status) && (
                                <option value={s.status}>{s.status}</option>
                              )}
                            </select>
                          </td>
                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setShipModal({ open: true, editing: s })}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-cyan-700 hover:bg-cyan-100/70 transition cursor-pointer"
                                title="Sửa lịch tàu"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setShipModal({ open: true, duplicateFrom: s })}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-100/70 transition cursor-pointer"
                                title="Nhân bản lịch tàu"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteShipment(s)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Xóa"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ======================== SUB-TAB 3: PAYMENT ======================== */}
        {subTab === 'payment' && (
          <>
            {payments.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 p-6 text-center">
                <Wallet className="w-10 h-10 text-slate-300 mb-2" />
                <div className="font-bold text-slate-800">Chưa có theo dõi thanh toán (Payment Status)</div>
                <p className="text-xs mt-1">Bấm <strong>Thêm thanh toán</strong> để ghi nhận đặt cọc, hạn thanh toán và tự động tính công nợ còn lại.</p>
                <button
                  type="button"
                  onClick={() => setPayModal({ open: true })}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Thêm khoản thanh toán
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full table-auto border-collapse text-[13px]">
                    <thead className="bg-emerald-900 text-white text-[11px] uppercase sticky top-0 z-10">
                      <tr className="divide-x divide-white/15">
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Khách hàng</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">PO / Invoice</th>
                        <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Tổng giá trị</th>
                        <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Đã cọc</th>
                        <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap bg-emerald-950">Còn lại (Balance)</th>
                        <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Điều khoản</th>
                        <th className="px-3 py-2.5 text-center font-bold whitespace-nowrap">Hạn TT</th>
                        <th className="px-3 py-2.5 text-center font-bold whitespace-nowrap">Trạng thái</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPayments.map((p) => {
                        const { balance, isOverdue, daysOverdue } = computePaymentSummary(p, today);
                        const meta = PAYMENT_STATUS_META[p.status];
                        return (
                          <tr
                            key={p.id}
                            className={`divide-x divide-slate-100 transition ${
                              isOverdue ? 'bg-rose-50/50 hover:bg-rose-50' : 'even:bg-slate-50/70 hover:bg-emerald-50/50'
                            }`}
                          >
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-bold">
                                {p.customer_name}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-mono font-bold text-slate-900">{p.po_invoice || '—'}</div>
                              {p.note && <div className="text-[11px] text-slate-500">{p.note}</div>}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                              {formatSaleMoney(p.total_amount, p.currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                              <div>{formatSaleMoney(p.deposit_amount, p.currency)}</div>
                              {p.deposit_date && (
                                <div className="text-[10px] text-slate-400">{formatShortDateVN(p.deposit_date)}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-[14px] font-extrabold text-emerald-900 bg-emerald-50/40 whitespace-nowrap">
                              {formatSaleMoney(balance, p.currency)}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-700 whitespace-nowrap">{p.payment_term || '—'}</td>
                            <td className="px-3 py-2.5 text-center font-mono text-xs whitespace-nowrap">
                              <div className={isOverdue ? 'font-bold text-rose-700' : 'text-slate-700'}>
                                {formatShortDateVN(p.due_date)}
                              </div>
                              {isOverdue && (
                                <div className="text-[10px] font-bold text-rose-600">Quá {daysOverdue} ngày</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeCls}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                {p.status !== 'paid' && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkPaid(p)}
                                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-100 transition cursor-pointer"
                                    title="Đánh dấu đã thanh toán đủ"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setPayModal({ open: true, editing: p })}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-100/70 transition cursor-pointer"
                                  title="Sửa thanh toán"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePayment(p)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  title="Xóa"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modals */}
      {orderModal.open && (
        <SaleOrderFormModal
          initial={orderModal.editing}
          duplicateFrom={orderModal.duplicateFrom}
          defaultCustomer={selectedCustomer !== 'ALL' ? selectedCustomer : ''}
          existingCustomers={allCustomers}
          onSave={handleSaveOrder}
          onClose={() => setOrderModal({ open: false })}
        />
      )}

      {shipModal.open && (
        <SaleShipmentFormModal
          initial={shipModal.editing}
          duplicateFrom={shipModal.duplicateFrom}
          existingCustomers={allCustomers}
          onSave={handleSaveShipment}
          onClose={() => setShipModal({ open: false })}
        />
      )}

      {payModal.open && (
        <SalePaymentFormModal
          initial={payModal.editing}
          existingCustomers={allCustomers}
          onSave={handleSavePayment}
          onClose={() => setPayModal({ open: false })}
        />
      )}

      {importOpen && (
        <SaleImportExcelModal
          existingCount={orders.length + shipments.length + payments.length}
          onImport={handleImportWorkbook}
          onClose={() => setImportOpen(false)}
        />
      )}
    </div>
  );
};
