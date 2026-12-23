// aistudio/serve-prod.mjs
// 零依赖 Node.js 生产静态与 SPA 托管服务器（适配 AI Studio Publish / Cloud Run）

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const distRoot = fs.existsSync(path.join(rootDir, 'dist', 'index.html'))
  ? path.join(rootDir, 'dist')
  : path.join(rootDir, 'client', 'dist');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const NO_CACHE_FILES = new Set([
  '/index.html',
  '/version.json',
  '/sw.js',
  '/registerSW.js',
  '/manifest.webmanifest',
  '/manifest.json',
]);

function getCacheControl(urlPath) {
  if (urlPath === '/' || NO_CACHE_FILES.has(urlPath) || urlPath.endsWith('.html')) {
    return 'no-cache, no-store, must-revalidate';
  }
  if (urlPath.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function sendFile(req, res, filePath, urlPath, statusCode = 200) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  const headers = {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': getCacheControl(urlPath),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  if (req.method === 'HEAD') {
    res.writeHead(statusCode, headers);
    res.end();
    return;
  }

  res.writeHead(statusCode, headers);
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname = '/';
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(parsedUrl.pathname || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname === '/healthz' || pathname === '/_ah/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  const normalizedRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolvedCandidate = path.resolve(distRoot, normalizedRel);

  // 防止路径穿越攻击
  if (resolvedCandidate !== distRoot && !resolvedCandidate.startsWith(distRoot + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(resolvedCandidate) && fs.statSync(resolvedCandidate).isFile()) {
    sendFile(req, res, resolvedCandidate, pathname, 200);
    return;
  }

  // 若请求包含明确静态资源后缀但文件不存在，返回 404 避免把 JS/CSS 错误回退为 HTML
  const ext = path.extname(pathname).toLowerCase();
  if (ext && ext !== '.html') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const indexPath = path.join(distRoot, 'index.html');
  if (fs.existsSync(indexPath)) {
    sendFile(req, res, indexPath, '/index.html', 200);
    return;
  }

  res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Application bundle not found. Run npm run build first.');
});

server.listen(PORT, HOST, () => {
  console.log(`🌐 [OmniGe Prod] Serving ${distRoot} at http://${HOST}:${PORT}`);
});
