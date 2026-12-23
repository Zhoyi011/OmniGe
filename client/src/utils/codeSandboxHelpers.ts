// client/src/utils/codeSandboxHelpers.ts
// 前端代码上传（HTML / CSS / JS）纯逻辑：校验、静态安全扫描、三者联动拼装、CSP 注入、序列化与轻量高亮分词

export const ALLOWED_CODE_EXTENSIONS = ['.html', '.htm', '.css', '.js'] as const;
export type CodeFileKind = 'html' | 'css' | 'js';

export const MAX_CODE_FILES = 5;
export const MAX_CODE_FILE_BYTES = 1 * 1024 * 1024; // 1MB
export const MAX_CODE_TOTAL_BYTES = 5 * 1024 * 1024; // 5MB

export const CODE_SANDBOX_ATTR = 'allow-scripts';
export const CODE_SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none';";

export type SecurityRiskCategory =
  | 'parent_access'
  | 'storage_access'
  | 'network_external'
  | 'dynamic_exec';

export interface SecurityFinding {
  file: string;
  line: number;
  category: SecurityRiskCategory;
  ruleId: string;
  label: string;
  snippet: string;
}

export interface SecurityScanResult {
  safe: boolean;
  findings: SecurityFinding[];
}

export interface CodeBundleFile {
  name: string;
  kind: CodeFileKind;
  size: number;
  content: string;
}

export interface CodeBundlePayload {
  type: 'code_bundle';
  v: 1;
  title: string;
  files: CodeBundleFile[];
  totalSize: number;
  scan?: SecurityScanResult;
}

export interface CodeHighlightToken {
  type: 'plain' | 'comment' | 'string' | 'keyword' | 'tag' | 'attr' | 'number';
  text: string;
}

const RISK_CATEGORY_LABELS: Record<SecurityRiskCategory, string> = {
  parent_access: '访问父页面/宿主机',
  storage_access: '读取本地存储/身份信息',
  network_external: '外部网络请求/外链加载',
  dynamic_exec: '动态执行与混淆代码',
};

export function getRiskCategoryLabel(category: SecurityRiskCategory): string {
  return RISK_CATEGORY_LABELS[category];
}

interface SecurityRule {
  id: string;
  category: SecurityRiskCategory;
  label: string;
  regex: RegExp;
}

