// client/src/utils/documentPipHelper.ts
// Document Picture-in-Picture 窗口打开、样式/主题同步与生命周期清理工具

import {
  detectDocumentPictureInPictureSupport,
  formatPipWindowTitle,
  resolvePipWindowOptions,
} from './miniChatHelpers';

interface DocumentPipApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
}

const SYNCED_STYLE_ATTR = 'data-omnige-pip-style';

function getDocumentPipApi(): DocumentPipApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    documentPictureInPicture?: Partial<DocumentPipApi>;
  };
  if (typeof win.documentPictureInPicture?.requestWindow === 'function') {
    return win.documentPictureInPicture as DocumentPipApi;
  }
  return null;
}

function serializeStyleElementRules(styleEl: HTMLStyleElement): string {
  if (styleEl.textContent && styleEl.textContent.trim().length > 0) {
    return styleEl.textContent;
  }
  try {
    const rules = styleEl.sheet?.cssRules;
    if (!rules || rules.length === 0) return '';
    return Array.from(rules)
      .map((rule) => rule.cssText)
      .join('\n');
  } catch {
    return '';
  }
}

/**
 * 将主文档的根元素主题类名、lang/dir、data-* 属性及 CSS 自定义变量同步到 PiP 窗口。
 */
export function syncDocumentRootTheme(sourceDoc: Document, targetDoc: Document): void {
  const srcRoot = sourceDoc.documentElement;
  const dstRoot = targetDoc.documentElement;

  dstRoot.className = srcRoot.className;

  if (srcRoot.lang) {
    dstRoot.lang = srcRoot.lang;
  } else {
    dstRoot.removeAttribute('lang');
  }

  if (srcRoot.dir) {
    dstRoot.dir = srcRoot.dir;
  } else {
    dstRoot.removeAttribute('dir');
  }

  // 同步 data-* 属性（并清理源文档已移除的旧属性）
  const srcDataAttrs = new Set<string>();
  for (const attr of Array.from(srcRoot.attributes)) {
    if (attr.name.startsWith('data-')) {
      srcDataAttrs.add(attr.name);
      if (dstRoot.getAttribute(attr.name) !== attr.value) {
        dstRoot.setAttribute(attr.name, attr.value);
      }
    }
  }
  for (const attr of Array.from(dstRoot.attributes)) {
    if (attr.name.startsWith('data-') && !srcDataAttrs.has(attr.name)) {
      dstRoot.removeAttribute(attr.name);
    }
  }

  // 同步内联 style（如 --font-family-base 等自定义变量），避免直接覆盖高度造成异常
  dstRoot.style.cssText = srcRoot.style.cssText;

  if (targetDoc.body) {
    targetDoc.body.className = sourceDoc.body?.className || '';
    targetDoc.body.style.margin = '0';
    targetDoc.body.style.padding = '0';
    targetDoc.body.style.width = '100vw';
    targetDoc.body.style.height = '100vh';
    targetDoc.body.style.overflow = 'hidden';
    targetDoc.body.style.backgroundColor = 'transparent';
  }
}

/**
 * 将主文档的 <link rel="stylesheet"> 与 <style> 节点完整注入到 PiP 文档 <head>。
 * 通过已克隆节点特征做去重，支持热更新/按需分包追加样式。
 */
