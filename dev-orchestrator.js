// dev-orchestrator.js
import { spawn } from 'child_process';

console.log('🏁 [Orchestrator] Starting Full-Stack Services...');

// 1. Start the Backend Express Server on Port 3001
const server = spawn('node', ['server/src/app.js'], {
  stdio: 'inherit',
  env: { ...process.env, BACKEND_PORT: '3001' }
});

server.on('exit', (code, signal) => {
  console.log(`❌ [Orchestrator] Backend Server exited with code ${code}, signal ${signal}`);
});

// 2. Start the Vite Frontend on Port 3000
const vite = spawn('npx', ['vite', '--port', '3000', '--host', '0.0.0.0'], {
  cwd: './client',
  stdio: 'inherit'
});

vite.on('exit', (code, signal) => {
  console.log(`❌ [Orchestrator] Vite Dev Server exited with code ${code}, signal ${signal}`);
  server.kill('SIGTERM');
  process.exit(code || 0);
});

// Handle graceful termination of children
const cleanup = () => {
  console.log('🧹 [Orchestrator] Shutting down children...');
  server.kill('SIGINT');
  vite.kill('SIGINT');
  process.exit();
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

