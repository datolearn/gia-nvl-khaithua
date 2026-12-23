import React, { useState } from 'react';
import { Upload, Trash2, FileText, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import type { DocGroup, PriceCategory, PriceDocument } from '@/types';
import { deleteVaultDocument, uploadVaultDocument } from '@/lib/dataService';
import { extractDateFromText, formatDateVN, formatFileSize } from '@/lib/text';

interface DocumentsAdminTabProps {
  categories: PriceCategory[];
  documents: PriceDocument[];
  userId: string;
  onRefresh: () => Promise<void>;
}

export const DocumentsAdminTab: React.FC<DocumentsAdminTabProps> = ({
  categories,
  documents,
  userId,
  onRefresh,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [docGroup, setDocGroup] = useState<DocGroup>('manh_nvl');
  const [categoryCode, setCategoryCode] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleFileChange = (f: File | null) => {
    setFile(f);
    if (!f) return;
    const baseName = f.name.replace(/\.[^.]+$/, '');
    if (!title) setTitle(baseName);
    const detected = extractDateFromText(f.name);
    if (detected) setEffectiveDate(detected);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) {
      setError('Vui lòng chọn file và nhập tiêu đề tài liệu.');
      return;
    }
    setUploading(true);
    setError(null);
    setSuccess(null);
    try {
      await uploadVaultDocument({
        file,
        title: title.trim(),
        docGroup,
        categoryCode: categoryCode || null,
        effectiveDate,
        description: description.trim(),
        userId,
      });
      await onRefresh();
      setSuccess(`Đã tải lên tài liệu "${title.trim()}" vào Kho tài liệu gốc.`);
      setFile(null);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải tài liệu thất bại');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: PriceDocument) => {
    if (!confirm(`Xóa tài liệu "${doc.title}" khỏi kho tài liệu gốc?`)) return;
    try {
      await deleteVaultDocument(doc);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa tài liệu thất bại');
    }
  };

  return (
    <div className="space-y-5 max-w-6xl">
      <form onSubmit={handleUpload} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Upload className="w-5 h-5 text-blue-700" />
          Tải lên Tài liệu Bảng giá Gốc (PDF ký duyệt, Word, Ảnh, Excel quy định)
        </h3>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Chọn file (PDF, JPG/PNG, DOCX, XLSX)</label>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 border border-slate-300 rounded-xl p-1.5"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Tiêu đề hiển thị</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Bảng giá Quai túi (Ký duyệt 15/12/2026)"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Nhóm tài liệu</label>
            <select
              value={docGroup}
              onChange={(e) => setDocGroup(e.target.value as DocGroup)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="manh_nvl">Manh & NVL (Quai, VKD, Bóng PE, Màng OPP)</option>
              <option value="gia_cong">Đơn giá Gia công (Bao tấn, Bao TH, In Flexo...)</option>
              <option value="quy_dinh">Quy định & Tiêu chuẩn báo giá</option>
              <option value="tham_khao">Tham khảo (Thùng carton, LCL/Air)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ngày hiệu lực</label>
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Liên kết danh mục số hóa (tùy chọn)</label>
            <select
              value={categoryCode}
              onChange={(e) => setCategoryCode(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="">— Không liên kết —</option>
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Mô tả ngắn / Ghi chú</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="VD: Bản scan có chữ ký duyệt — áp dụng cho túi siêu thị và bao PP"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={uploading || !file}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-sm font-semibold cursor-pointer"
          >
            {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
            Tải lên Kho tài liệu
          </button>
        </div>
      </form>

      {/* Existing Documents */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <FileText className="w-4 h-4 text-slate-500" />
          Danh sách tài liệu đang lưu ({documents.length})
        </h4>
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Tiêu đề</th>
                <th className="px-4 py-2.5 text-left">Định dạng</th>
                <th className="px-4 py-2.5 text-left">Ngày hiệu lực</th>
                <th className="px-4 py-2.5 text-right">Dung lượng</th>
                <th className="px-4 py-2.5 text-right">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {documents.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <div className="font-semibold text-slate-800">{d.title}</div>
                    <div className="text-[11px] text-slate-400">{d.file_name}</div>
                  </td>
                  <td className="px-4 py-2 text-xs uppercase font-semibold text-slate-500">{d.file_type}</td>
                  <td className="px-4 py-2 text-xs text-slate-700">{formatDateVN(d.effective_date)}</td>
                  <td className="px-4 py-2 text-right text-xs text-slate-500">{formatFileSize(d.file_size)}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      onClick={() => handleDelete(d)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {documents.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400 text-xs">
                    Chưa có tài liệu nào.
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
