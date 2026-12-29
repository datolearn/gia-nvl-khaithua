export const SEMVER_RE = /^\d+\.\d+\.\d+$/;

export const DEFAULT_RELEASE_NOTES =
  'Bản cập nhật phần mềm tra cứu Bảng giá NVL & Gia công.';

const MAX_NOTES_LENGTH = 500;

/**
 * Extract `version = "..."` strictly from the `[package]` section of Cargo.toml
 * so dependency versions under `[dependencies]` are never matched.
 */
export function extractCargoVersion(cargoTomlText) {
  const lines = cargoTomlText.split(/\r?\n/);
  let inPackage = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      inPackage = trimmed === '[package]';
      continue;
    }
    if (!inPackage) continue;
    const match = trimmed.match(/^version\s*=\s*"([^"]+)"/);
    if (match) return match[1];
  }
  return null;
}

/**
 * Replace `version = "..."` strictly inside `[package]` of Cargo.toml,
 * preserving the file's original line endings.
 */
export function replaceCargoVersion(cargoTomlText, nextVersion) {
  if (!SEMVER_RE.test(nextVersion)) {
    throw new Error(`Invalid semver version: ${nextVersion}`);
  }
  const eol = cargoTomlText.includes('\r\n') ? '\r\n' : '\n';
  const lines = cargoTomlText.split(/\r?\n/);
  let inPackage = false;
  let replaced = false;

  const updated = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      inPackage = trimmed === '[package]';
      return line;
    }
    if (inPackage && !replaced && /^version\s*=\s*"[^"]+"/.test(trimmed)) {
      replaced = true;
      return line.replace(/^(version\s*=\s*)"[^"]+"/, `$1"${nextVersion}"`);
    }
    return line;
  });

  if (!replaced) {
    throw new Error('Could not find version field inside [package] in Cargo.toml');
  }
  return updated.join(eol);
}

/**
 * Normalize a git tag or ref like `refs/tags/v1.0.31` or `v1.0.31` -> `1.0.31`.
 * Returns null if the ref is not a version tag (e.g., `refs/heads/main`).
 */
export function extractTagVersion(gitRef) {
  if (!gitRef) return null;
  const trimmed = String(gitRef).trim();
  const match = trimmed.match(/^(?:refs\/tags\/)?v(.+)$/);
  return match ? match[1] : null;
}

/**
 * Verify package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml,
 * and optional git tag ref all agree on a valid x.y.z version.
 */
export function validateVersionSync({ pkgVersion, tauriVersion, cargoVersion, gitRef = null }) {
  const errors = [];
  const entries = [
    ['package.json', pkgVersion],
    ['src-tauri/tauri.conf.json', tauriVersion],
    ['src-tauri/Cargo.toml', cargoVersion],
  ];

  for (const [label, value] of entries) {
    if (!value || !SEMVER_RE.test(String(value))) {
      errors.push(`${label} có version không hợp lệ: "${value ?? ''}" (cần dạng X.Y.Z).`);
    }
  }

  const distinct = new Set(entries.map(([, v]) => v));
  if (distinct.size > 1) {
    const summary = entries.map(([k, v]) => `${k}=${v ?? 'trống'}`).join(', ');
    errors.push(`Version chưa đồng bộ giữa 3 file: ${summary}.`);
  }

  const syncedVersion = distinct.size === 1 && SEMVER_RE.test(String(pkgVersion)) ? String(pkgVersion) : null;

  const tagVersion = extractTagVersion(gitRef);
  if (tagVersion !== null) {
    if (!SEMVER_RE.test(tagVersion)) {
      errors.push(`Tag "${gitRef}" không đúng định dạng vX.Y.Z.`);
    } else if (syncedVersion && tagVersion !== syncedVersion) {
      errors.push(`Tag v${tagVersion} không khớp version trong code (${syncedVersion}).`);
    }
  }

  return {
    ok: errors.length === 0,
    version: syncedVersion,
    errors,
  };
}

/**
 * Clean and bound release notes text for latest.json and GitHub Release body.
 */
export function resolveReleaseNotes(rawNotes, fallback = DEFAULT_RELEASE_NOTES) {
  if (typeof rawNotes !== 'string') return fallback;
  const cleaned = rawNotes
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  if (cleaned.length <= MAX_NOTES_LENGTH) return cleaned;
  return `${cleaned.slice(0, MAX_NOTES_LENGTH - 1).trimEnd()}…`;
}
