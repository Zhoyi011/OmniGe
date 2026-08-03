// aistudio/dev-orchestrator.js
// AI Studio Preview 专用启动编排脚本：实现前后端 2-in-1 沙盒联调环境

import { spawn, execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const clientDir = path.resolve(__dirname, '../client');
const serverDir = path.resolve(__dirname, '../server');

console.log('🚀 [AI Studio Orchestrator] 正在初始化 AI Studio Preview 2-in-1 前后端联调环境...');
console.log('📁 [AI Studio Orchestrator] 前端路径:', clientDir);
console.log('📁 [AI Studio Orchestrator] 后端路径:', serverDir);

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const nodeBin = 'node';

// 检查并自动补全依赖
const ensureDependencies = (dir, name) => {
  const nodeModulesPath = path.join(dir, 'node_modules');
  if (!fs.existsSync(nodeModulesPath)) {
    console.log(`📦 [AI Studio Orchestrator] 检测到 ${name} 缺失 node_modules，正在自动执行 npm install...`);
    try {
      execSync(`${npmBin} install`, { cwd: dir, stdio: 'inherit' });
      console.log(`✅ [AI Studio Orchestrator] ${name} 依赖安装完成！`);
    } catch (err) {
      console.error(`❌ [AI Studio Orchestrator] ${name} 依赖安装失败:`, err.message);
    }
  } else {
    console.log(`✅ [AI Studio Orchestrator] ${name} node_modules 已存在`);
  }
};

ensureDependencies(serverDir, '后端 (server)');
ensureDependencies(clientDir, '前端 (client)');

// 1. 在 server 目录下启动 Node API 后端服务器 (端口 5000)
console.log('📡 [AI Studio Orchestrator] 启动后端服务 (端口: 5000)...');
const serverProcess = spawn(nodeBin, ['src/app.js'], {
  cwd: serverDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: '5000',
    BACKEND_PORT: '5000'
  }
});

serverProcess.on('error', (error) => {
  console.error('❌ [AI Studio Orchestrator] 启动后端服务失败:', error);
});

serverProcess.on('exit', (code, signal) => {
  console.log(`ℹ️ [AI Studio Orchestrator] 后端服务退出，退出码: ${code}, 信号: ${signal}`);
});

// 2. 在 client 目录下启动 Vite 开发服务器，强制绑定 0.0.0.0:3000 (代理 /api -> http://127.0.0.1:5000)
console.log('🎨 [AI Studio Orchestrator] 启动前端开发服务器 (端口: 3000, 代理 /api -> http://127.0.0.1:5000)...');
const viteProcess = spawn(npmBin, ['run', 'dev', '--', '--host', '0.0.0.0', '--port', '3000'], {
  cwd: clientDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: '3000',
    VITE_CWD: clientDir,
    VITE_BACKEND_TARGET: 'http://127.0.0.1:5000'
  }
});

viteProcess.on('error', (error) => {
  console.error('❌ [AI Studio Orchestrator] 启动前端开发服务器失败:', error);
  process.exit(1);
});

viteProcess.on('exit', (code, signal) => {
  console.log(`ℹ️ [AI Studio Orchestrator] 前端开发服务器退出，退出码: ${code}, 信号: ${signal}`);
  if (code !== 0 && code !== null) {
    if (serverProcess) serverProcess.kill('SIGTERM');
    process.exit(code);
  }
});

const cleanup = () => {
  console.log('🧹 [AI Studio Orchestrator] 正在清理前后端进程...');
  if (serverProcess && !serverProcess.killed) serverProcess.kill('SIGINT');
  if (viteProcess && !viteProcess.killed) viteProcess.kill('SIGINT');
  process.exit(0);
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
