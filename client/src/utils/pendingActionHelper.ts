// client/src/utils/pendingActionHelper.ts
import type { QRType, QRParseResult } from './qrProtocol';

export interface PendingAction {
  action: QRType;
  targetId?: string;
  redirectUrl: string;
  bannerHint: string;
  createdAt: number;
}

const STORAGE_KEY = 'omnige_pending_action';

/**
 * 保存未登录用户的扫码/深度链接意图
 */
export function savePendingAction(parseResult: QRParseResult): PendingAction | null {
  if (!parseResult.redirectUrl && !parseResult.rawUrl) return null;

  const pending: PendingAction = {
    action: parseResult.type,
    targetId: parseResult.targetId,
    redirectUrl: parseResult.redirectUrl || parseResult.rawUrl || '/',
    bannerHint: parseResult.bannerHint || '登录后将自动为您打开目标页面',
    createdAt: Date.now()
  };

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch (err) {
    console.warn('⚠️ [PendingAction] 无法保存待处理意图:', err);
  }

  return pending;
}

/**
 * 读取当前暂存的未登录意图
 */
export function getPendingAction(): PendingAction | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: PendingAction = JSON.parse(raw);
    
    // 过期校验 (24小时)
    if (Date.now() - parsed.createdAt > 24 * 60 * 60 * 1000) {
      clearPendingAction();
      return null;
    }
    return parsed;
  } catch (err) {
    return null;
  }
}

/**
 * 清除已消费的意图
 */
export function clearPendingAction(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    // ignore
  }
}

/**
 * 消费并触发意图跳回
 */
export function consumeAndExecutePendingAction(
  navigate?: (path: string) => void,
  customHandler?: (pending: PendingAction) => void
): boolean {
  const pending = getPendingAction();
  if (!pending) return false;

  // 清除意图
  clearPendingAction();

  if (customHandler) {
    customHandler(pending);
  } else if (navigate && pending.redirectUrl) {
    navigate(pending.redirectUrl);
  }

  return true;
}
