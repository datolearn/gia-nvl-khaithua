import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import {
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  Search,
  Eye,
  X,
  Calendar,
  ZoomIn,
  ZoomOut,
  Loader2,
  FolderOpen,
  RotateCcw,
} from 'lucide-react';
import type { DocGroup, PriceDocument } from '@/types';
import { getDocumentSignedUrl } from '@/lib/dataService';
import { formatDateVN, formatFileSize, removeVietnameseTones } from '@/lib/text';

interface DocumentVaultViewProps {
  documents: PriceDocument[];
  isOffline?: boolean;
  initialDoc?: PriceDocument | null;
  onConsumedInitialDoc?: () => void;
}

const DOC_GROUP_META: Record<DocGroup | 'ALL', { label: string; color: string }> = {
  ALL: { label: 'Tất cả tài liệu', color: 'bg-slate-100 text-slate-700' },
  manh_nvl: { label: 'Manh & NVL (Quai, VKD, PE, OPP)', color: 'bg-blue-50 text-blue-700' },
  gia_cong: { label: 'Đơn giá Gia công (Bao tấn, Bao TH, In)', color: 'bg-emerald-50 text-emerald-700' },
  quy_dinh: { label: 'Quy định & Tiêu chuẩn báo giá', color: 'bg-amber-50 text-amber-800' },
  tham_khao: { label: 'Tham khảo (Carton, LCL/Air)', color: 'bg-purple-50 text-purple-700' },
};

