// aistudio/dev-orchestrator.js
// AI Studio Preview 纯前端启动脚本

import { spawn, execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, '..');
const clientDir = path.resolve(__dirname, '../client');

console.log('🚀 [AI Studio Orchestrator] 正在启动万物阁纯前端开发环境...');
console.log('📁 [AI Studio Orchestrator] 前端路径:', clientDir);

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';

const rootNodeModulesPath = path.join(rootDir, 'node_modules');
const rootViteEntryPath = path.join(rootNodeModulesPath, 'vite', 'bin', 'vite.js');
const nodeModulesPath = path.join(clientDir, 'node_modules');
const viteEntryPath = path.join(nodeModulesPath, 'vite', 'bin', 'vite.js');
const viteBinPath = path.join(nodeModulesPath, '.bin', isWin ? 'vite.cmd' : 'vite');

const hasBun = () => {
  try {
    execSync('bun --version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

let resolvedViteEntry = fs.existsSync(rootViteEntryPath)
  ? rootViteEntryPath
  : fs.existsSync(viteEntryPath)
  ? viteEntryPath
  : null;

if (!resolvedViteEntry) {
  console.log('📦 [AI Studio Orchestrator] 检测到 Vite 依赖缺失，正在安装根目录前端依赖...');
  try {
    if (hasBun()) {
      execSync('bun install', { cwd: rootDir, stdio: 'inherit' });
    } else {
      execSync(`${npmBin} install --legacy-peer-deps`, { cwd: rootDir, stdio: 'inherit' });
    }
    if (fs.existsSync(rootViteEntryPath)) {
      resolvedViteEntry = rootViteEntryPath;
    } else if (!fs.existsSync(viteEntryPath) || !fs.existsSync(viteBinPath)) {
      if (fs.existsSync(nodeModulesPath)) {
        fs.rmSync(nodeModulesPath, { recursive: true, force: true });
      }
      execSync(`${npmBin} install --legacy-peer-deps`, { cwd: clientDir, stdio: 'inherit' });
      resolvedViteEntry = viteEntryPath;
    }
    console.log('✅ [AI Studio Orchestrator] 前端依赖安装完成！');
  } catch (err) {
    console.error('❌ [AI Studio Orchestrator] 前端依赖安装失败:', err.message);
    process.exit(1);
  }
}

const viteProcess = resolvedViteEntry && fs.existsSync(resolvedViteEntry)
  ? spawn(process.execPath, [resolvedViteEntry, '--host', '0.0.0.0', '--port', '3000'], {
      cwd: clientDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        PORT: '3000',
        VITE_CWD: clientDir,
      },
    })
  : spawn(npmBin, ['run', 'dev', '--', '--host', '0.0.0.0', '--port', '3000'], {
      cwd: clientDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        PORT: '3000',
        VITE_CWD: clientDir,
      },
    });

let shuttingDown = false;

viteProcess.on('error', (error) => {
  console.error('❌ [AI Studio Orchestrator] 启动前端开发服务器失败:', error);
  process.exit(1);
});

viteProcess.on('exit', (code) => {
  if (shuttingDown) {
    process.exit(0);
  }
  process.exit(code ?? 0);
});

const cleanup = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!viteProcess || viteProcess.killed) {
    process.exit(0);
  }
  try {
    viteProcess.kill(signal || 'SIGTERM');
  } catch {
    process.exit(0);
  }
  setTimeout(() => {
    try {
      viteProcess.kill('SIGKILL');
    } catch {
      // ignore
    }
    process.exit(0);
  }, 1500).unref();
};

process.on('SIGINT', () => cleanup('SIGINT'));
process.on('SIGTERM', () => cleanup('SIGTERM'));
process.on('SIGHUP', () => cleanup('SIGHUP'));
