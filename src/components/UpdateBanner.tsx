import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, DownloadCloud, ExternalLink, RefreshCw, X } from 'lucide-react';
import { isTauriRuntime } from '@/lib/supabase';
import {
  UPDATE_CHECK_INTERVAL_MS,
  buildFallbackInstallerUrl,
  formatUpdateErrorMessage,
} from '@/lib/updater';

export interface UpdateCheckStatus {
  state: 'checking' | 'up-to-date' | 'available' | 'error' | 'offline';
  version?: string;
  message?: string;
}

interface UpdateBannerProps {
  /** Incrementing this counter triggers a manual update check from outside (e.g., footer button). */
  checkSignal?: number;
  onCheckStatus?: (status: UpdateCheckStatus) => void;
}

interface TauriUpdateHandle {
  available?: boolean;
  version: string;
  body?: string | null;
  downloadAndInstall: (
    cb?: (ev: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void
  ) => Promise<void>;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({ checkSignal = 0, onCheckStatus }) => {
  const [updateInfo, setUpdateInfo] = useState<{ version: string; body?: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const pendingUpdateRef = useRef<TauriUpdateHandle | null>(null);
  const checkingRef = useRef(false);
  const onCheckStatusRef = useRef(onCheckStatus);
  onCheckStatusRef.current = onCheckStatus;

  const fallbackUrl = buildFallbackInstallerUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);

  const runCheck = useCallback(async (manual: boolean) => {
    if (checkingRef.current) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (manual) {
        onCheckStatusRef.current?.({
          state: 'offline',
          message: 'Máy đang mất mạng, chưa kiểm tra cập nhật được.',
        });
      }
      return;
    }

    if (!isTauriRuntime()) {
      if (manual) {
        onCheckStatusRef.current?.({
          state: 'up-to-date',
          message: 'Đang chạy bản trình duyệt web, luôn dùng phiên bản mới nhất.',
        });
      }
      return;
    }

    checkingRef.current = true;
    if (manual) onCheckStatusRef.current?.({ state: 'checking' });

    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = (await check()) as unknown as TauriUpdateHandle | null;
      if (update?.available) {
        pendingUpdateRef.current = update;
        setUpdateInfo({ version: update.version, body: update.body ?? undefined });
        setInstallError(null);
        setDismissed(false);
        if (manual) {
          onCheckStatusRef.current?.({
            state: 'available',
            version: update.version,
            message: `Đã có bản cập nhật mới v${update.version}. Xem thanh thông báo phía trên để cài đặt.`,
          });
        }
      } else if (manual) {
        onCheckStatusRef.current?.({
          state: 'up-to-date',
          message: 'Bạn đang dùng phiên bản phần mềm mới nhất.',
        });
      }
    } catch (err) {
      if (manual) {
        onCheckStatusRef.current?.({
          state: 'error',
          message: formatUpdateErrorMessage(err),
        });
      }
    } finally {
      checkingRef.current = false;
    }
  }, []);

  // Silent check on startup + periodic background checks while the app remains open
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void runCheck(false);
    const timer = window.setInterval(() => {
      void runCheck(false);
    }, UPDATE_CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [runCheck]);

  // Manual check triggered from the status bar
  useEffect(() => {
    if (checkSignal > 0) {
      void runCheck(true);
    }
  }, [checkSignal, runCheck]);

  const handleOpenFallbackInstaller = async () => {
    if (!fallbackUrl) return;
    try {
      if (isTauriRuntime()) {
        const { open } = await import('@tauri-apps/plugin-shell');
        await open(fallbackUrl);
      } else {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleInstall = async () => {
    if (downloading) return;
    setDownloading(true);
    setProgress(0);
    setInstallError(null);

    try {
      let handle = pendingUpdateRef.current;
      if (!handle && isTauriRuntime()) {
        const { check } = await import('@tauri-apps/plugin-updater');
        const fresh = (await check()) as unknown as TauriUpdateHandle | null;
        if (fresh?.available) {
          handle = fresh;
          pendingUpdateRef.current = fresh;
        }
      }
      if (!handle) {
        throw new Error('Update handle unavailable');
      }

      let downloaded = 0;
      let total = 0;
      await handle.downloadAndInstall((event) => {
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
      // Clear cached handle so a retry requests a clean download
      pendingUpdateRef.current = null;
      setInstallError(formatUpdateErrorMessage(err));
      setDownloading(false);
    }
  };

  if (!updateInfo || dismissed) return null;

  return (
    <div
      className={`${
        installError
          ? 'bg-amber-600 border-b border-amber-500/80'
          : 'bg-blue-700 border-b border-blue-600/80'
      } text-white px-4 py-2 text-[12.5px] flex flex-wrap items-center justify-between gap-3 shrink-0`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {installError ? (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        ) : (
          <DownloadCloud className="w-4 h-4 shrink-0" />
        )}
        <span className="truncate">
          {installError ? (
            <>
              <strong>Lỗi cập nhật v{updateInfo.version}:</strong> {installError}
            </>
          ) : (
            <>
              Đã có bản cập nhật phần mềm mới <strong>v{updateInfo.version}</strong>
              {updateInfo.body ? ` — ${updateInfo.body}` : ''}
            </>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleInstall}
          disabled={downloading}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white font-semibold disabled:opacity-70 transition cursor-pointer ${
            installError
              ? 'text-amber-800 hover:bg-amber-50'
              : 'text-blue-800 hover:bg-blue-50'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${downloading ? 'animate-spin' : ''}`} />
          {downloading ? `Đang tải ${progress}%...` : installError ? 'Thử lại' : 'Cập nhật ngay'}
        </button>
        {installError && fallbackUrl && (
          <button
            type="button"
            onClick={handleOpenFallbackInstaller}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-900/40 hover:bg-amber-900/60 text-white font-semibold border border-white/30 transition cursor-pointer"
            title="Mở trình duyệt để tải trực tiếp file cài đặt Windows (.exe)"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Tải bộ cài .exe
          </button>
        )}
        {!downloading && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className={`p-1 rounded cursor-pointer ${
              installError ? 'hover:bg-amber-500' : 'hover:bg-blue-600'
            }`}
            title="Đóng"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
