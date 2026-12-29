import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  RotateCw,
  ZoomIn,
  ZoomOut,
  RefreshCcw,
  AlertCircle,
} from 'lucide-react';
import { attachmentKindFromMeta } from '@/lib/purchase';
import { createPurchaseSignedUrl, downloadPurchaseBlob } from '@/lib/purchaseService';
import { formatFileSize } from '@/lib/text';

interface PurchaseAttachmentPreviewProps {
  bucket: string;
  filePath: string;
  fileName: string;
  mimeType?: string;
  fileSize?: number;
  /** Compact mode fits inside a detail panel; tall mode is used in a modal */
  heightClass?: string;
}

/** Session-wide blob URL cache so switching back and forth between attachments is instant */
const blobUrlCache = new Map<string, string>();

export const PurchaseAttachmentPreview: React.FC<PurchaseAttachmentPreviewProps> = ({
  bucket,
  filePath,
  fileName,
  mimeType = '',
  fileSize,
  heightClass = 'h-[420px]',
}) => {
  const kind = attachmentKindFromMeta(fileName, mimeType);
  const cacheKey = `${bucket}:${filePath}`;
  const [url, setUrl] = useState<string | null>(() => blobUrlCache.get(cacheKey) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const imgWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setError(null);

    if (kind !== 'image' && kind !== 'pdf') {
      setUrl(null);
      setLoading(false);
      return;
    }

    const cached = blobUrlCache.get(cacheKey);
    if (cached) {
      setUrl(cached);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setUrl(null);
    downloadPurchaseBlob(bucket, filePath)
      .then((blob) => {
        if (!active) return;
        const objectUrl = URL.createObjectURL(blob);
        blobUrlCache.set(cacheKey, objectUrl);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Không tải được file xem trước.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bucket, filePath, cacheKey, kind]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await downloadPurchaseBlob(bucket, filePath);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được tệp xuống máy.');
    } finally {
      setDownloading(false);
    }
  };

  const handleOpenExternal = async () => {
    try {
      const signed = await createPurchaseSignedUrl(bucket, filePath, 300);
      window.open(signed, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không mở được tệp ở cửa sổ mới.');
    }
  };

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom((z) => Math.max(0.5, Math.min(4, Math.round((z + (e.deltaY < 0 ? 0.25 : -0.25)) * 100) / 100)));
  };

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col">
      {/* Toolbar */}
      <div className="px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {kind === 'excel' ? (
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
          ) : (
            <FileText className="w-4 h-4 text-blue-700 shrink-0" />
          )}
          <span className="text-xs font-semibold text-slate-800 truncate max-w-[280px]" title={fileName}>
            {fileName}
          </span>
          {typeof fileSize === 'number' && fileSize > 0 && (
            <span className="text-[11px] text-slate-400 shrink-0">({formatFileSize(fileSize)})</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {kind === 'image' && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                title="Thu nhỏ"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-slate-600 min-w-[38px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                title="Phóng to"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                title="Xoay 90°"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              {(zoom !== 1 || rotation !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setRotation(0);
                  }}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                  title="Đặt lại khung nhìn"
                >
                  <RefreshCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="w-px h-4 bg-slate-200 mx-1" />
            </>
          )}
          <button
            type="button"
            onClick={handleOpenExternal}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer"
            title="Mở ở cửa sổ mới"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Mở
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold cursor-pointer disabled:opacity-60"
            title="Tải về máy"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Tải về
          </button>
        </div>
      </div>

      {/* Viewer body */}
      <div className={`relative w-full ${heightClass} overflow-auto bg-slate-100/80`}>
        {error && (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center text-rose-700 text-xs gap-2">
            <AlertCircle className="w-5 h-5" />
            <span>{error}</span>
          </div>
        )}

        {!error && loading && (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            <span>Đang tải tệp đối chiếu...</span>
          </div>
        )}

        {!error && !loading && kind === 'image' && url && (
          <div
            ref={imgWrapRef}
            onWheel={handleWheel}
            className="min-h-full min-w-full flex items-center justify-center p-4"
          >
            <img
              src={url}
              alt={fileName}
              draggable={false}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: 'center center',
              }}
              className="max-w-full max-h-full object-contain rounded shadow-sm bg-white transition-transform duration-150"
            />
          </div>
        )}

        {!error && !loading && kind === 'pdf' && url && (
          <iframe src={url} title={fileName} className="w-full h-full bg-white border-0" />
        )}

        {!error && !loading && (kind === 'excel' || kind === 'other') && (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <FileSpreadsheet className="w-6 h-6 text-emerald-700" />
            </div>
            <div className="space-y-1 max-w-sm">
              <div className="text-sm font-bold text-slate-800 break-all">{fileName}</div>
              <div className="text-xs text-slate-500">
                Tệp Excel / tài liệu đính kèm không xem trực tiếp trong khung này. Bấm <strong>Tải về</strong> để mở bằng Excel trên máy.
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Tải tệp Excel về máy
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
