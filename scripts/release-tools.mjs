import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  DEFAULT_RELEASE_NOTES,
  SEMVER_RE,
  extractCargoVersion,
  extractTagVersion,
  replaceCargoVersion,
  resolveReleaseNotes,
  validateVersionSync,
} from './release-utils.mjs';

const PKG_PATH = 'package.json';
const TAURI_PATH = 'src-tauri/tauri.conf.json';
const CARGO_PATH = 'src-tauri/Cargo.toml';

function readVersions() {
  const pkgRaw = fs.readFileSync(PKG_PATH, 'utf8');
  const tauriRaw = fs.readFileSync(TAURI_PATH, 'utf8');
  const cargoRaw = fs.readFileSync(CARGO_PATH, 'utf8');
  const pkg = JSON.parse(pkgRaw);
  const tauri = JSON.parse(tauriRaw);
  return {
    pkgRaw,
    tauriRaw,
    cargoRaw,
    pkgVersion: pkg.version,
    tauriVersion: tauri.version,
    cargoVersion: extractCargoVersion(cargoRaw),
  };
}

function replaceJsonVersion(rawText, nextVersion) {
  const updated = rawText.replace(/("version"\s*:\s*)"[^"]+"/, `$1"${nextVersion}"`);
  if (updated === rawText && !rawText.includes(`"${nextVersion}"`)) {
    throw new Error('Could not update "version" field in JSON file');
  }
  return updated;
}

function runCheck(args) {
  const tagIdx = args.indexOf('--tag');
  const gitRef = tagIdx >= 0 ? args[tagIdx + 1] : process.env.GITHUB_REF ?? null;
  const { pkgVersion, tauriVersion, cargoVersion } = readVersions();
  const result = validateVersionSync({ pkgVersion, tauriVersion, cargoVersion, gitRef });

  if (!result.ok) {
    console.error('CHƯA ĐẠT — Kiểm tra đồng bộ version thất bại:');
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const tagVersion = extractTagVersion(gitRef);
  const tagNote = tagVersion ? ` (khớp tag v${tagVersion})` : '';
  console.log(`ĐẠT — Cả 3 file đều khớp version ${result.version}${tagNote}.`);
}

function runSet(args) {
  const rawArg = args[0];
  if (!rawArg) {
    console.error('Cách dùng: npm run version:set -- <X.Y.Z> (ví dụ: npm run version:set -- 1.0.31)');
    process.exit(1);
  }
  const nextVersion = rawArg.replace(/^v/i, '').trim();
  if (!SEMVER_RE.test(nextVersion)) {
    console.error(`Version không hợp lệ: "${rawArg}". Cần định dạng X.Y.Z (ví dụ 1.0.31).`);
    process.exit(1);
  }

  const { pkgRaw, tauriRaw, cargoRaw } = readVersions();
  fs.writeFileSync(PKG_PATH, replaceJsonVersion(pkgRaw, nextVersion), 'utf8');
  fs.writeFileSync(TAURI_PATH, replaceJsonVersion(tauriRaw, nextVersion), 'utf8');
  fs.writeFileSync(CARGO_PATH, replaceCargoVersion(cargoRaw, nextVersion), 'utf8');

  const check = validateVersionSync(readVersions());
  if (!check.ok) {
    console.error('Lỗi sau khi cập nhật version:', check.errors.join('; '));
    process.exit(1);
  }
  console.log(`Đã đồng bộ cả 3 file sang version ${nextVersion}.`);
}

function tryGit(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function detectRawReleaseNotes() {
  if (process.env.RELEASE_NOTES && process.env.RELEASE_NOTES.trim()) {
    return process.env.RELEASE_NOTES;
  }

  const tagVersion = extractTagVersion(process.env.GITHUB_REF);
  if (tagVersion) {
    const tagBody = tryGit(['tag', '-l', '--format=%(contents)', `v${tagVersion}`]);
    if (tagBody) return tagBody;
  }

  const lastSubject = tryGit(['log', '-1', '--pretty=%s']);
  if (lastSubject) return lastSubject;

  return DEFAULT_RELEASE_NOTES;
}

function runNotes(args) {
  const notes = resolveReleaseNotes(detectRawReleaseNotes());
  if (args.includes('--github-output') && process.env.GITHUB_OUTPUT) {
    const delimiter = 'RELEASE_NOTES_EOF';
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `notes<<${delimiter}\n${notes}\n${delimiter}\n`,
      'utf8'
    );
  }
  console.log(notes);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'check') {
  runCheck(rest);
} else if (cmd === 'set') {
  runSet(rest);
} else if (cmd === 'notes') {
  runNotes(rest);
} else {
  console.error('Lệnh hỗ trợ: check | set <X.Y.Z> | notes');
  process.exit(1);
}
