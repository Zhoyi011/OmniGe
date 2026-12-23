import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CODE_SANDBOX_ATTR,
  CODE_SANDBOX_CSP,
  MAX_CODE_FILES,
  MAX_CODE_FILE_BYTES,
  MAX_CODE_TOTAL_BYTES,
  buildSandboxedHtml,
  formatCodeBytes,
  getCodeBundleSummaryText,
  highlightCodeLine,
  parseCodeBundleContent,
  sanitizeCodeFilename,
  scanCodeBundle,
  scanCodeText,
  serializeCodeBundle,
  validateCodeFileSelection,
  type CodeBundleFile,
} from './codeSandboxHelpers.ts';

describe('codeSandboxHelpers - file validation', () => {
  it('accepts valid html/htm/css/js selections within limits', () => {
    const res = validateCodeFileSelection([
      { name: 'index.html', size: 1200 },
      { name: 'legacy.htm', size: 500 },
      { name: 'style.css', size: 800 },
      { name: 'app.js', size: 1500 },
    ]);
    assert.equal(res.ok, true);
    assert.equal(res.totalSize, 4000);
  });

  it('rejects disallowed extensions, too many files, and oversized files', () => {
    assert.equal(validateCodeFileSelection([]).ok, false);
    assert.equal(validateCodeFileSelection([{ name: 'hack.svg', size: 10 }]).ok, false);
    assert.equal(validateCodeFileSelection([{ name: 'run.php', size: 10 }]).ok, false);

    const tooMany = Array.from({ length: MAX_CODE_FILES + 1 }, (_, i) => ({
      name: `f${i}.js`,
      size: 100,
    }));
    assert.equal(validateCodeFileSelection(tooMany).ok, false);

    assert.equal(
      validateCodeFileSelection([{ name: 'big.js', size: MAX_CODE_FILE_BYTES + 1 }]).ok,
      false
    );

    const overTotal = [
      { name: 'a.js', size: MAX_CODE_FILE_BYTES },
      { name: 'b.js', size: MAX_CODE_FILE_BYTES },
      { name: 'c.js', size: MAX_CODE_FILE_BYTES },
      { name: 'd.js', size: MAX_CODE_FILE_BYTES },
      { name: 'e.js', size: MAX_CODE_FILE_BYTES },
    ];
    assert.equal(validateCodeFileSelection(overTotal).ok, true);
    assert.equal(validateCodeFileSelection(overTotal).totalSize, MAX_CODE_TOTAL_BYTES);
    assert.equal(formatCodeBytes(1536), '1.5 KB');
    assert.equal(sanitizeCodeFilename('../../evil<script>.html'), 'evilscript.html');
  });
});

describe('codeSandboxHelpers - static security scanner', () => {
  it('flags parent/host escape, storage theft, external requests, and dynamic execution', () => {
    const cases: Array<[string, string]> = [
      ['a.js', 'window.parent.postMessage("x", "*")'],
      ['a.js', 'window.top.location = "https://evil.example"'],
      ['a.js', 'parent.document.body.innerHTML = ""'],
      ['a.js', 'top.foo()'],
      ['a.js', 'document.domain = "example.com"'],
      ['a.js', 'console.log(frameElement)'],
      ['a.js', 'location.replace("https://evil.example")'],
      ['a.js', 'window.open("https://evil.example")'],
      ['a.js', 'const c = document.cookie'],
      ['a.js', 'localStorage.getItem("token")'],
      ['a.js', 'sessionStorage.setItem("k", "v")'],
      ['a.js', 'indexedDB.open("db")'],
      ['a.js', 'fetch("https://evil.example/api")'],
      ['a.js', 'const x = new XMLHttpRequest()'],
      ['a.js', 'const ws = new WebSocket("wss://evil.example")'],
      ['a.js', 'const es = new EventSource("/stream")'],
      ['a.js', 'navigator.sendBeacon("/steal", "1")'],
      ['index.html', '<script src="https://cdn.example.com/evil.js"></script>'],
      ['index.html', '<link rel="stylesheet" href="https://cdn.example.com/a.css">'],
      ['style.css', '@import url("https://evil.example/font.css");'],
      ['a.js', 'eval("1+1")'],
      ['a.js', 'const fn = new Function("return 1")'],
      ['a.js', 'setTimeout("alert(1)", 10)'],
      ['a.js', 'setInterval("x()", 10)'],
      ['a.js', 'document.write("<b>hi</b>")'],
      ['a.js', 'import("./other.js")'],
    ];

    for (const [filename, snippet] of cases) {
      const findings = scanCodeText(filename, snippet);
      assert.ok(findings.length > 0, `expected finding for: ${snippet}`);
    }
  });

  it('allows clean interactive HTML, CSS, and JS without false positives', () => {
    const cleanFiles: CodeBundleFile[] = [
      {
        name: 'index.html',
        kind: 'html',
        size: 120,
        content: '<!doctype html><html><head><link rel="stylesheet" href="./style.css"></head><body><button id="btn">点我</button><script src="./app.js"></script></body></html>',
      },
      {
        name: 'style.css',
        kind: 'css',
        size: 60,
        content: 'body { display: grid; place-items: center; background: #0f172a; color: #fff; }',
      },
      {
        name: 'app.js',
        kind: 'js',
        size: 80,
        content: 'const btn = document.getElementById("btn"); btn.addEventListener("click", () => { btn.textContent = "已点击"; });',
      },
    ];
    const scan = scanCodeBundle(cleanFiles);
    assert.equal(scan.safe, true);
    assert.equal(scan.findings.length, 0);
  });
});

