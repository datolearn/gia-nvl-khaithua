import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, FileCheck, Info, Loader2, Send, UploadCloud, X } from 'lucide-react';
import type { CylinderOrder, CylinderOrderFields } from '@/types';
import { cylinderError, designFileType, MAX_CYLINDER_FILE_BYTES, parseCm, parseColors } from '@/lib/cylinder';
import { createCylinderOrder, updateCylinderOrder } from '@/lib/cylinderService';
import { formatFileSize } from '@/lib/text';

interface CylinderFormProps {
  /** Non-null when editing an existing order */
  order: CylinderOrder | null;
  /** Non-null when duplicating specs from an earlier order into a brand-new order */
  duplicateFrom?: CylinderOrder | null;
  /** Earlier orders, for suggestions while typing */
  orders: CylinderOrder[];
  onSaved: (order: CylinderOrder) => void;
  onConflict: () => Promise<void>;
  onClose: () => void;
}

const INPUT =
  'w-full px-3 py-2 text-[14px] border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100';

const cmText = (n: number | null | undefined) => (n ? String(n).replace('.', ',') : '');

const suggestions = (base: string[], used: string[]) => Array.from(new Set([...base, ...used.filter(Boolean)]));

export const CylinderForm: React.FC<CylinderFormProps> = ({
  order,
  duplicateFrom = null,
  orders,
  onSaved,
  onConflict,
  onClose,
}) => {
  const seed = order ?? duplicateFrom;
  const initial = {
    name: seed?.name ?? '',
    width: cmText(seed?.width_cm),
    height: cmText(seed?.height_cm),
    gusset: cmText(seed?.gusset_cm),
    structure: seed?.structure ?? '',
    mouthFold: cmText(seed?.mouth_fold_cm),
    handleGap: cmText(seed?.handle_gap_cm),
    film: seed ? seed.film : 'OPP mờ',
    hasSample: seed?.has_sample ?? false,
    colorText: seed?.colors.join(', ') ?? '',
    invoiceCompany: seed ? seed.invoice_company : 'Khải Thừa',
    neededBy: order ? (order.needed_by ?? '') : '',
    note: seed?.note ?? '',
  };

  const [name, setName] = useState(initial.name);
  const [width, setWidth] = useState(initial.width);
  const [height, setHeight] = useState(initial.height);
  const [gusset, setGusset] = useState(initial.gusset);
  const [structure, setStructure] = useState(initial.structure);
  const [mouthFold, setMouthFold] = useState(initial.mouthFold);
  const [handleGap, setHandleGap] = useState(initial.handleGap);
  const [film, setFilm] = useState(initial.film);
  const [hasSample, setHasSample] = useState(initial.hasSample);
  const [colorText, setColorText] = useState(initial.colorText);
  const [invoiceCompany, setInvoiceCompany] = useState(initial.invoiceCompany);
  const [neededBy, setNeededBy] = useState(initial.neededBy);
  const [note, setNote] = useState(initial.note);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const colors = parseColors(colorText);
  const isDirty =
    file !== null ||
    name !== initial.name ||
    width !== initial.width ||
    height !== initial.height ||
    gusset !== initial.gusset ||
    structure !== initial.structure ||
    mouthFold !== initial.mouthFold ||
    handleGap !== initial.handleGap ||
    film !== initial.film ||
    hasSample !== initial.hasSample ||
    colorText !== initial.colorText ||
    invoiceCompany !== initial.invoiceCompany ||
    neededBy !== initial.neededBy ||
    note !== initial.note;

  const requestClose = useCallback(() => {
    if (saving) return;
    if (isDirty) setConfirmDiscard(true);
    else onClose();
  }, [saving, isDirty, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (confirmDiscard) setConfirmDiscard(false);
      else requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDiscard, requestClose]);

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    if (picked.size > MAX_CYLINDER_FILE_BYTES) {
      setError(`File nặng ${formatFileSize(picked.size)}, tối đa là 25 MB.`);
    } else if (!(await designFileType(picked))) {
      setError('File thiết kế phải là PDF hoặc ảnh JPG, JPEG, PNG.');
    } else {
      setFile(picked);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const sizes: Array<[string, string, boolean]> = [
      ['Ngang (W)', width, true],
      ['Cao (H)', height, true],
      ['Hông (G)', gusset, false],
      ['Gấp miệng', mouthFold, false],
      ['Khoảng cách 2 quai', handleGap, false],
    ];
    const bad = sizes.find(([, raw, required]) => (raw.trim() || required) && parseCm(raw) === undefined);
    if (bad) return setError(`${bad[0]}: nhập số cm lớn hơn 0, ví dụ 44 hoặc 44,5.`);
    if (colors.length === 0) return setError('Nhập ít nhất một màu ở Căn cứ in ấn.');
    if (colors.length > 20) return setError('Tối đa 20 màu cho một đơn.');
    if (!order && !file) return setError('Chọn file thiết kế trước khi gửi.');

    const fields: CylinderOrderFields = {
      name: name.trim(),
      width_cm: parseCm(width)!,
      height_cm: parseCm(height)!,
      gusset_cm: parseCm(gusset) ?? null,
      structure: structure.trim(),
      mouth_fold_cm: parseCm(mouthFold) ?? null,
      handle_gap_cm: parseCm(handleGap) ?? null,
      film: film.trim(),
      has_sample: hasSample,
      colors,
      invoice_company: invoiceCompany.trim(),
      needed_by: neededBy || null,
      note: note.trim(),
    };

    setSaving(true);
    try {
      if (order) {
        const saved = await updateCylinderOrder(order, fields, file);
        if (!saved) {
          await onConflict();
          return;
        }
        onSaved(saved);
      } else {
        onSaved(await createCylinderOrder(fields, file!));
      }
    } catch (err) {
      setError(cylinderError(err, order ? 'Chưa lưu được đơn.' : 'Chưa gửi được đơn.'));
      setSaving(false);
    }
  };

  const cmField = (label: string, value: string, set: (v: string) => void, required = false) => (
    <label className="block">
      <span className="block text-[13px] font-semibold text-slate-700 mb-1">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </span>
      <span className="relative block">
        <input
          type="text"
          inputMode="decimal"
          required={required}
          value={value}
          onChange={(e) => set(e.target.value)}
          className={`${INPUT} pr-10 font-mono`}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-slate-500">cm</span>
      </span>
    </label>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      onClick={requestClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cylinder-form-title"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-orange-50 flex items-center justify-between gap-4 shrink-0">
          <h3 id="cylinder-form-title" className="text-lg font-bold text-slate-900 truncate">
            {order
              ? `Sửa đơn trục in: ${order.name}`
              : duplicateFrom
                ? `Nhân bản đơn trục in (từ: ${duplicateFrom.name})`
                : 'Đặt trục in mới'}
          </h3>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-orange-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {duplicateFrom && !order && (
            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-[13px] flex items-start gap-2">
              <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
              <span>
                Đã điền sẵn thông số từ đơn số <strong>{duplicateFrom.order_no}</strong>. Hãy kiểm tra lại tên mẫu, ngày
                cần trục và chọn <strong>file thiết kế mới</strong> trước khi gửi.
              </span>
            </div>
          )}
          <label className="block">
            <span className="block text-[13px] font-semibold text-slate-700 mb-1">
              Tên mẫu <span className="text-red-600">*</span>
            </span>
            <input
              type="text"
              required
              autoFocus
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: HYPER CACHER"
              className={`${INPUT} font-bold`}
            />
          </label>

          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pickFile(e.dataTransfer.files[0]);
            }}
            className="flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/60 hover:bg-orange-50 cursor-pointer focus-within:border-orange-600"
          >
            {file || order ? (
              <FileCheck className="w-6 h-6 text-rose-600 shrink-0" />
            ) : (
              <UploadCloud className="w-6 h-6 text-orange-600 shrink-0" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-bold text-slate-900 truncate">
                {file?.name ?? order?.file_name ?? 'Chọn file thiết kế: PDF hoặc ảnh JPG, JPEG, PNG'}
              </span>
              <span className="block text-[13px] text-slate-600">
                {file
                  ? `${formatFileSize(file.size)} · Bấm để chọn file khác`
                  : order
                    ? 'Đang dùng file đã gửi · Bấm để thay file mới'
                    : 'Bấm để chọn hoặc kéo file vào đây, tối đa 25 MB'}
              </span>
            </span>
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
              className="sr-only"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          <div className="grid grid-cols-3 gap-3">
            {cmField('1. Ngang (W)', width, setWidth, true)}
            {cmField('Cao (H)', height, setHeight, true)}
            {cmField('Hông (G)', gusset, setGusset)}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[13px] font-semibold text-slate-700 mb-1">2. Cấu trúc</span>
              <input
                type="text"
                list="cylinder-structures"
                maxLength={300}
                value={structure}
                onChange={(e) => setStructure(e.target.value)}
                placeholder="VD: Bọc viền Piping"
                className={INPUT}
              />
              <datalist id="cylinder-structures">
                {suggestions(['Bọc viền Piping'], orders.map((o) => o.structure)).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="block text-[13px] font-semibold text-slate-700 mb-1">5. In màng</span>
              <input
                type="text"
                list="cylinder-films"
                maxLength={100}
                value={film}
                onChange={(e) => setFilm(e.target.value)}
                className={INPUT}
              />
              <datalist id="cylinder-films">
                {suggestions(['OPP mờ', 'OPP bóng'], orders.map((o) => o.film)).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            {cmField('3. Gấp miệng', mouthFold, setMouthFold)}
            {cmField('4. Khoảng cách 2 quai', handleGap, setHandleGap)}
          </div>
          <p className="text-[13px] text-slate-500 -mt-2">
            Hông, gấp miệng, khoảng cách quai: để trống nếu túi không có.
          </p>

          <fieldset>
            <legend className="text-[13px] font-semibold text-slate-700 mb-1">6. Túi mẫu của khách</legend>
            <div className="flex gap-2">
              {[false, true].map((v) => (
                <label
                  key={String(v)}
                  className={`px-4 py-2 rounded-xl border text-[14px] font-semibold cursor-pointer focus-within:ring-2 focus-within:ring-orange-300 ${
                    hasSample === v
                      ? 'bg-orange-600 border-orange-600 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="has-sample"
                    checked={hasSample === v}
                    onChange={() => setHasSample(v)}
                    className="sr-only"
                  />
                  {v ? 'Có túi mẫu' : 'Không có túi mẫu'}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="flex items-baseline justify-between mb-1">
              <span className="text-[13px] font-semibold text-slate-700">
                7. Căn cứ in ấn (mã màu) <span className="text-red-600">*</span>
              </span>
              {colors.length > 0 && (
                <span className="text-[13px] font-bold text-orange-700">{colors.length} màu</span>
              )}
            </span>
            <input
              type="text"
              required
              value={colorText}
              onChange={(e) => setColorText(e.target.value)}
              placeholder="Cách nhau bằng dấu phẩy, VD: K, P534C, P2040C"
              className={INPUT}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[13px] font-semibold text-slate-700 mb-1">8. Hóa đơn xuất cho công ty</span>
              <input
                type="text"
                list="cylinder-companies"
                maxLength={200}
                value={invoiceCompany}
                onChange={(e) => setInvoiceCompany(e.target.value)}
                className={INPUT}
              />
              <datalist id="cylinder-companies">
                {suggestions(['Khải Thừa'], orders.map((o) => o.invoice_company)).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="block text-[13px] font-semibold text-slate-700 mb-1">Ngày cần trục</span>
              <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className={INPUT} />
            </label>
          </div>

          <label className="block">
            <span className="block text-[13px] font-semibold text-slate-700 mb-1">Ghi chú</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={INPUT}
            />
          </label>
        </div>

        {confirmDiscard && (
          <div
            role="alert"
            className="px-6 py-3 border-t border-amber-200 bg-amber-50 flex flex-wrap items-center justify-between gap-3 shrink-0"
          >
            <span className="text-[13px] font-semibold text-amber-950">
              Bạn có nội dung vừa nhập chưa lưu. Đóng form và bỏ thay đổi?
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-[13px] font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Tiếp tục nhập
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-bold cursor-pointer"
              >
                Đóng & bỏ thay đổi
              </button>
            </div>
          </div>
        )}

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div role="alert" className="text-[13px] text-red-700 font-semibold flex items-center gap-2">
            {error && (
              <>
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </>
            )}
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-[14px] font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving || (order !== null && !isDirty)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-[14px] font-bold cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {saving ? 'Đang gửi...' : order ? 'Lưu và báo lại' : 'Gửi đơn'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
