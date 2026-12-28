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
  Sparkles,
} from 'lucide-react';
import type {
  SaleCurrency,
  SaleOrder,
  SaleOrderInput,
  SalePayment,
  SalePaymentInput,
  SalePaymentStatus,
  SaleShipment,
  SaleShipmentInput,
} from '@/types';
import {
  CTN_TYPE_OPTIONS,
  PAYMENT_STATUS_META,
  PRODUCTION_STATUS_OPTIONS,
  SHIPMENT_STATUS_OPTIONS,
  computeOrderSchedule,
  computePaymentSummary,
  exportSaleOrdersWorkbook,
  formatSaleMoney,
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
import { InlineDateCell, InlineNumberCell, InlineTextCell } from './InlineCells';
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
  // Default ON so Sales can click & edit every Excel milestone column directly!
  const [fullColumns, setFullColumns] = useState(true);

  // Quick-add inline row drafts
  const [quickOrder, setQuickOrder] = useState({
    customer_name: '',
    po_number: '',
    product: '',
    qty: '',
    crd_date: '',
    factory_etd: '',
    production_status: '',
  });
  const [quickOrderSaving, setQuickOrderSaving] = useState(false);

  const [quickShip, setQuickShip] = useState({
    customer_name: '',
    po_so: '',
    booking_no: '',
    forwarder: '',
    pod: '',
    ctn_type: 'FCL',
    etd: '',
    cy_cutoff: '',
    status: '',
  });
  const [quickShipSaving, setQuickShipSaving] = useState(false);

  const [quickPay, setQuickPay] = useState({
    customer_name: '',
    po_invoice: '',
    currency: 'USD' as SaleCurrency,
    total_amount: '',
    deposit_amount: '',
    payment_term: '30% TT / 70% BL',
    due_date: '',
    status: 'unpaid' as SalePaymentStatus,
  });
  const [quickPaySaving, setQuickPaySaving] = useState(false);

  // Modals (for full-detail view / duplicate / Excel import)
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

    for (const { order, sched } of ordersWithSched) {
      if (sched.state !== 'shipped') {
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
      activeShipments,
      unpaidByCurrency,
      overduePayments,
    };
  }, [ordersWithSched, shipments, payments, today]);

  const tokens = useMemo(
    () => removeVietnameseTones(searchQuery).toLowerCase().split(/\s+/).filter(Boolean),
    [searchQuery]
  );

  // Filtered lists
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

  // Inline patch helpers (fast, quiet auto-save directly on the table!)
  const patchOrderField = async <K extends keyof SaleOrderInput>(
    order: SaleOrder,
    field: K,
    value: SaleOrderInput[K]
  ) => {
    if ((field === 'customer_name' || field === 'po_number') && !String(value ?? '').trim()) {
      onToast('Khách hàng và Số PO không được để trống', 'error');
      throw new Error('required');
    }
    try {
      const saved = await saveSaleOrder({ ...order, [field]: value }, order.id);
      onPutOrder(saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không lưu được thay đổi', 'error');
      throw err;
    }
  };

  const patchShipmentField = async <K extends keyof SaleShipmentInput>(
    s: SaleShipment,
    field: K,
    value: SaleShipmentInput[K]
  ) => {
    if (field === 'customer_name' && !String(value ?? '').trim()) {
      onToast('Tên khách hàng không được để trống', 'error');
      throw new Error('required');
    }
    try {
      const saved = await saveSaleShipment({ ...s, [field]: value }, s.id);
      onPutShipment(saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không lưu được thay đổi', 'error');
      throw err;
    }
  };

  const patchPaymentField = async <K extends keyof SalePaymentInput>(
    p: SalePayment,
    field: K,
    value: SalePaymentInput[K]
  ) => {
    if (field === 'customer_name' && !String(value ?? '').trim()) {
      onToast('Tên khách hàng không được để trống', 'error');
      throw new Error('required');
    }
    try {
      const nextPayload: SalePaymentInput = { ...p, [field]: value };
      if (field === 'status' && value === 'paid' && !nextPayload.paid_date) {
        nextPayload.paid_date = today;
      }
      const saved = await saveSalePayment(nextPayload, p.id);
      onPutPayment(saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không lưu được thay đổi', 'error');
      throw err;
    }
  };

  // Inline Quick-Add Submit Handlers
  const handleQuickAddOrder = async () => {
    const cust = (quickOrder.customer_name || (selectedCustomer !== 'ALL' ? selectedCustomer : '')).trim();
    const po = quickOrder.po_number.trim();
    if (!cust || !po) {
      onToast('Nhập ít nhất Khách hàng và Số PO để thêm nhanh', 'error');
      return;
    }
    const qtyClean = quickOrder.qty.replace(/[,\s.]/g, '');
    const qty = qtyClean === '' ? null : Number(qtyClean);
    if (qty !== null && (!Number.isFinite(qty) || qty < 0)) {
      onToast('Số lượng (Qty) phải là số hợp lệ', 'error');
      return;
    }
    setQuickOrderSaving(true);
    try {
      const saved = await saveSaleOrder({
        customer_name: cust,
        po_number: po,
        product: quickOrder.product.trim(),
        qty: qty !== null ? Math.round(qty) : null,
        weaving_start: '',
        printing_start: '',
        heat_seal_start: '',
        sewing_start: '',
        subcontract_return: '',
        label_order: '',
        other_item_order: '',
        carton_order: '',
        packing_status: '',
        ship_booking: '',
        crd_date: quickOrder.crd_date || null,
        request_fty_etd: null,
        inspection_date: '',
        factory_etd: quickOrder.factory_etd || null,
        production_status: quickOrder.production_status.trim(),
        note: '',
        sort_order: orders.length + 1,
      });
      onPutOrder(saved);
      setQuickOrder((prev) => ({
        ...prev,
        customer_name: selectedCustomer !== 'ALL' ? selectedCustomer : prev.customer_name,
        po_number: '',
        product: '',
        qty: '',
        crd_date: '',
        factory_etd: '',
        production_status: '',
      }));
      onToast(`Đã thêm nhanh PO ${saved.po_number}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thêm được PO mới', 'error');
    } finally {
      setQuickOrderSaving(false);
    }
  };

  const handleQuickAddShipment = async () => {
    const cust = (quickShip.customer_name || (selectedCustomer !== 'ALL' ? selectedCustomer : '')).trim();
    if (!cust) {
      onToast('Nhập tên Khách hàng để thêm nhanh lịch tàu', 'error');
      return;
    }
    setQuickShipSaving(true);
    try {
      const saved = await saveSaleShipment({
        customer_name: cust,
        po_so: quickShip.po_so.trim(),
        booking_no: quickShip.booking_no.trim(),
        forwarder: quickShip.forwarder.trim(),
        pod: quickShip.pod.trim(),
        ctn_type: quickShip.ctn_type || 'FCL',
        etd: quickShip.etd || null,
        eta: null,
        cy_cutoff: quickShip.cy_cutoff.trim(),
        si_cutoff: '',
        vgm_cutoff: '',
        crd_date: '',
        loading_date: '',
        status: quickShip.status.trim(),
        note: '',
        sort_order: shipments.length + 1,
      });
      onPutShipment(saved);
      setQuickShip((prev) => ({
        ...prev,
        po_so: '',
        booking_no: '',
        pod: '',
        etd: '',
        cy_cutoff: '',
        status: '',
      }));
      onToast(`Đã thêm lịch tàu cho ${saved.customer_name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thêm được lịch tàu', 'error');
    } finally {
      setQuickShipSaving(false);
    }
  };

  const handleQuickAddPayment = async () => {
    const cust = (quickPay.customer_name || (selectedCustomer !== 'ALL' ? selectedCustomer : '')).trim();
    if (!cust) {
      onToast('Nhập tên Khách hàng để thêm nhanh khoản thanh toán', 'error');
      return;
    }
    setQuickPaySaving(true);
    try {
      const saved = await saveSalePayment({
        customer_name: cust,
        po_invoice: quickPay.po_invoice.trim(),
        currency: quickPay.currency,
        total_amount: Math.max(0, Number(quickPay.total_amount) || 0),
        deposit_amount: Math.max(0, Number(quickPay.deposit_amount) || 0),
        deposit_date: null,
        payment_term: quickPay.payment_term.trim(),
        due_date: quickPay.due_date || null,
        paid_date: quickPay.status === 'paid' ? today : null,
        status: quickPay.status,
        note: '',
        sort_order: payments.length + 1,
      });
      onPutPayment(saved);
      setQuickPay((prev) => ({
        ...prev,
        po_invoice: '',
        total_amount: '',
        deposit_amount: '',
        due_date: '',
        status: 'unpaid',
      }));
      onToast(`Đã thêm thanh toán cho ${saved.customer_name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thêm được thanh toán', 'error');
    } finally {
      setQuickPaySaving(false);
    }
  };

  // Modal & Delete Handlers
  const handleSaveOrder = async (input: SaleOrderInput, existingId?: string) => {
    const saved = await saveSaleOrder(
      { ...input, sort_order: existingId ? undefined : orders.length + 1 },
      existingId
    );
    onPutOrder(saved);
    onToast(existingId ? `Đã cập nhật PO ${saved.po_number}` : `Đã thêm PO ${saved.po_number}`);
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
    if (subTab === 'production') setOrderModal({ open: true, editing: null, duplicateFrom: null });
    else if (subTab === 'shipping') setShipModal({ open: true, editing: null, duplicateFrom: null });
    else setPayModal({ open: true, editing: null });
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
      {/* Shared datalist for customer autocomplete across inline cells */}
      <datalist id="inline-sale-customers">
        {allCustomers.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {/* Top Toolbar & KPI Summary */}
      <div className="bg-white border-b border-slate-200 px-5 py-3 space-y-2.5 shrink-0">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {subTab === 'production'
                ? 'Form thêm PO'
                : subTab === 'shipping'
                ? 'Form thêm tàu'
                : 'Form thêm TT'}
            </button>

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel
            </button>

            <button
              type="button"
              onClick={() => exportSaleOrdersWorkbook(orders, shipments, payments, ownerLabel)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
              title="Xuất toàn bộ ra file Excel (mỗi khách 1 sheet + Shipping + Payment)"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất Excel
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition cursor-pointer"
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
            className="text-left p-2.5 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-blue-800">
              <span>Đơn đang sản xuất</span>
              <Factory className="w-4 h-4 text-blue-600" />
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-blue-950 font-mono">{kpi.activeCount}</span>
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
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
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
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`text-xl font-extrabold font-mono ${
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
            className="text-left p-2.5 rounded-xl border border-cyan-200 bg-cyan-50/60 hover:bg-cyan-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-cyan-900">
              <span>Lịch tàu (Shipping Status)</span>
              <Ship className="w-4 h-4 text-cyan-600" />
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-cyan-950 font-mono">{shipments.length}</span>
              <span className="text-xs text-cyan-800 font-semibold">
                lô · {kpi.activeShipments} đang xử lý
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('payment')}
            className="text-left p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
              <span>Công nợ chưa thu (Payment)</span>
              <Wallet className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-0.5 flex items-baseline gap-2 min-w-0">
              <span className="text-lg font-extrabold text-emerald-950 font-mono truncate">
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
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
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
                title="Chuyển đổi giữa bảng đầy đủ 19 cột nhập trực tiếp như Excel và chế độ tổng quan gọn"
              >
                <Columns className="w-3.5 h-3.5" />
                {fullColumns ? 'Bảng Excel (19 cột)' : 'Chế độ Gọn'}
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
              className={`px-2.5 py-0.5 rounded-lg text-xs font-bold transition cursor-pointer ${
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
                className={`px-2.5 py-0.5 rounded-lg text-xs font-bold transition cursor-pointer ${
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

      {/* Inline Editing Tip Bar */}
      <div className="mx-5 mt-2.5 px-3.5 py-1.5 rounded-xl bg-blue-50/80 border border-blue-200/80 text-blue-900 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>
            <strong>Nhập &amp; sửa trực tiếp như Excel:</strong> Bấm vào bất kỳ ô nào để gõ sửa ngay (<strong>Enter</strong> hoặc bấm ra ngoài để tự lưu, <strong>Esc</strong> để hủy) · Thêm dòng mới ngay ở hàng cuối bảng.
          </span>
        </span>
      </div>

      {/* Offline / Error Banner */}
      {error && (
        <div className="mx-5 mt-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Editable Spreadsheet Table Region */}
      <div className="flex-1 min-h-0 overflow-auto p-5 pt-2.5">
        {/* ======================== SUB-TAB 1: PRODUCTION ======================== */}
        {subTab === 'production' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full table-auto border-collapse text-[13px]">
                <thead className="bg-[#1F3864] text-white text-[11px] uppercase sticky top-0 z-10">
                  <tr className="divide-x divide-white/15">
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[112px]">Khách hàng</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[130px]">PO / Order No</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[140px]">Sản phẩm</th>
                    <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap min-w-[88px]">Qty</th>

                    {fullColumns ? (
                      <>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[84px]">Dệt</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[84px]">In</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[84px]">Ép nhiệt</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[84px]">May</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">GC về</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">Tem nhãn</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">Phụ liệu</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[96px]">Thùng</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[96px]">Đóng gói</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[96px]">Booking</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">CRD</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">Req. ETD</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[88px]">Kiểm hàng</th>
                        <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[94px] bg-blue-900">
                          Fty ETD
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[160px]">
                          Công đoạn SX
                        </th>
                        <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[140px]">
                          Thùng / Tem
                        </th>
                        <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[120px]">
                          Đóng gói / Bkg
                        </th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">CRD</th>
                        <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap min-w-[94px] bg-blue-900">
                          Factory ETD
                        </th>
                      </>
                    )}

                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[128px]">Trạng thái SX</th>
                    <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Cảnh báo</th>
                    {fullColumns && (
                      <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[130px]">Ghi chú</th>
                    )}
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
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

                    return (
                      <tr
                        key={order.id}
                        className={`divide-x divide-slate-100 transition ${
                          sched.state === 'delay'
                            ? 'bg-rose-50/45 hover:bg-rose-50/80'
                            : 'even:bg-slate-50/60 hover:bg-blue-50/50'
                        }`}
                      >
                        <td className="px-1.5 py-1.5 whitespace-nowrap">
                          <InlineTextCell
                            value={order.customer_name}
                            datalistId="inline-sale-customers"
                            className="font-bold text-blue-900 text-xs"
                            onCommit={(v) => patchOrderField(order, 'customer_name', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5 whitespace-nowrap">
                          <InlineTextCell
                            value={order.po_number}
                            className="font-mono font-bold text-slate-900 text-xs"
                            onCommit={(v) => patchOrderField(order, 'po_number', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineTextCell
                            value={order.product}
                            className="font-semibold text-slate-800 text-xs"
                            onCommit={(v) => patchOrderField(order, 'product', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5 whitespace-nowrap">
                          <InlineNumberCell
                            value={order.qty}
                            className="font-bold text-slate-800 text-xs"
                            onCommit={(v) => patchOrderField(order, 'qty', v !== null ? Math.round(v) : null)}
                          />
                        </td>

                        {fullColumns ? (
                          <>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.weaving_start}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'weaving_start', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.printing_start}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'printing_start', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.heat_seal_start}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'heat_seal_start', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.sewing_start}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'sewing_start', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.subcontract_return}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'subcontract_return', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.label_order}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'label_order', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.other_item_order}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'other_item_order', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.carton_order}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'carton_order', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.packing_status}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'packing_status', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.ship_booking}
                                align="center"
                                className="text-xs font-semibold text-cyan-800"
                                onCommit={(v) => patchOrderField(order, 'ship_booking', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineDateCell
                                value={order.crd_date}
                                className="text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'crd_date', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineDateCell
                                value={order.request_fty_etd}
                                className="text-slate-600"
                                onCommit={(v) => patchOrderField(order, 'request_fty_etd', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineTextCell
                                value={order.inspection_date}
                                align="center"
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'inspection_date', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5 bg-blue-50/40">
                              <InlineDateCell
                                value={order.factory_etd}
                                className="font-bold text-blue-900"
                                onCommit={(v) => patchOrderField(order, 'factory_etd', v)}
                              />
                            </td>
                          </>
                        ) : (
                          <>
                            <td
                              onClick={() => setFullColumns(true)}
                              title="Bấm để mở đủ 19 cột sửa từng công đoạn"
                              className="px-2.5 py-1.5 text-xs cursor-pointer hover:bg-blue-50/60"
                            >
                              {stageChips.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {stageChips.map((c, i) => (
                                    <span
                                      key={i}
                                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px]"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-1.5 py-1.5">
                              <InlineTextCell
                                value={order.carton_order}
                                placeholder="Thùng..."
                                className="text-xs text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'carton_order', v)}
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <InlineTextCell
                                value={order.ship_booking}
                                placeholder="Booking..."
                                className="text-xs font-semibold text-cyan-800"
                                onCommit={(v) => patchOrderField(order, 'ship_booking', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5">
                              <InlineDateCell
                                value={order.crd_date}
                                className="text-slate-700"
                                onCommit={(v) => patchOrderField(order, 'crd_date', v)}
                              />
                            </td>
                            <td className="px-1 py-1.5 bg-blue-50/40">
                              <InlineDateCell
                                value={order.factory_etd}
                                className="font-bold text-blue-900"
                                onCommit={(v) => patchOrderField(order, 'factory_etd', v)}
                              />
                            </td>
                          </>
                        )}

                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <select
                            value={order.production_status}
                            onChange={(e) => patchOrderField(order, 'production_status', e.target.value)}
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

                        <td className="px-2 py-1.5 text-center whitespace-nowrap">{renderDelayBadge(sched)}</td>

                        {fullColumns && (
                          <td className="px-1.5 py-1.5">
                            <InlineTextCell
                              value={order.note}
                              placeholder="Ghi chú..."
                              className="text-xs text-slate-600"
                              onCommit={(v) => patchOrderField(order, 'note', v)}
                            />
                          </td>
                        )}

                        <td className="px-1.5 py-1.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setOrderModal({ open: true, editing: order })}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-100/70 transition cursor-pointer"
                              title="Mở form đầy đủ"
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

                  {/* Direct Inline Quick-Add Row for Production Orders */}
                  <tr className="bg-emerald-50/70 border-t-2 border-emerald-200 divide-x divide-emerald-200/70">
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        list="inline-sale-customers"
                        value={quickOrder.customer_name}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, customer_name: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddOrder()}
                        placeholder={selectedCustomer !== 'ALL' ? selectedCustomer : '+ Khách hàng *'}
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-bold focus:outline-none focus:border-blue-600"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickOrder.po_number}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, po_number: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddOrder()}
                        placeholder="Số PO mới *"
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-mono font-bold focus:outline-none focus:border-blue-600"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickOrder.product}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, product: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddOrder()}
                        placeholder="Sản phẩm..."
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs focus:outline-none focus:border-blue-600"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={quickOrder.qty}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, qty: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddOrder()}
                        placeholder="SL (Qty)"
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-mono text-right focus:outline-none focus:border-blue-600"
                      />
                    </td>

                    <td
                      colSpan={fullColumns ? 10 : 3}
                      className="px-3 py-2 text-[11.5px] text-emerald-800 italic"
                    >
                      Gõ nhanh Khách + PO + Sản phẩm + SL rồi bấm <strong>Enter</strong> để tạo dòng, sau đó bấm trực tiếp từng ô công đoạn để điền tiếp!
                    </td>

                    <td className="px-1.5 py-2">
                      <input
                        type="date"
                        value={quickOrder.crd_date}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, crd_date: e.target.value }))}
                        title="CRD"
                        className="w-[116px] px-1 py-1 rounded border border-emerald-300 bg-white text-[11px] font-mono"
                      />
                    </td>
                    {fullColumns && <td colSpan={2} className="px-2 py-2 text-center text-xs text-slate-300">—</td>}
                    <td className="px-1.5 py-2">
                      <input
                        type="date"
                        value={quickOrder.factory_etd}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, factory_etd: e.target.value }))}
                        title="Factory ETD"
                        className="w-[116px] px-1 py-1 rounded border border-blue-400 bg-white text-[11px] font-mono font-bold"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={quickOrder.production_status}
                        onChange={(e) => setQuickOrder((p) => ({ ...p, production_status: e.target.value }))}
                        className="w-full px-1.5 py-1 rounded border border-emerald-300 bg-white text-xs font-semibold"
                      >
                        <option value="">Trạng thái</option>
                        {PRODUCTION_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td colSpan={fullColumns ? 3 : 2} className="px-2 py-2 text-center">
                      <button
                        type="button"
                        disabled={quickOrderSaving}
                        onClick={handleQuickAddOrder}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold shadow-2xs cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {quickOrderSaving ? 'Đang lưu...' : 'Thêm dòng'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ======================== SUB-TAB 2: SHIPPING ======================== */}
        {subTab === 'shipping' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full table-auto border-collapse text-[13px]">
                <thead className="bg-[#164E63] text-white text-[11px] uppercase sticky top-0 z-10">
                  <tr className="divide-x divide-white/15">
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[110px]">Khách hàng</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[115px]">PO / SO</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[135px]">Booking No</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[105px]">Forwarder</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[105px]">POD</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">Loại</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap bg-cyan-900 min-w-[92px]">ETD</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[92px]">ETA Đích</th>
                    <th className="px-2 py-2.5 text-left font-bold whitespace-nowrap min-w-[110px]">CY Cutoff</th>
                    <th className="px-2 py-2.5 text-left font-bold whitespace-nowrap min-w-[105px]">SI Cutoff</th>
                    <th className="px-2 py-2.5 text-left font-bold whitespace-nowrap min-w-[105px]">VGM Cutoff</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[90px]">CRD Date</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[90px]">Loading</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[120px]">Trạng thái</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredShipments.map((s) => (
                    <tr key={s.id} className="even:bg-slate-50/70 hover:bg-cyan-50/50 transition divide-x divide-slate-100">
                      <td className="px-1.5 py-1.5">
                        <InlineTextCell
                          value={s.customer_name}
                          datalistId="inline-sale-customers"
                          className="font-bold text-cyan-900 text-xs"
                          onCommit={(v) => patchShipmentField(s, 'customer_name', v)}
                        />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <InlineTextCell
                          value={s.po_so}
                          className="font-semibold text-slate-900 text-xs"
                          onCommit={(v) => patchShipmentField(s, 'po_so', v)}
                        />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <InlineTextCell
                          value={s.booking_no}
                          className="font-mono text-xs text-slate-800"
                          onCommit={(v) => patchShipmentField(s, 'booking_no', v)}
                        />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <InlineTextCell
                          value={s.forwarder}
                          className="text-xs text-slate-700"
                          onCommit={(v) => patchShipmentField(s, 'forwarder', v)}
                        />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <InlineTextCell
                          value={s.pod}
                          className="text-xs font-bold text-slate-800"
                          onCommit={(v) => patchShipmentField(s, 'pod', v)}
                        />
                      </td>
                      <td className="px-1.5 py-1.5 text-center">
                        <select
                          value={s.ctn_type}
                          onChange={(e) => patchShipmentField(s, 'ctn_type', e.target.value)}
                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold cursor-pointer focus:outline-none ${
                            s.ctn_type === 'LCL'
                              ? 'bg-amber-100 text-amber-800'
                              : s.ctn_type === 'AIR'
                              ? 'bg-violet-100 text-violet-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {CTN_TYPE_OPTIONS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1.5 bg-cyan-50/40">
                        <InlineDateCell
                          value={s.etd}
                          className="font-bold text-cyan-900"
                          onCommit={(v) => patchShipmentField(s, 'etd', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineDateCell
                          value={s.eta}
                          className="text-slate-600"
                          onCommit={(v) => patchShipmentField(s, 'eta', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineTextCell
                          value={s.cy_cutoff}
                          className="text-xs font-semibold text-rose-700"
                          onCommit={(v) => patchShipmentField(s, 'cy_cutoff', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineTextCell
                          value={s.si_cutoff}
                          className="text-xs text-amber-800"
                          onCommit={(v) => patchShipmentField(s, 'si_cutoff', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineTextCell
                          value={s.vgm_cutoff}
                          className="text-xs text-slate-700"
                          onCommit={(v) => patchShipmentField(s, 'vgm_cutoff', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineTextCell
                          value={s.crd_date}
                          align="center"
                          className="text-xs text-slate-700"
                          onCommit={(v) => patchShipmentField(s, 'crd_date', v)}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <InlineTextCell
                          value={s.loading_date}
                          align="center"
                          className="text-xs font-semibold text-emerald-700"
                          onCommit={(v) => patchShipmentField(s, 'loading_date', v)}
                        />
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <select
                          value={s.status}
                          onChange={(e) => patchShipmentField(s, 'status', e.target.value)}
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
                      <td className="px-1.5 py-1.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setShipModal({ open: true, editing: s })}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-cyan-700 hover:bg-cyan-100/70 transition cursor-pointer"
                            title="Mở form đầy đủ"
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

                  {/* Direct Inline Quick-Add Row for Shipping */}
                  <tr className="bg-cyan-50/70 border-t-2 border-cyan-200 divide-x divide-cyan-200/70">
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        list="inline-sale-customers"
                        value={quickShip.customer_name}
                        onChange={(e) => setQuickShip((p) => ({ ...p, customer_name: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder={selectedCustomer !== 'ALL' ? selectedCustomer : '+ Khách hàng *'}
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs font-bold"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickShip.po_so}
                        onChange={(e) => setQuickShip((p) => ({ ...p, po_so: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder="PO / SO..."
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickShip.booking_no}
                        onChange={(e) => setQuickShip((p) => ({ ...p, booking_no: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder="Booking No..."
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs font-mono"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickShip.forwarder}
                        onChange={(e) => setQuickShip((p) => ({ ...p, forwarder: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder="Forwarder..."
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickShip.pod}
                        onChange={(e) => setQuickShip((p) => ({ ...p, pod: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder="POD..."
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={quickShip.ctn_type}
                        onChange={(e) => setQuickShip((p) => ({ ...p, ctn_type: e.target.value }))}
                        className="px-1.5 py-1 rounded border border-cyan-300 bg-white text-xs font-bold"
                      >
                        {CTN_TYPE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="date"
                        value={quickShip.etd}
                        onChange={(e) => setQuickShip((p) => ({ ...p, etd: e.target.value }))}
                        className="w-[116px] px-1 py-1 rounded border border-cyan-300 bg-white text-[11px] font-mono"
                      />
                    </td>
                    <td className="px-2 py-2 text-center text-xs text-slate-300">—</td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickShip.cy_cutoff}
                        onChange={(e) => setQuickShip((p) => ({ ...p, cy_cutoff: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddShipment()}
                        placeholder="CY Cutoff..."
                        className="w-full px-2 py-1 rounded border border-cyan-300 bg-white text-xs"
                      />
                    </td>
                    <td colSpan={4} className="px-2 py-2 text-[11px] text-cyan-800 italic">
                      Bấm Enter để thêm nhanh, sau đó bấm trực tiếp từng ô để điền tiếp!
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={quickShip.status}
                        onChange={(e) => setQuickShip((p) => ({ ...p, status: e.target.value }))}
                        className="w-full px-1.5 py-1 rounded border border-cyan-300 bg-white text-xs font-semibold"
                      >
                        <option value="">Trạng thái</option>
                        {SHIPMENT_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        disabled={quickShipSaving}
                        onClick={handleQuickAddShipment}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-700 hover:bg-cyan-800 disabled:bg-cyan-400 text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {quickShipSaving ? '...' : 'Thêm'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ======================== SUB-TAB 3: PAYMENT ======================== */}
        {subTab === 'payment' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full table-auto border-collapse text-[13px]">
                <thead className="bg-emerald-900 text-white text-[11px] uppercase sticky top-0 z-10">
                  <tr className="divide-x divide-white/15">
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[115px]">Khách hàng</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[135px]">PO / Invoice</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">Tiền</th>
                    <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap min-w-[110px]">Tổng giá trị</th>
                    <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap min-w-[105px]">Đã cọc</th>
                    <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap bg-emerald-950 min-w-[115px]">
                      Còn lại (Balance)
                    </th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[135px]">Điều khoản</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap min-w-[96px]">Hạn TT</th>
                    <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap min-w-[135px]">Trạng thái</th>
                    <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap min-w-[125px]">Ghi chú</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">Tác vụ</th>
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
                        <td className="px-1.5 py-1.5">
                          <InlineTextCell
                            value={p.customer_name}
                            datalistId="inline-sale-customers"
                            className="font-bold text-emerald-900 text-xs"
                            onCommit={(v) => patchPaymentField(p, 'customer_name', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineTextCell
                            value={p.po_invoice}
                            className="font-mono font-bold text-slate-900 text-xs"
                            onCommit={(v) => patchPaymentField(p, 'po_invoice', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5 text-center">
                          <select
                            value={p.currency}
                            onChange={(e) => patchPaymentField(p, 'currency', e.target.value as SaleCurrency)}
                            className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-xs font-bold cursor-pointer"
                          >
                            <option value="USD">USD</option>
                            <option value="VND">VND</option>
                            <option value="EUR">EUR</option>
                            <option value="CNY">CNY</option>
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineNumberCell
                            value={p.total_amount}
                            allowEmpty={false}
                            format={(n) => formatSaleMoney(n, p.currency)}
                            className="font-bold text-slate-800 text-xs"
                            onCommit={(v) => patchPaymentField(p, 'total_amount', v ?? 0)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineNumberCell
                            value={p.deposit_amount}
                            allowEmpty={false}
                            format={(n) => formatSaleMoney(n, p.currency)}
                            className="text-slate-700 text-xs"
                            onCommit={(v) => patchPaymentField(p, 'deposit_amount', v ?? 0)}
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono text-[13.5px] font-extrabold text-emerald-900 bg-emerald-50/40 whitespace-nowrap">
                          {formatSaleMoney(balance, p.currency)}
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineTextCell
                            value={p.payment_term}
                            className="text-xs text-slate-700"
                            onCommit={(v) => patchPaymentField(p, 'payment_term', v)}
                          />
                        </td>
                        <td className="px-1 py-1.5 text-center">
                          <InlineDateCell
                            value={p.due_date}
                            className={isOverdue ? 'font-bold text-rose-700' : 'text-slate-700'}
                            onCommit={(v) => patchPaymentField(p, 'due_date', v)}
                          />
                          {isOverdue && (
                            <div className="text-[10px] font-bold text-rose-600">Quá {daysOverdue} ngày</div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center whitespace-nowrap">
                          <select
                            value={p.status}
                            onChange={(e) => patchPaymentField(p, 'status', e.target.value as SalePaymentStatus)}
                            className={`text-[11px] font-bold px-2 py-1 rounded-full border cursor-pointer focus:outline-none ${meta.badgeCls}`}
                          >
                            {(Object.keys(PAYMENT_STATUS_META) as SalePaymentStatus[]).map((k) => (
                              <option key={k} value={k}>
                                {PAYMENT_STATUS_META[k].label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <InlineTextCell
                            value={p.note}
                            placeholder="Ghi chú..."
                            className="text-xs text-slate-600"
                            onCommit={(v) => patchPaymentField(p, 'note', v)}
                          />
                        </td>
                        <td className="px-1.5 py-1.5 text-center whitespace-nowrap">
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
                              title="Mở form đầy đủ"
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

                  {/* Direct Inline Quick-Add Row for Payment */}
                  <tr className="bg-emerald-50/70 border-t-2 border-emerald-200 divide-x divide-emerald-200/70">
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        list="inline-sale-customers"
                        value={quickPay.customer_name}
                        onChange={(e) => setQuickPay((p) => ({ ...p, customer_name: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddPayment()}
                        placeholder={selectedCustomer !== 'ALL' ? selectedCustomer : '+ Khách hàng *'}
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-bold"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickPay.po_invoice}
                        onChange={(e) => setQuickPay((p) => ({ ...p, po_invoice: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddPayment()}
                        placeholder="Số PO / Invoice..."
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-mono"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={quickPay.currency}
                        onChange={(e) => setQuickPay((p) => ({ ...p, currency: e.target.value as SaleCurrency }))}
                        className="px-1.5 py-1 rounded border border-emerald-300 bg-white text-xs font-bold"
                      >
                        <option value="USD">USD</option>
                        <option value="VND">VND</option>
                        <option value="EUR">EUR</option>
                        <option value="CNY">CNY</option>
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={quickPay.total_amount}
                        onChange={(e) => setQuickPay((p) => ({ ...p, total_amount: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddPayment()}
                        placeholder="Tổng tiền"
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-mono text-right"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={quickPay.deposit_amount}
                        onChange={(e) => setQuickPay((p) => ({ ...p, deposit_amount: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddPayment()}
                        placeholder="Đã cọc"
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs font-mono text-right"
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-xs font-bold text-emerald-800">
                      {formatSaleMoney(
                        Math.max(0, (Number(quickPay.total_amount) || 0) - (Number(quickPay.deposit_amount) || 0)),
                        quickPay.currency
                      )}
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={quickPay.payment_term}
                        onChange={(e) => setQuickPay((p) => ({ ...p, payment_term: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickAddPayment()}
                        placeholder="Điều khoản..."
                        className="w-full px-2 py-1 rounded border border-emerald-300 bg-white text-xs"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="date"
                        value={quickPay.due_date}
                        onChange={(e) => setQuickPay((p) => ({ ...p, due_date: e.target.value }))}
                        className="w-[116px] px-1 py-1 rounded border border-emerald-300 bg-white text-[11px] font-mono"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={quickPay.status}
                        onChange={(e) => setQuickPay((p) => ({ ...p, status: e.target.value as SalePaymentStatus }))}
                        className="w-full px-1.5 py-1 rounded border border-emerald-300 bg-white text-xs font-bold"
                      >
                        {(Object.keys(PAYMENT_STATUS_META) as SalePaymentStatus[]).map((k) => (
                          <option key={k} value={k}>
                            {PAYMENT_STATUS_META[k].label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td colSpan={2} className="px-2 py-2 text-center">
                      <button
                        type="button"
                        disabled={quickPaySaving}
                        onClick={handleQuickAddPayment}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {quickPaySaving ? '...' : 'Thêm dòng'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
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
