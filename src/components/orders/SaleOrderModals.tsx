import React, { useMemo, useState } from 'react';
import {
  X,
  Save,
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Loader2,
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
  formatSaleMoney,
  parseSaleOrdersWorkbook,
  type ParsedSaleWorkbook,
} from '@/lib/saleOrders';

// ============================================================================
// 1. Production Order Add / Edit / Duplicate Modal
// ============================================================================

interface SaleOrderFormModalProps {
  initial?: SaleOrder | null;
  duplicateFrom?: SaleOrder | null;
  defaultCustomer?: string;
  existingCustomers: string[];
  onSave: (input: SaleOrderInput, existingId?: string) => Promise<void>;
  onClose: () => void;
}

export const SaleOrderFormModal: React.FC<SaleOrderFormModalProps> = ({
  initial,
  duplicateFrom,
  defaultCustomer,
  existingCustomers,
  onSave,
  onClose,
}) => {
  const src = initial ?? duplicateFrom;
  const [customerName, setCustomerName] = useState(src?.customer_name ?? defaultCustomer ?? '');
  const [poNumber, setPoNumber] = useState(
    duplicateFrom ? `${duplicateFrom.po_number}-copy` : initial?.po_number ?? ''
  );
  const [product, setProduct] = useState(src?.product ?? '');
  const [qtyStr, setQtyStr] = useState(src?.qty !== null && src?.qty !== undefined ? String(src.qty) : '');

  const [artworkCylinder, setArtworkCylinder] = useState(src?.artwork_cylinder ?? '');
  const [weavingStart, setWeavingStart] = useState(src?.weaving_start ?? '');
  const [printingStart, setPrintingStart] = useState(src?.printing_start ?? '');
  const [heatSealStart, setHeatSealStart] = useState(src?.heat_seal_start ?? '');
  const [sewingStart, setSewingStart] = useState(src?.sewing_start ?? '');
  const [subcontractReturn, setSubcontractReturn] = useState(src?.subcontract_return ?? '');

  const [labelOrder, setLabelOrder] = useState(src?.label_order ?? '');
  const [otherItemOrder, setOtherItemOrder] = useState(src?.other_item_order ?? '');
  const [cartonOrder, setCartonOrder] = useState(src?.carton_order ?? '');
  const [packingStatus, setPackingStatus] = useState(src?.packing_status ?? '');
  const [shipBooking, setShipBooking] = useState(src?.ship_booking ?? '');

  const [crdDate, setCrdDate] = useState(src?.crd_date ?? '');
  const [requestFtyEtd, setRequestFtyEtd] = useState(src?.request_fty_etd ?? '');
  const [inspectionDate, setInspectionDate] = useState(src?.inspection_date ?? '');
  const [factoryEtd, setFactoryEtd] = useState(src?.factory_etd ?? '');
  const [productionStatus, setProductionStatus] = useState(src?.production_status ?? '');
  const [note, setNote] = useState(src?.note ?? '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !poNumber.trim()) {
      setError('Vui lòng nhập Tên khách hàng và Số PO / Order No.');
      return;
    }
    const cleanedQty = qtyStr.replace(/[,\s.]/g, '');
    const qty = cleanedQty === '' ? null : Number(cleanedQty);
    if (qty !== null && (!Number.isFinite(qty) || qty < 0)) {
      setError('Số lượng phải là số nguyên không âm.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          customer_name: customerName.trim(),
          po_number: poNumber.trim(),
          product: product.trim(),
          qty: qty !== null ? Math.round(qty) : null,
          artwork_cylinder: artworkCylinder.trim(),
          weaving_start: weavingStart.trim(),
          printing_start: printingStart.trim(),
          heat_seal_start: heatSealStart.trim(),
          sewing_start: sewingStart.trim(),
          subcontract_return: subcontractReturn.trim(),
          label_order: labelOrder.trim(),
          other_item_order: otherItemOrder.trim(),
          carton_order: cartonOrder.trim(),
          packing_status: packingStatus.trim(),
          ship_booking: shipBooking.trim(),
          crd_date: crdDate || null,
          request_fty_etd: requestFtyEtd || null,
          inspection_date: inspectionDate.trim(),
          factory_etd: factoryEtd || null,
          production_status: productionStatus.trim(),
          note: note.trim(),
        },
        initial?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu đơn hàng.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-gradient-to-r from-[#1F3864] to-blue-800 text-white flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold">
              {initial ? `Chỉnh sửa PO: ${initial.po_number}` : duplicateFrom ? 'Nhân bản đơn hàng mới' : 'Thêm đơn hàng sản xuất mới'}
            </h3>
            <p className="text-xs text-blue-100/90 mt-0.5">
              Dữ liệu riêng tư — chỉ mình tài khoản của bạn xem và sửa được
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Section 1: PO & Customer */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-blue-800 border-b border-blue-100 pb-1">
              1. Thông tin Đơn hàng (PO)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Khách hàng *</label>
                <input
                  list="sale-customers-list"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="VD: TRANSCO, KODIAK..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-sm font-semibold"
                />
                <datalist id="sale-customers-list">
                  {existingCustomers.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">PO / Order No *</label>
                <input
                  required
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="VD: VPO 1003121-1"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-sm font-mono font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Sản phẩm (Product)</label>
                <input
                  value={product}
                  onChange={(e) => setProduct(e.target.value)}
                  placeholder="VD: Xoáy trắng, ACME..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Số lượng (Qty)</label>
                <input
                  value={qtyStr}
                  onChange={(e) => setQtyStr(e.target.value)}
                  placeholder="VD: 345000"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-sm font-mono"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Production Milestones */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-indigo-800 border-b border-indigo-100 pb-1">
              2. Tiến độ công đoạn Sản xuất (nhập ngày hoặc ghi chú tự do)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Dệt (Weaving)</label>
                <input
                  value={weavingStart}
                  onChange={(e) => setWeavingStart(e.target.value)}
                  placeholder="11/3/26"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">In (Printing)</label>
                <input
                  value={printingStart}
                  onChange={(e) => setPrintingStart(e.target.value)}
                  placeholder="Đợi trục / 11/3"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ép nhiệt (Heat Seal)</label>
                <input
                  value={heatSealStart}
                  onChange={(e) => setHeatSealStart(e.target.value)}
                  placeholder="13/3/26"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">May (Sewing)</label>
                <input
                  value={sewingStart}
                  onChange={(e) => setSewingStart(e.target.value)}
                  placeholder="Đang may"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">GC ngoài về</label>
                <input
                  value={subcontractReturn}
                  onChange={(e) => setSubcontractReturn(e.target.value)}
                  placeholder="Đã về đủ"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Materials, Packing & Booking */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-amber-800 border-b border-amber-100 pb-1">
              3. Trục in / Duyệt mẫu, Vật tư phụ, Đóng gói & Booking
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <div>
                <label className="block text-xs font-bold text-indigo-700 mb-1">Trục in / Duyệt mẫu</label>
                <input
                  value={artworkCylinder}
                  onChange={(e) => setArtworkCylinder(e.target.value)}
                  placeholder="Đã duyệt / Đợi trục"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50/30 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tem nhãn (Label)</label>
                <input
                  value={labelOrder}
                  onChange={(e) => setLabelOrder(e.target.value)}
                  placeholder="Đã mua / 20/4 về"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phụ liệu khác</label>
                <input
                  value={otherItemOrder}
                  onChange={(e) => setOtherItemOrder(e.target.value)}
                  placeholder="Đã mua..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Thùng Carton</label>
                <input
                  value={cartonOrder}
                  onChange={(e) => setCartonOrder(e.target.value)}
                  placeholder="19/03 Về"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Đóng gói (Packing)</label>
                <input
                  value={packingStatus}
                  onChange={(e) => setPackingStatus(e.target.value)}
                  placeholder="Đang QC / Đã đóng"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ship Booking</label>
                <input
                  value={shipBooking}
                  onChange={(e) => setShipBooking(e.target.value)}
                  placeholder="Booked / Đợi bkg"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Key Dates & Status */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide text-emerald-800 border-b border-emerald-100 pb-1">
              4. Mốc ngày xuất hàng & Trạng thái
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">CRD</label>
                <input
                  type="date"
                  value={crdDate}
                  onChange={(e) => setCrdDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Request Fty ETD</label>
                <input
                  type="date"
                  value={requestFtyEtd}
                  onChange={(e) => setRequestFtyEtd(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Kiểm hàng (Insp.)</label>
                <input
                  value={inspectionDate}
                  onChange={(e) => setInspectionDate(e.target.value)}
                  placeholder="2/4/26 hoặc N/A"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-blue-800 mb-1">Factory ETD</label>
                <input
                  type="date"
                  value={factoryEtd}
                  onChange={(e) => setFactoryEtd(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-blue-400 bg-blue-50/40 focus:border-blue-600 focus:outline-none text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái SX</label>
                <input
                  list="sale-prod-status-list"
                  value={productionStatus}
                  onChange={(e) => setProductionStatus(e.target.value)}
                  placeholder="Printing, Shipped..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs font-semibold"
                />
                <datalist id="sale-prod-status-list">
                  {PRODUCTION_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st} />
                  ))}
                </datalist>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ghi chú thêm (Note)</label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ghi chú riêng cho PO này (yêu cầu khách, lưu ý QC, nhắc lịch...)..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? 'Đang lưu...' : initial ? 'Cập nhật PO' : 'Lưu đơn mới'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Shipping Status Add / Edit Modal
// ============================================================================

interface SaleShipmentFormModalProps {
  initial?: SaleShipment | null;
  duplicateFrom?: SaleShipment | null;
  prefill?: Partial<SaleShipmentInput> | null;
  existingCustomers: string[];
  onSave: (input: SaleShipmentInput, existingId?: string) => Promise<void>;
  onClose: () => void;
}

export const SaleShipmentFormModal: React.FC<SaleShipmentFormModalProps> = ({
  initial,
  duplicateFrom,
  prefill,
  existingCustomers,
  onSave,
  onClose,
}) => {
  const src = initial ?? duplicateFrom ?? prefill;
  const [customerName, setCustomerName] = useState(src?.customer_name ?? '');
  const [poSo, setPoSo] = useState(src?.po_so ?? '');
  const [bookingNo, setBookingNo] = useState(src?.booking_no ?? '');
  const [forwarder, setForwarder] = useState(src?.forwarder ?? '');
  const [pod, setPod] = useState(src?.pod ?? '');
  const [ctnType, setCtnType] = useState(src?.ctn_type ?? 'FCL');
  const [etd, setEtd] = useState(src?.etd ?? '');
  const [eta, setEta] = useState(src?.eta ?? '');
  const [cyCutoff, setCyCutoff] = useState(src?.cy_cutoff ?? '');
  const [siCutoff, setSiCutoff] = useState(src?.si_cutoff ?? '');
  const [vgmCutoff, setVgmCutoff] = useState(src?.vgm_cutoff ?? '');
  const [crdDate, setCrdDate] = useState(src?.crd_date ?? '');
  const [loadingDate, setLoadingDate] = useState(src?.loading_date ?? '');
  const [status, setStatus] = useState(src?.status ?? '');
  const [note, setNote] = useState(src?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setError('Vui lòng nhập tên Khách hàng.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          customer_name: customerName.trim(),
          po_so: poSo.trim(),
          booking_no: bookingNo.trim(),
          forwarder: forwarder.trim(),
          pod: pod.trim(),
          ctn_type: ctnType.trim() || 'FCL',
          etd: etd || null,
          eta: eta || null,
          cy_cutoff: cyCutoff.trim(),
          si_cutoff: siCutoff.trim(),
          vgm_cutoff: vgmCutoff.trim(),
          crd_date: crdDate.trim(),
          loading_date: loadingDate.trim(),
          status: status.trim(),
          note: note.trim(),
        },
        initial?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu lịch tàu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-gradient-to-r from-cyan-800 to-sky-700 text-white flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold">
              {initial ? `Chỉnh sửa lịch tàu: ${initial.po_so || initial.booking_no}` : 'Thêm lịch tàu (Shipping Status)'}
            </h3>
            <p className="text-xs text-cyan-100 mt-0.5">Theo dõi Booking, Forwarder, Cutoff và ngày đóng hàng</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Khách hàng *</label>
              <input
                list="sale-ship-customers"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: KODIAK"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none text-sm font-semibold"
              />
              <datalist id="sale-ship-customers">
                {existingCustomers.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">PO / SO</label>
              <input
                value={poSo}
                onChange={(e) => setPoSo(e.target.value)}
                placeholder="VD: 0363, Marlene cont 2"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none text-sm"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Booking No</label>
              <input
                value={bookingNo}
                onChange={(e) => setBookingNo(e.target.value)}
                placeholder="VD: YMJAE491313681"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Forwarder</label>
              <input
                value={forwarder}
                onChange={(e) => setForwarder(e.target.value)}
                placeholder="Top Ocean, Cargo Team..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Cảng đích (POD)</label>
              <input
                value={pod}
                onChange={(e) => setPod(e.target.value)}
                placeholder="N.Y, Tacoma, Vancouver..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Loại hình (Ctn Type)</label>
              <select
                value={ctnType}
                onChange={(e) => setCtnType(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none font-bold"
              >
                {CTN_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-cyan-800 mb-1">ETD</label>
              <input
                type="date"
                value={etd}
                onChange={(e) => setEtd(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-cyan-300 bg-cyan-50/40 focus:border-cyan-600 focus:outline-none font-semibold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">ETA Đích</label>
              <input
                type="date"
                value={eta}
                onChange={(e) => setEta(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">CRD Date</label>
              <input
                value={crdDate}
                onChange={(e) => setCrdDate(e.target.value)}
                placeholder="27/03/26"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Loading Date</label>
              <input
                value={loadingDate}
                onChange={(e) => setLoadingDate(e.target.value)}
                placeholder="28/03/26"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
            <div>
              <label className="block font-bold text-amber-900 mb-1">CY Cutoff</label>
              <input
                value={cyCutoff}
                onChange={(e) => setCyCutoff(e.target.value)}
                placeholder="12:00 28/3"
                className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-amber-900 mb-1">SI Cutoff</label>
              <input
                value={siCutoff}
                onChange={(e) => setSiCutoff(e.target.value)}
                placeholder="10:00 31/3"
                className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-amber-900 mb-1">VGM Cutoff</label>
              <input
                value={vgmCutoff}
                onChange={(e) => setVgmCutoff(e.target.value)}
                placeholder="10:00 31/3"
                className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Trạng thái (Status)</label>
              <input
                list="sale-ship-status-list"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                placeholder="Gọi xe, Đang đóng, Đã xuất..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none font-semibold"
              />
              <datalist id="sale-ship-status-list">
                {SHIPMENT_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Ghi chú</label>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Biển số xe, lưu ý bill..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-cyan-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-cyan-700 hover:bg-cyan-800 disabled:bg-cyan-400 text-white font-bold shadow-sm cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? 'Đang lưu...' : initial ? 'Cập nhật' : 'Lưu lịch tàu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Payment Status Add / Edit Modal
// ============================================================================

interface SalePaymentFormModalProps {
  initial?: SalePayment | null;
  prefill?: Partial<SalePaymentInput> | null;
  existingCustomers: string[];
  onSave: (input: SalePaymentInput, existingId?: string) => Promise<void>;
  onClose: () => void;
}

export const SalePaymentFormModal: React.FC<SalePaymentFormModalProps> = ({
  initial,
  prefill,
  existingCustomers,
  onSave,
  onClose,
}) => {
  const src = initial ?? prefill;
  const [customerName, setCustomerName] = useState(src?.customer_name ?? '');
  const [poInvoice, setPoInvoice] = useState(src?.po_invoice ?? '');
  const [currency, setCurrency] = useState<SaleCurrency>(src?.currency ?? 'USD');
  const [totalAmount, setTotalAmount] = useState(
    src?.total_amount !== undefined ? String(src.total_amount) : ''
  );
  const [depositAmount, setDepositAmount] = useState(
    src?.deposit_amount !== undefined ? String(src.deposit_amount) : '0'
  );
  const [depositDate, setDepositDate] = useState(src?.deposit_date ?? '');
  const [paymentTerm, setPaymentTerm] = useState(src?.payment_term ?? '30% TT / 70% BL');
  const [dueDate, setDueDate] = useState(src?.due_date ?? '');
  const [paidDate, setPaidDate] = useState(src?.paid_date ?? '');
  const [status, setStatus] = useState<SalePaymentStatus>(src?.status ?? 'unpaid');
  const [note, setNote] = useState(src?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewBalance = useMemo(() => {
    const t = Math.max(0, Number(totalAmount) || 0);
    const d = Math.max(0, Number(depositAmount) || 0);
    return status === 'paid' ? 0 : Math.max(0, t - d);
  }, [totalAmount, depositAmount, status]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setError('Vui lòng nhập tên Khách hàng.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          customer_name: customerName.trim(),
          po_invoice: poInvoice.trim(),
          currency,
          total_amount: Math.max(0, Number(totalAmount) || 0),
          deposit_amount: Math.max(0, Number(depositAmount) || 0),
          deposit_date: depositDate || null,
          payment_term: paymentTerm.trim(),
          due_date: dueDate || null,
          paid_date: paidDate || null,
          status,
          note: note.trim(),
        },
        initial?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu công nợ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-800 to-teal-700 text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              {initial ? `Cập nhật thanh toán: ${initial.po_invoice || initial.customer_name}` : 'Thêm khoản thanh toán (Payment)'}
            </h3>
            <p className="text-xs text-emerald-100 mt-0.5">Tự động tính số tiền còn lại & cảnh báo quá hạn</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Khách hàng *</label>
              <input
                list="sale-pay-customers"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: TRANSCO"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-600 focus:outline-none text-sm font-semibold"
              />
              <datalist id="sale-pay-customers">
                {existingCustomers.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Số PO / Invoice</label>
              <input
                value={poInvoice}
                onChange={(e) => setPoInvoice(e.target.value)}
                placeholder="VD: INV-2026-001 / VPO 1003121"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-emerald-600 focus:outline-none text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tiền tệ</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as SaleCurrency)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold text-sm"
              >
                <option value="USD">USD ($)</option>
                <option value="VND">VND (đ)</option>
                <option value="EUR">EUR (€)</option>
                <option value="CNY">CNY (¥)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tổng giá trị</label>
              <input
                type="number"
                step="any"
                min="0"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono font-bold text-sm"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Đã đặt cọc</label>
              <input
                type="number"
                step="any"
                min="0"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>
          </div>

          <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
            <span className="font-bold text-emerald-900">Số tiền còn phải thu (Balance):</span>
            <span className="text-base font-extrabold font-mono text-emerald-800">
              {formatSaleMoney(previewBalance, currency)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Điều khoản TT (Term)</label>
              <input
                value={paymentTerm}
                onChange={(e) => setPaymentTerm(e.target.value)}
                placeholder="30% TT / 70% copy BL"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Trạng thái thanh toán</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SalePaymentStatus)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-bold"
              >
                {(Object.keys(PAYMENT_STATUS_META) as SalePaymentStatus[]).map((k) => (
                  <option key={k} value={k}>
                    {PAYMENT_STATUS_META[k].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Ngày nhận cọc</label>
              <input
                type="date"
                value={depositDate}
                onChange={(e) => setDepositDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-rose-700 mb-1">Hạn thanh toán</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50/30"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Ngày TT đủ</label>
              <input
                type="date"
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 mb-1">Ghi chú</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Số UNC, lưu ý ngân hàng..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white font-bold shadow-sm cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? 'Đang lưu...' : initial ? 'Cập nhật' : 'Lưu công nợ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 4. Import Excel Workbook Preview Modal
// ============================================================================

interface SaleImportExcelModalProps {
  existingCount: number;
  onImport: (parsed: ParsedSaleWorkbook, replaceExisting: boolean) => Promise<void>;
  onClose: () => void;
}

export const SaleImportExcelModal: React.FC<SaleImportExcelModalProps> = ({
  existingCount,
  onImport,
  onClose,
}) => {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedSaleWorkbook | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const result = parseSaleOrdersWorkbook(buf);
      if (result.orders.length === 0 && result.shipments.length === 0 && result.payments.length === 0) {
        setError('Không đọc được dòng dữ liệu nào trong file Excel này. Kiểm tra lại tên cột tiêu đề.');
        setParsed(null);
        return;
      }
      setParsed(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi đọc file Excel.');
      setParsed(null);
    }
  };

  const handleConfirm = async () => {
    if (!parsed) return;
    setImporting(true);
    setError(null);
    try {
      await onImport(parsed, replaceExisting);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể nhập dữ liệu vào hệ thống.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-gradient-to-r from-[#1F3864] to-indigo-800 text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-300" />
              Import file Excel theo dõi đơn hàng
            </h3>
            <p className="text-xs text-blue-100 mt-0.5">
              Hỗ trợ file nhiều sheet khách hàng (TRANSCO, KODIAK...) + Shipping Status + Payment Status
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 text-center cursor-pointer bg-slate-50/70 hover:bg-blue-50/40 transition">
            <input
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
            <UploadCloud className="w-8 h-8 mx-auto text-blue-600 mb-2" />
            <div className="font-bold text-slate-800">
              {fileName ? fileName : 'Chọn file Excel (.xlsx) theo dõi đơn hàng của bạn'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Tự động tách ô gộp (merged cells), nhận diện ngày tháng và bỏ qua các dòng trống công thức
            </div>
          </label>

          {parsed && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
              <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs uppercase">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Đã đọc thành công — Sẵn sàng nhập vào sổ riêng của bạn
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-white rounded-lg p-2.5 border border-emerald-100">
                  <div className="text-xl font-extrabold text-blue-800">{parsed.orders.length}</div>
                  <div className="text-[11px] font-semibold text-slate-600">
                    Đơn SX ({parsed.customers.length} khách)
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-emerald-100">
                  <div className="text-xl font-extrabold text-cyan-800">{parsed.shipments.length}</div>
                  <div className="text-[11px] font-semibold text-slate-600">Dòng Shipping</div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-emerald-100">
                  <div className="text-xl font-extrabold text-emerald-800">{parsed.payments.length}</div>
                  <div className="text-[11px] font-semibold text-slate-600">Dòng Payment</div>
                </div>
              </div>
              {parsed.customers.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {parsed.customers.map((c) => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-slate-700"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              )}

              {existingCount > 0 && (
                <div className="pt-2 border-t border-emerald-200/70 space-y-1.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                    <input
                      type="radio"
                      checked={!replaceExisting}
                      onChange={() => setReplaceExisting(false)}
                    />
                    <span>Thêm mới vào danh sách hiện có (giữ nguyên {existingCount} dòng cũ)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-rose-700">
                    <input
                      type="radio"
                      checked={replaceExisting}
                      onChange={() => setReplaceExisting(true)}
                    />
                    <span>Thay thế toàn bộ dữ liệu cũ của riêng tôi bằng file Excel này</span>
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!parsed || importing}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              {importing ? 'Đang nhập...' : 'Xác nhận Import'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
