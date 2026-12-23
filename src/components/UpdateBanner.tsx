import React, { useEffect, useState } from 'react';
import { DownloadCloud, RefreshCw, X } from 'lucide-react';
import { isTauriRuntime } from '@/lib/supabase';

export const UpdateBanner: React.FC = () => {
  const [updateInfo, setUpdateInfo] = useState<{ version: string; body?: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [pendingUpdateObj, setPendingUpdateObj] = useState<{
    downloadAndInstall: (cb?: (ev: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;

    (async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (!cancelled && update?.available) {
          setUpdateInfo({ version: update.version, body: update.body ?? undefined });
          setPendingUpdateObj(update as unknown as typeof pendingUpdateObj);
        }
      } catch {
        // Silently ignore if offline or updater pubkey not yet configured
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (!updateInfo || dismissed) return null;

  const handleInstall = async () => {
    if (!pendingUpdateObj) return;
    setDownloading(true);
    try {
      let downloaded = 0;
      let total = 0;
      await pendingUpdateObj.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data?.contentLength ?? 0;
        } else if (event.event === 'Progress') {
          downloaded += event.data?.chunkLength ?? 0;
          if (total > 0) setProgress(Math.min(100, Math.round((downloaded / total) * 100)));
        } else if (event.event === 'Finished') {
          setProgress(100);
        }
      });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      console.error('Update failed:', err);
      setDownloading(false);
    }
  };

  return (
    <div className="bg-indigo-600 text-white px-4 py-2 text-xs flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <DownloadCloud className="w-4 h-4 shrink-0" />
        <span>
          Đã có bản cập nhật phần mềm mới <strong>v{updateInfo.version}</strong>
          {updateInfo.body ? ` — ${updateInfo.body}` : ''}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={handleInstall}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white text-indigo-700 font-semibold hover:bg-indigo-50 disabled:opacity-70 transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${downloading ? 'animate-spin' : ''}`} />
          {downloading ? `Đang tải ${progress}%...` : 'Cập nhật ngay'}
        </button>
        {!downloading && (
          <button
            onClick={() => setDismissed(true)}
            className="p-1 hover:bg-indigo-500 rounded cursor-pointer"
            title="Đóng"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
