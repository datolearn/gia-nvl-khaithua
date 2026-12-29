/**
 * Runs in GitHub Actions after the Tauri build: uploads the signed installers to Supabase
 * Storage, then latest.json, which is the file installed apps read to find updates.
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveReleaseNotes } from './release-utils.mjs';

const { SUPABASE_URL, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN } = process.env;
const AUDIENCE = 'gia-nvl-khaithua-releases';
const BUNDLE = process.env.BUNDLE_DIR ?? 'src-tauri/target/release/bundle';

const { version } = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const base = `${SUPABASE_URL}/storage/v1`;

function findBuild(dir, ext) {
  const names = fs.readdirSync(path.join(BUNDLE, dir)).filter((n) => n.includes(`_${version}_`) && n.endsWith(ext));
  if (names.length !== 1) throw new Error(`Expected one ${ext} for ${version} in ${dir}, found ${names.length}`);
  const file = path.join(BUNDLE, dir, names[0]);
  return { body: fs.readFileSync(file), signature: fs.readFileSync(`${file}.sig`, 'utf8').trim() };
}

async function expectOk(res, what) {
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${await res.text()}`);
  return res;
}

const exe = findBuild('nsis', '-setup.exe');
const msi = findBuild('msi', '.msi');
const exePath = `v${version}/KHO-GIA-NGUYEN-LIEU_${version}_x64-setup.exe`;
const msiPath = `v${version}/KHO-GIA-NGUYEN-LIEU_${version}_x64.msi`;
const publicUrl = (p) => `${base}/object/public/app-releases/${p}`;
const entry = (build, p) => ({ signature: build.signature, url: publicUrl(p) });

const latest = {
  version,
  notes: resolveReleaseNotes(process.env.RELEASE_NOTES),
  pub_date: new Date().toISOString(),
  platforms: {
    // Same fallback as the GitHub release: builds that do not say how they were installed use the MSI
    'windows-x86_64': entry(msi, msiPath),
    'windows-x86_64-msi': entry(msi, msiPath),
    'windows-x86_64-nsis': entry(exe, exePath),
  },
};

const uploads = [
  [exePath, exe.body, 'application/octet-stream', 31536000],
  [msiPath, msi.body, 'application/octet-stream', 31536000],
  // Fixed link for installing on a new computer
  ['KHO-GIA-NGUYEN-LIEU-setup.exe', exe.body, 'application/octet-stream', 60],
  // Last, so no app is told about a version whose files are not there yet
  ['latest.json', JSON.stringify(latest, null, 2), 'application/json', 60],
];

const tokenRes = await expectOk(
  await fetch(`${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${AUDIENCE}`, {
    headers: { authorization: `Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
  }),
  'GitHub token'
);
const { value: token } = await tokenRes.json();

const linksRes = await expectOk(
  await fetch(`${SUPABASE_URL}/functions/v1/publish-release`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ files: uploads.map(([p]) => p) }),
  }),
  'Upload links'
);
const { urls } = await linksRes.json();

for (const [p, body, type, maxAge] of uploads) {
  await expectOk(
    await fetch(urls[p], {
      method: 'PUT',
      headers: { 'content-type': type, 'cache-control': `max-age=${maxAge}`, 'x-upsert': 'true' },
      body,
    }),
    p
  );
  console.log(`Uploaded ${p}`);
}

const live = await (await expectOk(await fetch(`${publicUrl('latest.json')}?v=${version}`), 'Check latest.json')).json();
if (live.version !== version) throw new Error(`latest.json still says ${live.version}`);
for (const { url } of Object.values(live.platforms)) await expectOk(await fetch(url, { method: 'HEAD' }), url);
console.log(`Update ${version} is live`);
