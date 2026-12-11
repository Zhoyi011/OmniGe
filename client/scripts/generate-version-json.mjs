// client/scripts/generate-version-json.mjs
// Generates real version.json manifest from actual built release artifacts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const assetsDir = process.argv[2] || 'release-assets';
const version = (process.env.RELEASE_VERSION || '1.0.0').replace(/^v/i, '').trim();
const tag = process.env.RELEASE_TAG || `v${version}`;
const repo = process.env.GITHUB_REPOSITORY || '';
const notes = process.env.RELEASE_NOTES || '';
const webUrl = process.env.PUBLIC_WEB_ORIGIN || 'https://omnige.ai.studio';

if (!fs.existsSync(assetsDir)) {
  console.error(`❌ [generate-version-json] Directory not found: ${assetsDir}`);
  process.exit(1);
}

const files = fs.readdirSync(assetsDir).filter((name) => {
  const full = path.join(assetsDir, name);
  return fs.statSync(full).isFile() && name !== 'version.json';
});

const baseDownloadUrl = repo
  ? `https://github.com/${repo}/releases/download/${tag}`
  : '';

const artifacts = {};
const downloads = {};

for (const file of files) {
  const fullPath = path.join(assetsDir, file);
  const stat = fs.statSync(fullPath);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
  const url = baseDownloadUrl ? `${baseDownloadUrl}/${file}` : file;

  artifacts[file] = {
    filename: file,
    size: stat.size,
    sha256,
    url,
  };

  const lower = file.toLowerCase();
  if (lower.endsWith('.apk')) downloads.android = url;
  else if (lower.endsWith('.exe')) downloads.windows = url;
  else if (lower.endsWith('.appimage')) downloads.linuxAppImage = url;
  else if (lower.endsWith('.deb')) downloads.linuxDeb = url;
  else if (lower.endsWith('-web-dist.zip')) downloads.webDist = url;
}

const payload = {
  version,
  tag,
  publishedAt: new Date().toISOString(),
  notes,
  webUrl,
  releasePageUrl: repo ? `https://github.com/${repo}/releases/tag/${tag}` : '',
  downloads,
  artifacts,
};

const outPath = path.join(assetsDir, 'version.json');
fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf-8');
console.log(`✅ [generate-version-json] Generated ${outPath} with ${files.length} artifacts`);