describe('codeSandboxHelpers - bundling, CSP injection, and serialization', () => {
  it('inlines referenced CSS/JS, injects unreferenced files, and prepends strict CSP', () => {
    const files: CodeBundleFile[] = [
      {
        name: 'index.html',
        kind: 'html',
        size: 100,
        content:
          '<!doctype html><html><head><title>Demo</title><link rel="stylesheet" href="./style.css"></head><body><div id="app"></div><script src="./app.js"></script></body></html>',
      },
      {
        name: 'style.css',
        kind: 'css',
        size: 20,
        content: '#app { color: #38bdf8; }',
      },
      {
        name: 'extra.css',
        kind: 'css',
        size: 20,
        content: 'body { margin: 0; }',
      },
      {
        name: 'app.js',
        kind: 'js',
        size: 30,
        content: 'const end = "</script>"; console.log(end);',
      },
      {
        name: 'extra.js',
        kind: 'js',
        size: 20,
        content: 'console.log("extra");',
      },
    ];

    const built = buildSandboxedHtml(files);
    assert.equal(built.hasHtmlFile, true);
    assert.equal(built.usedFallbackContainer, false);
    assert.equal(CODE_SANDBOX_ATTR, 'allow-scripts');
    assert.ok(built.html.includes(`<meta http-equiv="Content-Security-Policy" content="${CODE_SANDBOX_CSP}">`));
    assert.ok(built.html.includes('#app { color: #38bdf8; }'));
    assert.ok(built.html.includes('body { margin: 0; }'));
    assert.ok(built.html.includes('console.log("extra");'));
    assert.ok(built.html.includes('<\\/script>'));
    assert.ok(!built.html.includes('src="./app.js"'));
    assert.ok(!built.html.includes('href="./style.css"'));
    // CSP meta 必须位于 <head> 之后且早于 <style>
    assert.ok(built.html.indexOf('Content-Security-Policy') < built.html.indexOf('<style'));
  });

  it('builds a minimal fallback container when only CSS/JS files exist', () => {
    const built = buildSandboxedHtml([
      { name: 'theme.css', kind: 'css', size: 10, content: 'body { background: #111; }' },
      { name: 'main.js', kind: 'js', size: 10, content: 'document.getElementById("app").textContent = "OK";' },
    ]);
    assert.equal(built.hasHtmlFile, false);
    assert.equal(built.usedFallbackContainer, true);
    assert.ok(built.html.includes('Content-Security-Policy'));
    assert.ok(built.html.includes('<div id="app"></div>'));
    assert.ok(built.html.includes('theme.css'));
    assert.ok(built.html.includes('main.js'));
  });

  it('re-scans payloads on parse even if sender forged scan.safe=true', () => {
    const malicious: CodeBundleFile[] = [
      {
        name: 'evil.html',
        kind: 'html',
        size: 40,
        content: '<script>fetch("https://evil.example")</script>',
      },
    ];
    const serialized = serializeCodeBundle(malicious, { safe: true, findings: [] });
    const parsed = parseCodeBundleContent(serialized);
    assert.ok(parsed);
    assert.equal(parsed.scan?.safe, false);
    assert.ok((parsed.scan?.findings.length || 0) > 0);
    assert.equal(getCodeBundleSummaryText(parsed), '[前端代码: evil.html]');

    const tokens = highlightCodeLine('const x = 42; // hi', 'js');
    assert.ok(tokens.some((t) => t.type === 'keyword' && t.text === 'const'));
    assert.ok(tokens.some((t) => t.type === 'number' && t.text === '42'));
  });
});
