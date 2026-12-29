/** Re-check for software updates periodically while the desktop app stays open. */
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

const INSTALLER_PUBLIC_PATH = '/storage/v1/object/public/app-releases/KHO-GIA-NGUYEN-LIEU-setup.exe';

export function buildFallbackInstallerUrl(supabaseUrl: string | undefined | null): string | null {
  if (!supabaseUrl) return null;
  const trimmed = supabaseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return null;
  return `${trimmed}${INSTALLER_PUBLIC_PATH}`;
}

export function formatUpdateErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const lower = raw.toLowerCase();

  if (
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('dns') ||
    lower.includes('connection') ||
    lower.includes('offline')
  ) {
    return 'Không kết nối được máy chủ cập nhật. Hãy kiểm tra mạng hoặc tải bộ cài trực tiếp.';
  }

  if (lower.includes('signature') || lower.includes('verify') || lower.includes('pubkey')) {
    return 'Không xác thực được gói cập nhật tự động. Hãy bấm tải bộ cài .exe trực tiếp.';
  }

  return 'Cập nhật tự động chưa thành công. Bạn có thể thử lại hoặc tải bộ cài .exe trực tiếp.';
}