export const DocumentVaultView: React.FC<DocumentVaultViewProps> = ({
  documents,
  isOffline = false,
  initialDoc = null,
  onConsumedInitialDoc,
}) => {
  const [group, setGroup] = useState<DocGroup | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [activeDoc, setActiveDoc] = useState<PriceDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewSheets, setPreviewSheets] = useState<Array<{ name: string; html: string }>>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const loadSeqRef = useRef(0);

  const closeModal = () => {
    loadSeqRef.current += 1;
    setActiveDoc(null);
  };

  useEffect(() => {
    if (!activeDoc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDoc]);

  const filteredDocs = useMemo(() => {
    const tokens = removeVietnameseTones(query).split(/\s+/).filter(Boolean);
    return documents.filter((d) => {
      if (group !== 'ALL' && d.doc_group !== group) return false;
      if (tokens.length > 0) {
        const hay = d.search_text || removeVietnameseTones(`${d.title} ${d.file_name} ${d.description}`);
        for (const t of tokens) {
          if (!hay.includes(t)) return false;
        }
      }
      return true;
    });
  }, [documents, group, query]);

  const handleOpenDoc = async (doc: PriceDocument) => {
    const seq = ++loadSeqRef.current;
    setActiveDoc(doc);
    setPreviewUrl(null);
    setPreviewHtml(null);
    setPreviewSheets([]);
    setActiveSheetIdx(0);
    setZoom(1);
    setPreviewError(null);

    if (isOffline && typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoadingPreview(false);
      setPreviewError('Máy đang mất mạng nên chưa tải được file gốc. Hãy kết nối Internet rồi bấm "Thử lại".');
      return;
    }

    setLoadingPreview(true);

    try {
      const signedUrl = await getDocumentSignedUrl(doc.storage_path, 'price-documents');
      if (loadSeqRef.current !== seq) return;

      if (doc.file_type === 'pdf' || doc.file_type === 'image') {
        setPreviewUrl(signedUrl);
      } else if (doc.file_type === 'docx') {
        const resp = await fetch(signedUrl);
        if (!resp.ok) throw new Error(`Không tải được file Word (mã lỗi ${resp.status}).`);
        const ab = await resp.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer: ab });
        if (loadSeqRef.current !== seq) return;
        setPreviewHtml(result.value);
      } else if (doc.file_type === 'xlsx') {
        const resp = await fetch(signedUrl);
        if (!resp.ok) throw new Error(`Không tải được file Excel (mã lỗi ${resp.status}).`);
        const ab = await resp.arrayBuffer();
        const wb = XLSX.read(ab, { type: 'array' });
        const meta = wb.Workbook?.Sheets ?? [];
        const sheets: Array<{ name: string; html: string }> = [];
        wb.SheetNames.forEach((name, idx) => {
          if ((meta[idx]?.Hidden ?? 0) !== 0) return; // Never expose hidden sheets!
          const html = XLSX.utils.sheet_to_html(wb.Sheets[name]);
          sheets.push({ name, html });
        });
        if (loadSeqRef.current !== seq) return;
        if (sheets.length === 0) throw new Error('File Excel này không có sheet hiển thị nào.');
        setPreviewSheets(sheets);
      }
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setPreviewError(
        err instanceof Error
          ? err.message
          : 'Không thể tải tài liệu gốc. Vui lòng kiểm tra kết nối Internet.'
      );
    } finally {
      if (loadSeqRef.current === seq) {
        setLoadingPreview(false);
      }
    }
  };

  useEffect(() => {
    if (!initialDoc) return;
    setGroup('ALL');
    setQuery('');
    void handleOpenDoc(initialDoc);
    onConsumedInitialDoc?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDoc]);

  const renderIcon = (type: PriceDocument['file_type']) => {
    if (type === 'image') return <ImageIcon className="w-5 h-5 text-purple-600" />;
    if (type === 'xlsx') return <FileSpreadsheet className="w-5 h-5 text-emerald-600" />;
    if (type === 'docx') return <FileText className="w-5 h-5 text-blue-600" />;
    return <FileText className="w-5 h-5 text-rose-600" />;
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Header & Filter Bar */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Kho Tài Liệu Bảng Giá Gốc (PDF Ký Duyệt · Word · Ảnh · Quy Định)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Xem trực tiếp bản gốc đã ký duyệt của công ty ngay trong ứng dụng. Tự động ẩn các sheet nội bộ khi xem Excel.
            </p>
          </div>
          <div className="relative w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tài liệu (VD: quai, bao tan, flexo, vkd)..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['ALL', 'manh_nvl', 'gia_cong', 'quy_dinh', 'tham_khao'] as const).map((g) => (
            <button
              key={g}
              onClick={() => setGroup(g)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                group === g
                  ? 'bg-blue-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {DOC_GROUP_META[g].label}
            </button>
          ))}
        </div>
      </div>

      {/* Document Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {filteredDocs.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500">
            <FolderOpen className="w-10 h-10 text-slate-300 mb-2" />
            <div className="font-semibold text-slate-700">Chưa có tài liệu nào trong nhóm này</div>
            <p className="text-xs mt-1">Quản trị viên có thể tải lên các file PDF, Word, Ảnh, Excel tại tab Quản trị.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredDocs.map((doc) => {
              const badge = DOC_GROUP_META[doc.doc_group];
              return (
                <div
                  key={doc.id}
                  onClick={() => handleOpenDoc(doc)}
                  className="bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-md p-4 transition cursor-pointer flex flex-col justify-between gap-3 group"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                      {renderIcon(doc.file_type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badge.color}`}>
                          {badge.label.split(' (')[0]}
                        </span>
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {doc.file_type}
                        </span>
                      </div>
                      <h3 className="text-[14.5px] font-bold text-slate-900 group-hover:text-blue-700 leading-snug line-clamp-2">
                        {doc.title}
                      </h3>
                      {doc.description && (
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">{doc.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Hiệu lực: <strong className="text-slate-700">{formatDateVN(doc.effective_date)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                      <Eye className="w-3.5 h-3.5" />
                      Xem ({formatFileSize(doc.file_size)})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline Secure Document Viewer Modal */}
      {activeDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">{activeDoc.title}</h3>
                <div className="text-xs text-slate-500 mt-0.5">
                  File: {activeDoc.file_name} · Ngày hiệu lực: {formatDateVN(activeDoc.effective_date)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activeDoc.file_type === 'image' && (
                  <>
                    <button
                      onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                      className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      title="Thu nhỏ"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono text-slate-600 w-12 text-center">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                      className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      title="Phóng to"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  onClick={closeModal}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 relative">
              {loadingPreview ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-2">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
                  <span className="text-sm">Đang tải tài liệu gốc...</span>
                </div>
              ) : previewError ? (
                <div className="m-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex flex-wrap items-center justify-between gap-3">
                  <span>{previewError}</span>
                  <button
                    type="button"
                    onClick={() => handleOpenDoc(activeDoc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Thử lại
                  </button>
                </div>
              ) : activeDoc.file_type === 'pdf' && previewUrl ? (
                <iframe
                  src={`${previewUrl}#toolbar=1&navpanes=0`}
                  title={activeDoc.title}
                  className="w-full h-full border-0"
                />
              ) : activeDoc.file_type === 'image' && previewUrl ? (
                <div className="p-6 flex justify-center items-start min-h-full">
                  <img
                    src={previewUrl}
                    alt={activeDoc.title}
                    style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
                    className="max-w-full rounded-lg shadow-lg bg-white transition-transform"
                  />
                </div>
              ) : activeDoc.file_type === 'docx' && previewHtml ? (
                <div className="max-w-4xl mx-auto my-6 bg-white p-8 rounded-xl shadow-sm border border-slate-200 prose prose-sm prose-slate">
                  <div
                    className="[&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_th]:bg-slate-50 text-sm leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                </div>
              ) : activeDoc.file_type === 'xlsx' && previewSheets.length > 0 ? (
                <div className="h-full flex flex-col">
                  <div className="px-4 py-2 bg-white border-b border-slate-200 flex gap-1.5 overflow-x-auto shrink-0">
                    {previewSheets.map((s, idx) => (
                      <button
                        key={s.name}
                        onClick={() => setActiveSheetIdx(idx)}
                        className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          activeSheetIdx === idx
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex-1 overflow-auto p-4 bg-white [&_table]:border-collapse [&_td]:border [&_td]:border-slate-200 [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:text-xs"
                    dangerouslySetInnerHTML={{ __html: previewSheets[activeSheetIdx]?.html ?? '' }}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