const SECURITY_RULES: SecurityRule[] = [
  // 1. 尝试访问父页面 / 宿主机
  {
    id: 'window-parent',
    category: 'parent_access',
    label: '禁止访问 window.parent（父窗口）',
    regex: /\b(?:window|self|globalThis)\s*(?:\.\s*parent|\[\s*['"`]parent['"`]\s*\])/i,
  },
  {
    id: 'window-top',
    category: 'parent_access',
    label: '禁止访问 window.top（顶层窗口）',
    regex: /\b(?:window|self|globalThis)\s*(?:\.\s*top|\[\s*['"`]top['"`]\s*\])/i,
  },
  {
    id: 'bare-parent-member',
    category: 'parent_access',
    label: '禁止访问 parent 对象属性',
    regex: /(?:^|[^.\w$])parent\s*\./i,
  },
  {
    id: 'bare-top-member',
    category: 'parent_access',
    label: '禁止访问 top 对象属性',
    regex: /(?:^|[^.\w$])top\s*\./i,
  },
  {
    id: 'document-domain',
    category: 'parent_access',
    label: '禁止读写 document.domain',
    regex: /\bdocument\s*\.\s*domain\b/i,
  },
  {
    id: 'frame-element',
    category: 'parent_access',
    label: '禁止访问 frameElement',
    regex: /\bframeElement\b/i,
  },
  {
    id: 'location-replace',
    category: 'parent_access',
    label: '禁止使用 location.replace / assign 跳转外部',
    regex: /\blocation\s*\.\s*(?:replace|assign)\s*\(/i,
  },
  {
    id: 'location-href-assign',
    category: 'parent_access',
    label: '禁止改写 location.href 进行外部跳转',
    regex: /\blocation\s*\.\s*href\s*=/i,
  },
  {
    id: 'window-open',
    category: 'parent_access',
    label: '禁止调用 window.open 打开新窗口',
    regex: /\bwindow\s*\.\s*open\s*\(/i,
  },

  // 2. 尝试窃取存储或身份信息
  {
    id: 'document-cookie',
    category: 'storage_access',
    label: '禁止读写 document.cookie',
    regex: /\bdocument\s*\.\s*cookie\b/i,
  },
  {
    id: 'local-storage',
    category: 'storage_access',
    label: '禁止访问 localStorage',
    regex: /\blocalStorage\b/i,
  },
  {
    id: 'session-storage',
    category: 'storage_access',
    label: '禁止访问 sessionStorage',
    regex: /\bsessionStorage\b/i,
  },
  {
    id: 'indexed-db',
    category: 'storage_access',
    label: '禁止访问 indexedDB',
    regex: /\bindexedDB\b/i,
  },

  // 3. 外部网络请求或外链加载
  {
    id: 'fetch-api',
    category: 'network_external',
    label: '禁止发起 fetch() 网络请求',
    regex: /(?:^|[^.\w$])fetch\s*\(/i,
  },
  {
    id: 'xml-http-request',
    category: 'network_external',
    label: '禁止使用 XMLHttpRequest',
    regex: /\bXMLHttpRequest\b/i,
  },
  {
    id: 'websocket',
    category: 'network_external',
    label: '禁止创建 WebSocket 连接',
    regex: /\bWebSocket\b/i,
  },
  {
    id: 'event-source',
    category: 'network_external',
    label: '禁止创建 EventSource 连接',
    regex: /\bEventSource\b/i,
  },
  {
    id: 'send-beacon',
    category: 'network_external',
    label: '禁止调用 navigator.sendBeacon',
    regex: /\bnavigator\s*\.\s*sendBeacon\b/i,
  },
  {
    id: 'external-script-src',
    category: 'network_external',
    label: '禁止加载外部 <script src="http..."> 脚本',
    regex: /<script\b[^>]*\bsrc\s*=\s*['"]?\s*(?:https?:)?\/\//i,
  },
  {
    id: 'external-link-href',
    category: 'network_external',
    label: '禁止加载外部 <link href="http..."> 资源',
    regex: /<link\b[^>]*\bhref\s*=\s*['"]?\s*(?:https?:)?\/\//i,
  },
  {
    id: 'css-import-external',
    category: 'network_external',
    label: '禁止 CSS @import 引入外部链接',
    regex: /@import\s+(?:url\s*\(\s*)?['"]?\s*(?:https?:)?\/\//i,
  },
  {
    id: 'css-url-external',
    category: 'network_external',
    label: '禁止 CSS url() 引用外部链接',
    regex: /url\s*\(\s*['"]?\s*(?:https?:)?\/\//i,
  },

  // 4. 动态执行与混淆
  {
    id: 'eval-call',
    category: 'dynamic_exec',
    label: '禁止调用 eval()',
    regex: /(?:^|[^.\w$])eval\s*\(/i,
  },
  {
    id: 'new-function',
    category: 'dynamic_exec',
    label: '禁止使用 new Function()',
    regex: /\bnew\s+Function\s*\(/i,
  },
  {
    id: 'function-constructor',
    category: 'dynamic_exec',
    label: '禁止调用 Function() 动态构造代码',
    regex: /(?:^|[^.\w$])Function\s*\(/,
  },
  {
    id: 'set-timeout-string',
    category: 'dynamic_exec',
    label: '禁止 setTimeout 传入字符串代码执行',
    regex: /\bsetTimeout\s*\(\s*['"`]/i,
  },
  {
    id: 'set-interval-string',
    category: 'dynamic_exec',
    label: '禁止 setInterval 传入字符串代码执行',
    regex: /\bsetInterval\s*\(\s*['"`]/i,
  },
  {
    id: 'document-write',
    category: 'dynamic_exec',
    label: '禁止使用 document.write / writeln',
    regex: /\bdocument\s*\.\s*write(?:ln)?\s*\(/i,
  },
  {
    id: 'dynamic-import',
    category: 'dynamic_exec',
    label: '禁止使用动态 import()',
    regex: /(?:^|[^.\w$])import\s*\(/,
  },
];

export function getCodeFileExtension(filename: string): string {
  const clean = String(filename || '').trim().toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot) : '';
}

export function getCodeFileType(filename: string): CodeFileKind | null {
  const ext = getCodeFileExtension(filename);
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.css') return 'css';
  if (ext === '.js') return 'js';
  return null;
}

export function sanitizeCodeFilename(name: string): string {
  const base = String(name || 'file.txt')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'file.txt';
  let clean = '';
  for (let i = 0; i < base.length; i += 1) {
    const ch = base[i];
    const code = base.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || '<>:"|?*'.includes(ch)) {
      continue;
    }
    clean += ch;
  }
  const trimmed = clean.trim().slice(0, 120);
  return trimmed || 'code.txt';
}

export function formatCodeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
}

export function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

export function validateCodeFileSelection(
  files: ReadonlyArray<{ name: string; size: number }>
): { ok: boolean; error?: string; totalSize: number } {
  if (!files || files.length === 0) {
    return { ok: false, error: '请至少选择一个 HTML / CSS / JS 文件', totalSize: 0 };
  }
  if (files.length > MAX_CODE_FILES) {
    return {
      ok: false,
      error: `单次最多上传 ${MAX_CODE_FILES} 个代码文件（当前选择了 ${files.length} 个）`,
      totalSize: files.reduce((sum, f) => sum + (f.size || 0), 0),
    };
  }

  let totalSize = 0;
  for (const file of files) {
    const kind = getCodeFileType(file.name);
    if (!kind) {
      return {
        ok: false,
        error: `不支持的文件类型「${file.name}」，仅允许 .html、.htm、.css、.js`,
        totalSize,
      };
    }
    const size = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
    if (size > MAX_CODE_FILE_BYTES) {
      return {
        ok: false,
        error: `文件「${file.name}」大小（${formatCodeBytes(size)}）超过单文件 1MB 上限`,
        totalSize: totalSize + size,
      };
    }
    totalSize += size;
  }

  if (totalSize > MAX_CODE_TOTAL_BYTES) {
    return {
      ok: false,
      error: `文件总大小（${formatCodeBytes(totalSize)}）超过单条消息 5MB 上限`,
      totalSize,
    };
  }

  return { ok: true, totalSize };
}

export function scanCodeText(filename: string, content: string): SecurityFinding[] {
  if (!content) return [];
  const findings: SecurityFinding[] = [];
  const seenKeys = new Set<string>();
  const lines = content.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineText = lines[idx];
    if (!lineText.trim()) continue;
    for (const rule of SECURITY_RULES) {
      if (rule.regex.test(lineText)) {
        const key = `${rule.id}:${idx + 1}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        findings.push({
          file: filename,
          line: idx + 1,
          category: rule.category,
          ruleId: rule.id,
          label: rule.label,
          snippet: lineText.trim().slice(0, 100),
        });
        if (findings.length >= 20) return findings;
      }
    }
  }

  // 额外检查跨行外部标签或 @import（如 <script\n src="https://...">）
  const multilineRules = SECURITY_RULES.filter(
    (r) =>
      r.id === 'external-script-src' ||
      r.id === 'external-link-href' ||
      r.id === 'css-import-external' ||
      r.id === 'css-url-external'
  );
  for (const rule of multilineRules) {
    const match = rule.regex.exec(content);
    if (!match) continue;
    const alreadyCaught = findings.some((f) => f.ruleId === rule.id);
    if (alreadyCaught) continue;
    const before = content.slice(0, match.index);
    const lineNum = before.split(/\r?\n/).length;
    findings.push({
      file: filename,
      line: lineNum,
      category: rule.category,
      ruleId: rule.id,
      label: rule.label,
      snippet: match[0].replace(/\s+/g, ' ').trim().slice(0, 100),
    });
    if (findings.length >= 20) return findings;
  }

  return findings;
}

export function scanCodeBundle(files: ReadonlyArray<CodeBundleFile>): SecurityScanResult {
  const findings: SecurityFinding[] = [];
  for (const file of files) {
    const fileFindings = scanCodeText(file.name, file.content);
    for (const f of fileFindings) {
      findings.push(f);
      if (findings.length >= 30) {
        return { safe: false, findings };
      }
    }
  }
  return { safe: findings.length === 0, findings };
}

function normalizeRelativeAssetKey(rawPath: string): string {
  let clean = rawPath.trim();
  const qIdx = clean.search(/[?#]/);
  if (qIdx >= 0) clean = clean.slice(0, qIdx);
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep raw path if percent-encoding is malformed
  }
  clean = clean.replace(/\\/g, '/');
  while (clean.startsWith('./')) clean = clean.slice(2);
  while (clean.startsWith('/')) clean = clean.slice(1);
  return clean.toLowerCase();
}

function matchBundleFile(
  refPath: string,
  candidates: readonly CodeBundleFile[]
): CodeBundleFile | null {
  const target = normalizeRelativeAssetKey(refPath);
  if (!target) return null;
  if (/^(?:https?:)?\/\//i.test(refPath.trim())) return null;

  const exact = candidates.find(
    (f) => normalizeRelativeAssetKey(f.name) === target
  );
  if (exact) return exact;

  const targetBase = target.split('/').pop() || target;
  return (
    candidates.find((f) => normalizeRelativeAssetKey(f.name).split('/').pop() === targetBase) ||
    null
  );
}

function escapeStyleCloseTag(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

function escapeScriptCloseTag(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

function buildCspMetaTag(): string {
  return `<meta http-equiv="Content-Security-Policy" content="${CODE_SANDBOX_CSP}">`;
}

function injectIntoHeadStart(html: string, snippet: string): string {
  const headMatch = /<head\b[^>]*>/i.exec(html);
  if (headMatch && headMatch.index !== undefined) {
    const insertAt = headMatch.index + headMatch[0].length;
    return `${html.slice(0, insertAt)}\n${snippet}${html.slice(insertAt)}`;
  }
  const htmlMatch = /<html\b[^>]*>/i.exec(html);
  if (htmlMatch && htmlMatch.index !== undefined) {
    const insertAt = htmlMatch.index + htmlMatch[0].length;
    return `${html.slice(0, insertAt)}\n<head>\n${snippet}\n</head>${html.slice(insertAt)}`;
  }
  return `<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n${snippet}\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n</head>\n<body>\n${html}\n</body>\n</html>`;
}

function injectBeforeHeadEnd(html: string, snippet: string): string {
  if (!snippet.trim()) return html;
  const closeHead = /<\/head>/i.exec(html);
  if (closeHead && closeHead.index !== undefined) {
    return `${html.slice(0, closeHead.index)}\n${snippet}\n${html.slice(closeHead.index)}`;
  }
  return injectIntoHeadStart(html, snippet);
}

function injectBeforeBodyEnd(html: string, snippet: string): string {
  if (!snippet.trim()) return html;
  const closeBody = /<\/body>/i.exec(html);
  if (closeBody && closeBody.index !== undefined) {
    return `${html.slice(0, closeBody.index)}\n${snippet}\n${html.slice(closeBody.index)}`;
  }
  const closeHtml = /<\/html>/i.exec(html);
  if (closeHtml && closeHtml.index !== undefined) {
    return `${html.slice(0, closeHtml.index)}\n${snippet}\n${html.slice(closeHtml.index)}`;
  }
  return `${html}\n${snippet}`;
}

export function pickPrimaryHtmlFile(files: ReadonlyArray<CodeBundleFile>): CodeBundleFile | null {
  const htmlFiles = files.filter((f) => f.kind === 'html');
  if (htmlFiles.length === 0) return null;
  const indexMatch = htmlFiles.find((f) => /^index\.html?$/i.test(f.name.trim()));
  return indexMatch || htmlFiles[0];
}

export function buildSandboxedHtml(files: ReadonlyArray<CodeBundleFile>): {
  html: string;
  hasHtmlFile: boolean;
  usedFallbackContainer: boolean;
} {
  const htmlFile = pickPrimaryHtmlFile(files);
  const cssFiles = files.filter((f) => f.kind === 'css');
  const jsFiles = files.filter((f) => f.kind === 'js');

  const inlinedCss = new Set<string>();
  const inlinedJs = new Set<string>();

  if (!htmlFile) {
    const styles = cssFiles
      .map((f) => `<style data-source="${sanitizeCodeFilename(f.name)}">\n${escapeStyleCloseTag(f.content)}\n</style>`)
      .join('\n');
    const scripts = jsFiles
      .map((f) => `<script data-source="${sanitizeCodeFilename(f.name)}">\n${escapeScriptCloseTag(f.content)}\n</script>`)
      .join('\n');
    const html = [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head>',
      '<meta charset="utf-8">',
      buildCspMetaTag(),
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
      '<title>沙箱预览</title>',
      styles,
      '</head>',
      '<body>',
      '<div id="app"></div>',
      scripts,
      '</body>',
      '</html>',
    ]
      .filter(Boolean)
      .join('\n');
    return { html, hasHtmlFile: false, usedFallbackContainer: true };
  }

  let doc = htmlFile.content || '';

  // 内联替换 HTML 中的相对路径 <link rel="stylesheet" href="...">
  doc = doc.replace(/<link\b([^>]*?)>/gi, (full, attrs: string) => {
    const isStylesheet = /\brel\s*=\s*(?:['"][^'"]*stylesheet[^'"]*['"]|stylesheet\b)/i.test(attrs);
    if (!isStylesheet) return full;
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const href = hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '';
    const matched = matchBundleFile(href, cssFiles);
    if (!matched) return full;
    inlinedCss.add(matched.name);
    return `<style data-source="${sanitizeCodeFilename(matched.name)}">\n${escapeStyleCloseTag(matched.content)}\n</style>`;
  });

  // 内联替换 HTML 中的相对路径 <script src="..."></script>
  doc = doc.replace(/<script\b([^>]*?)>[\s\S]*?<\/script\s*>/gi, (full, attrs: string) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    if (!srcMatch) return full;
    const src = srcMatch[1] || srcMatch[2] || srcMatch[3] || '';
    const matched = matchBundleFile(src, jsFiles);
    if (!matched) return full;
    inlinedJs.add(matched.name);
    return `<script data-source="${sanitizeCodeFilename(matched.name)}">\n${escapeScriptCloseTag(matched.content)}\n</script>`;
  });

  // 确保有完整文档结构并把严格 CSP 注入 <head> 最顶部
  const cspTag = buildCspMetaTag();
  doc = injectIntoHeadStart(doc, cspTag);

  // 未被 HTML 显式引用的 .css 自动包进 <style> 注入 <head>
  const remainingCss = cssFiles.filter((f) => !inlinedCss.has(f.name));
  if (remainingCss.length > 0) {
    const styleBlock = remainingCss
      .map(
        (f) =>
          `<style data-source="${sanitizeCodeFilename(f.name)}">\n${escapeStyleCloseTag(f.content)}\n</style>`
      )
      .join('\n');
    doc = injectBeforeHeadEnd(doc, styleBlock);
  }

  // 未被 HTML 显式引用的 .js 自动包进 <script> 注入 </body> 前
  const remainingJs = jsFiles.filter((f) => !inlinedJs.has(f.name));
  if (remainingJs.length > 0) {
    const scriptBlock = remainingJs
      .map(
        (f) =>
          `<script data-source="${sanitizeCodeFilename(f.name)}">\n${escapeScriptCloseTag(f.content)}\n</script>`
      )
      .join('\n');
    doc = injectBeforeBodyEnd(doc, scriptBlock);
  }

  return { html: doc, hasHtmlFile: true, usedFallbackContainer: false };
}

export function deriveBundleTitle(files: ReadonlyArray<CodeBundleFile>): string {
  const html = pickPrimaryHtmlFile(files);
  if (html) return html.name;
  return files[0]?.name || 'frontend-code';
}

export function serializeCodeBundle(
  files: ReadonlyArray<CodeBundleFile>,
  scanOverride?: SecurityScanResult
): string {
  const normalizedFiles: CodeBundleFile[] = files.slice(0, MAX_CODE_FILES).map((f) => ({
    name: sanitizeCodeFilename(f.name),
    kind: f.kind,
    size: Number.isFinite(f.size) && f.size >= 0 ? Math.floor(f.size) : getUtf8ByteLength(f.content),
    content: typeof f.content === 'string' ? f.content : '',
  }));
  const totalSize = normalizedFiles.reduce((sum, f) => sum + f.size, 0);
  const scan = scanOverride ?? scanCodeBundle(normalizedFiles);
  const payload: CodeBundlePayload = {
    type: 'code_bundle',
    v: 1,
    title: deriveBundleTitle(normalizedFiles),
    files: normalizedFiles,
    totalSize,
    scan,
  };
  return JSON.stringify(payload);
}

export function parseCodeBundleContent(raw: string | null | undefined): CodeBundlePayload | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  if (!trimmed.includes('"code_bundle"')) return null;

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.type !== 'code_bundle') return null;
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) return null;

    const files: CodeBundleFile[] = [];
    for (const item of parsed.files.slice(0, MAX_CODE_FILES)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawName = typeof rec.name === 'string' ? rec.name : '';
      const name = sanitizeCodeFilename(rawName);
      const kind = getCodeFileType(name);
      if (!kind) continue;
      const content = typeof rec.content === 'string' ? rec.content : '';
      const size =
        typeof rec.size === 'number' && Number.isFinite(rec.size) && rec.size >= 0
          ? Math.floor(rec.size)
          : getUtf8ByteLength(content);
      files.push({ name, kind, size, content });
    }
    if (files.length === 0) return null;

    const totalSize = files.reduce((sum, f) => sum + f.size, 0);
    // 渲染前强制重新执行静态扫描，不信任发送端预填的 scan 结果
    const scan = scanCodeBundle(files);
    const title =
      typeof parsed.title === 'string' && parsed.title.trim()
        ? sanitizeCodeFilename(parsed.title.trim())
        : deriveBundleTitle(files);

    return {
      type: 'code_bundle',
      v: 1,
      title,
      files,
      totalSize,
      scan,
    };
  } catch {
    return null;
  }
}

export function getCodeBundleSummaryText(payload: Pick<CodeBundlePayload, 'title' | 'files'>): string {
  if (!payload.files || payload.files.length === 0) return '[前端代码]';
  if (payload.files.length === 1) return `[前端代码: ${payload.files[0].name}]`;
  return `[前端代码: ${payload.title} 等 ${payload.files.length} 个文件]`;
}

const JS_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'new',
  'class',
  'extends',
  'true',
  'false',
  'null',
  'undefined',
  'this',
  'try',
  'catch',
  'finally',
  'throw',
  'async',
  'await',
  'of',
  'in',
  'typeof',
  'export',
  'import',
  'default',
]);

/**
 * 轻量纯文本分词器（渲染时使用 React span，绝不使用 dangerouslySetInnerHTML）
 */
export function highlightCodeLine(line: string, lang: CodeFileKind): CodeHighlightToken[] {
  if (!line) return [{ type: 'plain', text: '' }];
  const trimmed = line.trimStart();

  if (lang === 'js' && trimmed.startsWith('//')) {
    return [{ type: 'comment', text: line }];
  }
  if (lang === 'css' && trimmed.startsWith('/*')) {
    return [{ type: 'comment', text: line }];
  }
  if (lang === 'html' && trimmed.startsWith('<!--')) {
    return [{ type: 'comment', text: line }];
  }

  const tokens: CodeHighlightToken[] = [];
  const pattern =
    lang === 'html'
      ? /(<\/?[a-zA-Z][\w-]*|\/?>|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b[a-zA-Z-:]+(?==))/g
      : lang === 'css'
        ? /(\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|@[a-zA-Z-]+|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|dvh|s|ms)?\b|\b[a-z-]+(?=\s*:))/g
        : /(\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', text: line.slice(lastIndex, match.index) });
    }
    const word = match[0];
    let type: CodeHighlightToken['type'] = 'plain';
    if (lang === 'html') {
      if (word.startsWith('<') || word === '>' || word === '/>') type = 'tag';
      else if (word.startsWith('"') || word.startsWith("'")) type = 'string';
      else type = 'attr';
    } else if (lang === 'css') {
      if (word.startsWith('/*')) type = 'comment';
      else if (word.startsWith('"') || word.startsWith("'")) type = 'string';
      else if (word.startsWith('@')) type = 'keyword';
      else if (word.startsWith('#') || /^\d/.test(word)) type = 'number';
      else type = 'attr';
    } else {
      if (word.startsWith('//')) type = 'comment';
      else if (word.startsWith('"') || word.startsWith("'") || word.startsWith('`')) type = 'string';
      else if (/^\d/.test(word)) type = 'number';
      else if (JS_KEYWORDS.has(word)) type = 'keyword';
    }
    tokens.push({ type, text: word });
    lastIndex = match.index + word.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'plain', text: line.slice(lastIndex) });
  }
  return tokens.length > 0 ? tokens : [{ type: 'plain', text: line }];
}
