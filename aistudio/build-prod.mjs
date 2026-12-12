// aistudio/build-prod.mjs
// 统一构建脚本：兼容 AI Studio Publish、Cloud Run 容器部署、Tauri V2 与 Capacitor

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const rootNodeModulesDir = path.join(rootDir, 'node_modules');
const clientDir = path.join(rootDir, 'client');
const clientNodeModulesDir = path.join(clientDir, 'node_modules');
const clientDistDir = path.join(clientDir, 'dist');
const clientDevDistDir = path.join(clientDir, 'dev-dist');
const rootDistDir = path.join(rootDir, 'dist');
const tempNpmCacheDir = '/tmp/.omnige-npm-cache';

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';

function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) vars[key] = val;
  }
  return vars;
}

function hasDepsIn(nodeModulesPath) {
  const viteBin = path.join(nodeModulesPath, 'vite', 'bin', 'vite.js');
  const pwaPluginPkg = path.join(
    nodeModulesPath,
    'vite-plugin-pwa',
    'package.json'
  );
  return fs.existsSync(viteBin) && fs.existsSync(pwaPluginPkg);
}

function ensureBuildDependencies() {
  if (hasDepsIn(rootNodeModulesDir) || hasDepsIn(clientNodeModulesDir)) {
    return false;
  }

  console.log('📦 [AI Studio Build] 检测到前端构建依赖缺失，正在临时安装构建依赖...');
  execSync(`${npmBin} install --legacy-peer-deps --include=dev --no-audit --no-fund`, {
    cwd: clientDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      npm_config_cache: tempNpmCacheDir,
    },
  });
  return true;
}

function syncDistToRoot() {
  if (!fs.existsSync(clientDistDir)) {
    throw new Error(`未找到前端构建产物目录: ${clientDistDir}`);
  }

  fs.rmSync(rootDistDir, { recursive: true, force: true });
  fs.cpSync(clientDistDir, rootDistDir, { recursive: true });

  // 兜底复制 favicon.ico 到产物目录，避免浏览器请求 /favicon.ico 报错
  const rootFavicon = path.join(rootDir, 'favicon.ico');
  const publicFavicon = path.join(rootDir, 'public', 'favicon.ico');
  const sourceFavicon = fs.existsSync(publicFavicon)
    ? publicFavicon
    : fs.existsSync(rootFavicon)
    ? rootFavicon
    : null;

  if (sourceFavicon) {
    const clientDistFavicon = path.join(clientDistDir, 'favicon.ico');
    const rootDistFavicon = path.join(rootDistDir, 'favicon.ico');
    if (!fs.existsSync(clientDistFavicon)) {
      fs.copyFileSync(sourceFavicon, clientDistFavicon);
    }
    if (!fs.existsSync(rootDistFavicon)) {
      fs.copyFileSync(sourceFavicon, rootDistFavicon);
    }
  }
}

const hadClientNodeModules = fs.existsSync(clientNodeModulesDir);
let installedByBuild = false;

try {
  installedByBuild = ensureBuildDependencies();

  // 合并根目录 .env（如 AI Studio 环境变量注入）到构建进程，优先保留已设置的 process.env
  const rootEnv = parseEnvFile(path.join(rootDir, '.env'));
  const buildEnv = { ...rootEnv, ...process.env };

  const viteEntry = hasDepsIn(rootNodeModulesDir)
    ? path.join(rootNodeModulesDir, 'vite', 'bin', 'vite.js')
    : path.join(clientNodeModulesDir, 'vite', 'bin', 'vite.js');

  console.log('🔨 [AI Studio Build] 正在编译 Vite + PWA 生产包...');
  execSync(`"${process.execPath}" "${viteEntry}" build`, {
    cwd: clientDir,
    stdio: 'inherit',
    env: buildEnv,
  });

  syncDistToRoot();
  console.log('✅ [AI Studio Build] 构建完成，已生成生产产物 /dist');
} catch (error) {
  console.error('❌ [AI Studio Build] 构建失败:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  // 确保任何构建期产生的 client/node_modules 与临时缓存被彻底清理，避免超过 250 MB 发布限制
  if (!hadClientNodeModules || installedByBuild || process.env.AISTUDIO_CLEAN_CLIENT_MODULES === '1') {
    fs.rmSync(clientNodeModulesDir, { recursive: true, force: true });
    fs.rmSync(clientDistDir, { recursive: true, force: true });
    fs.rmSync(clientDevDistDir, { recursive: true, force: true });
    fs.rmSync(tempNpmCacheDir, { recursive: true, force: true });
  }
}
