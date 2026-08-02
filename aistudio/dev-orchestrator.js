// aistudio/dev-orchestrator.js
// AI Studio Preview 专用启动编排脚本

import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const clientDir = path.resolve(__dirname, '../client');

console.log('🚀 [AI Studio Orchestrator] 正在初始化 AI Studio Preview 隔离启动环境...');
console.log('📁 [AI Studio Orchestrator] 目标前端资源路径:', clientDir);

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';

// 在 client 目录下拉起 Vite 开发服务器，强制绑定 0.0.0.0:3000
const viteProcess = spawn(npmBin, ['run', 'dev', '--', '--host', '0.0.0.0', '--port', '3000'], {
  cwd: clientDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: '3000',
    VITE_CWD: clientDir
  }
});

viteProcess.on('error', (error) => {
  console.error('❌ [AI Studio Orchestrator] 启动前端开发服务器失败:', error);
  process.exit(1);
});

viteProcess.on('exit', (code, signal) => {
  console.log(`ℹ️ [AI Studio Orchestrator] 前端开发服务器退出，退出码: ${code}, 信号: ${signal}`);
  if (code !== 0 && code !== null) {
    process.exit(code);
  }
});

process.on('SIGINT', () => {
  viteProcess.kill('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  viteProcess.kill('SIGTERM');
  process.exit(0);
});