export function copyStylesToPipWindow(sourceDoc: Document, targetDoc: Document): void {
  const existingLinks = new Set<string>();
  const existingInline = new Set<string>();

  targetDoc.head.querySelectorAll(`link[${SYNCED_STYLE_ATTR}]`).forEach((el) => {
    const href = (el as HTMLLinkElement).href;
    if (href) existingLinks.add(href);
  });
  targetDoc.head.querySelectorAll(`style[${SYNCED_STYLE_ATTR}]`).forEach((el) => {
    const sig = el.getAttribute('data-omnige-pip-sig');
    if (sig) existingInline.add(sig);
  });

  // 1. 按 DOM 顺序复制 <link rel="stylesheet"> 与 <style> 以保持层叠优先级一致
  const nodes = sourceDoc.head.querySelectorAll('link[rel="stylesheet"], style');
  nodes.forEach((node) => {
    if (node.tagName === 'LINK') {
      const link = node as HTMLLinkElement;
      const resolvedHref = link.href;
      if (!resolvedHref || existingLinks.has(resolvedHref)) return;

      const clone = targetDoc.createElement('link');
      clone.rel = 'stylesheet';
      clone.href = resolvedHref;
      if (link.media) clone.media = link.media;
      if (link.crossOrigin) clone.crossOrigin = link.crossOrigin;
      if (link.integrity) clone.integrity = link.integrity;
      if (link.referrerPolicy) clone.referrerPolicy = link.referrerPolicy;
      clone.setAttribute(SYNCED_STYLE_ATTR, 'link');
      targetDoc.head.appendChild(clone);
      existingLinks.add(resolvedHref);
      return;
    }

    if (node.tagName === 'STYLE') {
      const styleEl = node as HTMLStyleElement;
      const cssText = serializeStyleElementRules(styleEl);
      if (!cssText) return;
      const sig = `${cssText.length}:${cssText.slice(0, 64)}:${cssText.slice(-64)}`;
      if (existingInline.has(sig)) return;

      const clone = targetDoc.createElement('style');
      clone.textContent = cssText;
      if (styleEl.media) clone.media = styleEl.media;
      clone.setAttribute(SYNCED_STYLE_ATTR, 'style');
      clone.setAttribute('data-omnige-pip-sig', sig);
      targetDoc.head.appendChild(clone);
      existingInline.add(sig);
    }
  });

  // 2. 确保 PiP 容器本身有基础满屏排版样式（避免 Tailwind v4 尚未加载完时闪白）
  if (!targetDoc.head.querySelector('style[data-omnige-pip-base="true"]')) {
    const baseStyle = targetDoc.createElement('style');
    baseStyle.setAttribute('data-omnige-pip-base', 'true');
    baseStyle.textContent = `
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
      }
      * {
        box-sizing: border-box;
      }
    `;
    targetDoc.head.appendChild(baseStyle);
  }
}

/**
 * 监听主文档根节点主题/属性以及 <head> 样式变更，实时同步到 PiP 窗口。
 */
export function observeDocumentThemeAndStyles(
  sourceDoc: Document,
  targetDoc: Document
): () => void {
  if (typeof MutationObserver === 'undefined') {
    return () => {};
  }

  const rootObserver = new MutationObserver(() => {
    try {
      syncDocumentRootTheme(sourceDoc, targetDoc);
    } catch {
      // PiP 窗口可能正在关闭
    }
  });

  rootObserver.observe(sourceDoc.documentElement, {
    attributes: true,
  });

  const headObserver = new MutationObserver(() => {
    try {
      copyStylesToPipWindow(sourceDoc, targetDoc);
    } catch {
      // PiP 窗口可能正在关闭
    }
  });

  headObserver.observe(sourceDoc.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  return () => {
    rootObserver.disconnect();
    headObserver.disconnect();
  };
}

/**
 * 请求打开 Document Picture-in-Picture 置顶小窗并完成初始样式/主题同步。
 */
export async function openDocumentPipWindow(options?: {
  width?: number;
  height?: number;
  title?: string | null;
  rawTitle?: string | null;
}): Promise<Window> {
  const support = detectDocumentPictureInPictureSupport();
  const api = getDocumentPipApi();
  if (!support.supported || !api) {
    throw new Error('当前浏览器不支持文档画中画（Document Picture-in-Picture）');
  }

  const size = resolvePipWindowOptions(options);
  const pipWindow = await api.requestWindow(size);

  const explicitTitle = typeof options?.rawTitle === 'string' ? options.rawTitle.trim() : '';
  pipWindow.document.title = explicitTitle || formatPipWindowTitle(options?.title);
  syncDocumentRootTheme(document, pipWindow.document);
  copyStylesToPipWindow(document, pipWindow.document);

  return pipWindow;
}

/**
 * 安全关闭指定的 PiP 窗口（幂等，吞掉已关闭/跨域等异常）。
 */
export function closeDocumentPipWindow(pipWindow: Window | null | undefined): void {
  if (!pipWindow) return;
  try {
    if (!pipWindow.closed) {
      pipWindow.close();
    }
  } catch {
    // 忽略窗口已销毁时的关闭异常
  }
}
