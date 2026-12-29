import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  FileCheck,
  Info,
  Loader2,
  MessageSquareText,
  Plus,
  Send,
  UploadCloud,
  X,
} from 'lucide-react';
import type { CylinderOrder, CylinderOrderFields } from '@/types';
import {
  addDaysIso,
  cylinderError,
  cylinderMessage,
  designFileType,
  formatBagSize,
  MAX_CYLINDER_FILE_BYTES,
  parseCm,
  parseColors,
} from '@/lib/cylinder';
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

const QUICK_NEEDED_DAYS = [3, 5, 7, 10] as const;
const COMMON_COLORS = ['K', 'C', 'M', 'Y', 'W'];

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
  const [fileIsImage, setFileIsImage] = useState(false);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showMsgPreview, setShowMsgPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const colors = useMemo(() => parseColors(colorText), [colorText]);
  const colorKeySet = useMemo(() => new Set(colors.map((c) => c.toUpperCase())), [colors]);

  const quickColorOptions = useMemo(() => {
    const recent = orders.flatMap((o) => o.colors);
    const pool = suggestions(COMMON_COLORS, recent);
    return pool.filter((c) => !colorKeySet.has(c.toUpperCase())).slice(0, 8);
  }, [orders, colorKeySet]);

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

  useEffect(() => {
    if (!file || !fileIsImage) {
      setFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, fileIsImage]);

  const pickFile = useCallback(async (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    if (picked.size > MAX_CYLINDER_FILE_BYTES) {
      setError(`File nặng ${formatFileSize(picked.size)}, tối đa là 25 MB.`);
      return;
    }
    const type = await designFileType(picked);
    if (!type) {
      setError('File thiết kế phải là PDF hoặc ảnh JPG, JPEG, PNG.');
      return;
    }
    // Clipboard screenshots often have a generic name like "image.png"
    const usableFile =
      picked.name && picked.name !== 'image.png'
        ? picked
        : new File([picked], `thiet_ke_${Date.now()}.${type.ext}`, { type: type.mime });
    setFile(usableFile);
    setFileIsImage(type.ext !== 'pdf');
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const pasted = item.getAsFile();
          if (pasted) {
            e.preventDefault();
            void pickFile(pasted);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pickFile]);

  const addColorChip = (color: string) => {
    if (colorKeySet.has(color.toUpperCase()) || colors.length >= 20) return;
    setColorText(colors.length > 0 ? `${colors.join(', ')}, ${color}` : color);
  };

  const removeColorChip = (color: string) => {
    const target = color.toUpperCase();
    setColorText(colors.filter((c) => c.toUpperCase() !== target).join(', '));
  };

  const wParsed = parseCm(width);
  const hParsed = parseCm(height);
  const gParsed = parseCm(gusset);
  const liveSizePreview =
    wParsed !== undefined && hParsed !== undefined
      ? formatBagSize({ width_cm: wParsed, height_cm: hParsed, gusset_cm: gParsed ?? null })
      : null;

  const liveMessagePreview = useMemo(() => {
    if (!wParsed || !hParsed) return null;
    return cylinderMessage({
      name: name.trim() || '(chưa nhập tên mẫu)',
      width_cm: wParsed,
      height_cm: hParsed,
      gusset_cm: gParsed ?? null,
      structure: structure.trim(),
      mouth_fold_cm: parseCm(mouthFold) ?? null,
      handle_gap_cm: parseCm(handleGap) ?? null,
      film: film.trim(),
      has_sample: hasSample,
      colors: colors.length > 0 ? colors : ['(chưa nhập màu)'],
      invoice_company: invoiceCompany.trim(),
      needed_by: neededBy || null,
      note: note.trim(),
    });
  }, [
    name,
    wParsed,
    hParsed,
    gParsed,
    structure,
    mouthFold,
    handleGap,
    film,
    hasSample,
    colors,
    invoiceCompany,
    neededBy,
    note,
  ]);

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

  const cmField = (label: string, value: string, set: (v: string) => void, required = false) => {
    const invalid = value.trim() !== '' && parseCm(value) === undefined;
    return (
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
            aria-invalid={invalid || undefined}
            className={`${INPUT} pr-10 font-mono ${invalid ? 'border-red-400 bg-red-50/40 focus:border-red-500' : ''}`}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-slate-500">cm</span>
        </span>
        {invalid && <span className="block text-[11.5px] text-red-600 mt-0.5">Nhập số dương, VD: 44 hoặc 44,5</span>}
      </label>
    );
  };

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

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragging) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void pickFile(e.dataTransfer.files[0]);
            }}
            className={`flex items-center gap-3 p-3.5 rounded-xl border-2 border-dashed transition ${
              isDragging
                ? 'border-orange-600 bg-orange-100/80'
                : 'border-orange-300 bg-orange-50/60 hover:bg-orange-50'
            }`}
          >
            <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
              {filePreviewUrl ? (
                <img
                  src={filePreviewUrl}
                  alt={file?.name ?? 'Xem trước thiết kế'}
                  className="w-14 h-14 rounded-lg object-cover border border-orange-200 bg-white shrink-0"
                />
              ) : file || order ? (
                <FileCheck className="w-7 h-7 text-rose-600 shrink-0" />
              ) : (
                <UploadCloud className="w-7 h-7 text-orange-600 shrink-0" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold text-slate-900 truncate">
                  {file?.name ?? order?.file_name ?? 'Chọn file thiết kế: PDF hoặc ảnh JPG, JPEG, PNG'}
                </span>
                <span className="block text-[12.5px] text-slate-600">
                  {file
                    ? `${formatFileSize(file.size)} · Bấm để chọn file khác`
                    : order
                      ? 'Đang dùng file đã gửi · Bấm để thay hoặc dán ảnh (Ctrl+V)'
                      : 'Bấm chọn, kéo thả file hoặc dán ảnh trực tiếp (Ctrl+V), tối đa 25 MB'}
                </span>
              </span>
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
                className="sr-only"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {file && (
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setFileIsImage(false);
                }}
                title={order ? 'Bỏ file mới chọn, giữ file đã gửi trước đó' : 'Bỏ file vừa chọn'}
                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-[12.5px] font-semibold shrink-0 cursor-pointer"
              >
                Gỡ file
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-bold text-slate-600">1. Kích thước túi</span>
              {liveSizePreview && (
                <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-800 text-[12.5px] font-mono font-bold">
                  {liveSizePreview} cm
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {cmField('Ngang (W)', width, setWidth, true)}
              {cmField('Cao (H)', height, setHeight, true)}
              {cmField('Hông (G)', gusset, setGusset)}
            </div>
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
          <p className="text-[12.5px] text-slate-500 -mt-2">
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

          <div className="space-y-2">
            <label className="block">
              <span className="flex items-baseline justify-between mb-1">
                <span className="text-[13px] font-semibold text-slate-700">
                  7. Căn cứ in ấn (mã màu) <span className="text-red-600">*</span>
                </span>
                {colors.length > 0 && (
                  <span
                    className={`text-[13px] font-bold ${colors.length > 20 ? 'text-red-600' : 'text-orange-700'}`}
                  >
                    {colors.length} màu{colors.length > 20 ? ' (tối đa 20)' : ''}
                  </span>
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

            {colors.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {colors.map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-lg bg-slate-800 text-white text-[12.5px] font-bold"
                  >
                    {c}
                    <button
                      type="button"
                      onClick={() => removeColorChip(c)}
                      aria-label={`Bỏ màu ${c}`}
                      className="p-0.5 rounded hover:bg-slate-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {quickColorOptions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                <span className="text-slate-500">Thêm nhanh:</span>
                {quickColorOptions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => addColorChip(c)}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-orange-100 text-slate-700 hover:text-orange-900 font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>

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
            <div className="space-y-1.5">
              <label className="block">
                <span className="block text-[13px] font-semibold text-slate-700 mb-1">Ngày cần trục</span>
                <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className={INPUT} />
              </label>
              <div className="flex flex-wrap items-center gap-1 text-[12px]">
                {QUICK_NEEDED_DAYS.map((d) => {
                  const iso = addDaysIso(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setNeededBy(iso)}
                      className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                        neededBy === iso
                          ? 'bg-orange-600 text-white'
                          : 'bg-slate-100 hover:bg-orange-100 text-slate-700'
                      }`}
                    >
                      +{d} ngày
                    </button>
                  );
                })}
                {neededBy && (
                  <button
                    type="button"
                    onClick={() => setNeededBy('')}
                    className="px-2 py-0.5 rounded-md text-slate-500 hover:bg-slate-100 font-semibold cursor-pointer"
                  >
                    Xóa
                  </button>
                )}
              </div>
            </div>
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

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMsgPreview((v) => !v)}
              className="w-full px-3.5 py-2 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-[13px] font-semibold text-slate-700 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <MessageSquareText className="w-4 h-4 text-sky-600" />
                Xem trước tin nhắn Zalo 8 mục
              </span>
              {showMsgPreview ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showMsgPreview && (
              <pre className="px-4 py-3 text-[12.5px] leading-relaxed text-slate-800 bg-white border-t border-slate-200 whitespace-pre-wrap font-sans">
                {liveMessagePreview ?? 'Nhập Ngang (W) và Cao (H) hợp lệ để xem trước nội dung tin nhắn.'}
              </pre>
            )}
          </div>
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
