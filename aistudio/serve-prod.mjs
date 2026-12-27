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

const AI_PROXY_ROUTE = '/api/supabase-functions/ai-proxy';
const MAX_PROXY_BODY_BYTES = 2 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 55_000;
const FORWARDED_REQ_HEADERS = [
  'authorization',
  'apikey',
  'content-type',
  'x-client-info',
  'x-supabase-api-version',
];
const FORWARDED_RES_HEADERS = ['content-type', 'retry-after'];

function readEnvFileValue(filePath, key) {
  if (!fs.existsSync(filePath)) return '';
  try {
    const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      if (line.slice(0, eqIdx).trim() !== key) continue;
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      return val.trim();
    }
  } catch {
    return '';
  }
  return '';
}

function resolveAiProxyUpstreamUrl() {
  const raw = (
    process.env.VITE_SUPABASE_URL ||
    readEnvFileValue(path.join(rootDir, '.env'), 'VITE_SUPABASE_URL') ||
    readEnvFileValue(path.join(rootDir, 'client', '.env'), 'VITE_SUPABASE_URL') ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return null;
    return `${parsed.origin}/functions/v1/ai-proxy`;
  } catch {
    return null;
  }
}

const AI_PROXY_UPSTREAM_URL = resolveAiProxyUpstreamUrl();

function readRequestBodyLimited(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function handleAiProxyRelay(req, res) {
  if (!AI_PROXY_UPSTREAM_URL) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Upstream AI proxy URL is not configured' }));
    return;
  }
  let bodyBuffer;
  try {
    bodyBuffer = await readRequestBodyLimited(req, MAX_PROXY_BODY_BYTES);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
    res.writeHead(tooLarge ? 413 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: tooLarge ? 'Request body too large' : 'Invalid request body' }));
    return;
  }

  const upstreamHeaders = {};
  for (const name of FORWARDED_REQ_HEADERS) {
    const val = req.headers[name];
    if (typeof val === 'string' && val.trim()) {
      upstreamHeaders[name] = val;
    }
  }

  try {
    const upstreamRes = await fetch(AI_PROXY_UPSTREAM_URL, {
      method: 'POST',
      headers: upstreamHeaders,
      body: bodyBuffer,
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
    const outHeaders = { 'Cache-Control': 'no-store' };
    for (const name of FORWARDED_RES_HEADERS) {
      const val = upstreamRes.headers.get(name);
      if (val) outHeaders[name] = val;
    }
    if (!outHeaders['content-type']) {
      outHeaders['content-type'] = 'application/json; charset=utf-8';
    }
    const payload = Buffer.from(await upstreamRes.arrayBuffer());
    res.writeHead(upstreamRes.status, outHeaders);
    res.end(payload);
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    res.writeHead(isTimeout ? 504 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: isTimeout ? 'Upstream AI proxy timeout' : 'Failed to reach upstream AI proxy',
      })
    );
  }
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  let pathname = '/';
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(parsedUrl.pathname || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname === AI_PROXY_ROUTE) {
    if (method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }
    void handleAiProxyRelay(req, res);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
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
