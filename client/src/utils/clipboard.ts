// client/src/utils/clipboard.ts
// 统一剪贴板写入封装：每次写入前先经过 ensurePermission('clipboard') 检测

import { ensurePermission } from '../services/permissionService';

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function copyTextWithPermission(text: string): Promise<boolean> {
  if (typeof text !== 'string') return false;

  const perm = await ensurePermission('clipboard', { showGuideOnDenied: false });
  if (perm.granted && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 若浏览器在特定焦点/iframe 下拒绝 writeText，回退传统选中复制并按需提示
    }
  }

  if (legacyCopyText(text)) {
    return true;
  }

  if (!perm.granted) {
    await ensurePermission('clipboard', { showGuideOnDenied: true });
  }
  return false;
}
