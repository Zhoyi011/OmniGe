// client/scripts/sync-version.mjs
// Keeps client/package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml version synchronized.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDir = path.resolve(__dirname, '..');

const inputVersion = (process.argv[2] || '').replace(/^v/i, '').trim();
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(inputVersion)) {
  console.error(`❌ [sync-version] Invalid semver version "${process.argv[2] || ''}". Expected e.g. 1.0.0`);
  process.exit(1);
}

// 1. client/package.json
const pkgPath = path.join(clientDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
pkg.version = inputVersion;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');

// 2. client/src-tauri/tauri.conf.json
const tauriConfPath = path.join(clientDir, 'src-tauri', 'tauri.conf.json');
if (fs.existsSync(tauriConfPath)) {
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf-8'));
  tauriConf.version = inputVersion;
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf-8');
}

// 3. client/src-tauri/Cargo.toml
const cargoPath = path.join(clientDir, 'src-tauri', 'Cargo.toml');
if (fs.existsSync(cargoPath)) {
  let cargo = fs.readFileSync(cargoPath, 'utf-8');
  cargo = cargo.replace(/^version\s*=\s*"[^"]+"/m, `version = "${inputVersion}"`);
  fs.writeFileSync(cargoPath, cargo, 'utf-8');
}

console.log(`✅ [sync-version] Synchronized app version to ${inputVersion}`);
