// client/src/utils/viewportHelpers.ts
// FydeOS 安卓子系统、模拟器与多端窗口缩放视口纯函数工具

export interface ViewportSize {
  width: number;
  height: number;
}

export interface ViewportBreakpoints {
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
}

export interface KeyboardEvaluationInput {
  hasVisualViewport: boolean;
  windowHeight: number;
  visualHeight: number;
  lastBaselineHeight: number;
  lastWindowHeight: number;
  editableFocused: boolean;
  wasKeyboardOpen: boolean;
}

export interface KeyboardEvaluationResult {
  isKeyboardOpen: boolean;
  keyboardHeight: number;
  nextBaselineHeight: number;
  nextWindowHeight: number;
}

export interface MobileChatVisibilityInput {
  isMobile: boolean;
  showChatWindow: boolean;
  roomId?: string;
  targetPersonaId?: string;
  tabParam: string | null;
  hasSelectedRoom: boolean;
  hasSelectedPrivateChat: boolean;
  showUserList: boolean;
}

/**
 * 解析当前有效视口宽高；当 WebView 窗口初始化/重建帧瞬时返回 0 时，保留上一次正值尺寸防止布局误切。
 */
export function resolveViewportSize(
  raw: {
    innerWidth?: number;
    innerHeight?: number;
    visualWidth?: number;
    visualHeight?: number;
    clientWidth?: number;
    clientHeight?: number;
  },
  previous?: ViewportSize
): ViewportSize {
  const widthCandidates = [raw.innerWidth, raw.clientWidth, raw.visualWidth];
  const heightCandidates = [raw.visualHeight, raw.innerHeight, raw.clientHeight];

  let width = 0;
  for (const c of widthCandidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      width = Math.round(c);
      break;
    }
  }
  if (width <= 0 && previous && previous.width > 0) {
    width = previous.width;
  }

  let height = 0;
  for (const c of heightCandidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      height = Math.round(c);
      break;
    }
  }
  if (height <= 0 && previous && previous.height > 0) {
    height = previous.height;
  }

  return { width, height };
}

export function computeViewportBreakpoints(width: number): ViewportBreakpoints {
  // 无有效宽度（如 SSR 或首帧 0）时默认桌面断点之外不强行误判窄屏；若 >0 按标准断点计算
  const effectiveWidth = Number.isFinite(width) && width > 0 ? width : 1024;
  return {
    isMobile: effectiveWidth < 768,
    isTablet: effectiveWidth >= 768 && effectiveWidth < 1024,
    isDesktop: effectiveWidth >= 1024,
  };
}

/**
 * 综合判定软键盘弹出状态，并在桌面子系统/模拟器窗口全屏还原或自由缩放时及时重置高度基线，
 * 避免输入框聚焦时缩小窗口误隐藏底部导航栏。
 */
export function evaluateKeyboardOpenState(
  input: KeyboardEvaluationInput
): KeyboardEvaluationResult {
  const {
    hasVisualViewport,
    windowHeight,
    visualHeight,
    lastBaselineHeight,
    lastWindowHeight,
    editableFocused,
    wasKeyboardOpen,
  } = input;

  if (!editableFocused) {
    return {
      isKeyboardOpen: false,
      keyboardHeight: 0,
      nextBaselineHeight: hasVisualViewport ? windowHeight : windowHeight,
      nextWindowHeight: windowHeight,
    };
  }

  // 当 window.innerHeight 自身发生了明显变化（典型的 FydeOS/模拟器全屏切换、拖窗缩放），
  // 若 visualViewport 也同步接近 windowHeight，则视为窗口尺寸变化而非软键盘弹出。
  const windowResizedSignificantly =
    lastWindowHeight > 0 && Math.abs(windowHeight - lastWindowHeight) > 80;

  if (hasVisualViewport) {
    const diff = windowHeight - visualHeight;
    if (windowResizedSignificantly && diff < 120) {
      return {
        isKeyboardOpen: false,
        keyboardHeight: 0,
        nextBaselineHeight: windowHeight,
        nextWindowHeight: windowHeight,
      };
    }

    if (diff > 160) {
      return {
        isKeyboardOpen: true,
        keyboardHeight: Math.round(diff),
        nextBaselineHeight: windowHeight,
        nextWindowHeight: windowHeight,
      };
    }

    if (diff < 85) {
      return {
        isKeyboardOpen: false,
        keyboardHeight: 0,
        nextBaselineHeight: windowHeight,
        nextWindowHeight: windowHeight,
      };
    }

    return {
      isKeyboardOpen: wasKeyboardOpen,
      keyboardHeight: wasKeyboardOpen ? Math.round(Math.max(0, diff)) : 0,
      nextBaselineHeight: lastBaselineHeight > 0 ? lastBaselineHeight : windowHeight,
      nextWindowHeight: windowHeight,
    };
  }

  // 无 visualViewport 的旧版 Android WebView 兜底路径
  if (windowResizedSignificantly && !wasKeyboardOpen) {
    return {
      isKeyboardOpen: false,
      keyboardHeight: 0,
      nextBaselineHeight: windowHeight,
      nextWindowHeight: windowHeight,
    };
  }

  const baseline = lastBaselineHeight > 0 ? lastBaselineHeight : windowHeight;
  const heightDiff = baseline - windowHeight;

  if (heightDiff > 160) {
    return {
      isKeyboardOpen: true,
      keyboardHeight: Math.round(heightDiff),
      nextBaselineHeight: baseline,
      nextWindowHeight: windowHeight,
    };
  }

  if (heightDiff < 85) {
    return {
      isKeyboardOpen: false,
      keyboardHeight: 0,
      nextBaselineHeight: windowHeight,
      nextWindowHeight: windowHeight,
    };
  }

  return {
    isKeyboardOpen: wasKeyboardOpen,
    keyboardHeight: wasKeyboardOpen ? Math.round(Math.max(0, heightDiff)) : 0,
    nextBaselineHeight: baseline,
    nextWindowHeight: windowHeight,
  };
}

/**
 * 窄屏模式下判定 ChatHome 是否应停留在会话窗口视图，避免以下两类异常：
 * 1. 全屏/桌面已进入房间后缩窄到 <768px，却错误落回列表；
 * 2. 路由回到 /chat 或无任何活跃会话时，仍停留在 showChatWindow=true 的无出口空态。
 */
export function resolveMobileChatWindowSync(
  input: MobileChatVisibilityInput
): boolean | null {
  if (!input.isMobile) return null;

  const hasRouteConversation = Boolean(input.roomId) || Boolean(input.targetPersonaId);
  if (hasRouteConversation) {
    return input.showChatWindow ? null : true;
  }

  if (input.tabParam === 'private' || input.tabParam === 'ai') {
    return input.showChatWindow ? false : null;
  }

  // 路由处于 /chat 根大厅且没有任何选中会话/好友列表面板时，强制回到列表视图
  const hasActiveWindowContent =
    input.hasSelectedRoom || input.hasSelectedPrivateChat || input.showUserList;
  if (!hasActiveWindowContent && input.showChatWindow) {
    return false;
  }

  return null;
}

/**
 * 计算移动端底部导航是否应该隐藏：仅当真正展示了会话/好友管理内容或明确在会话路由中时才隐藏，
 * 避免空态死锁时底栏也一并消失。
 */
export function shouldHideMobileBottomNav(input: {
  showChatWindow: boolean;
  roomId?: string;
  targetPersonaId?: string;
  hasSelectedRoom: boolean;
  hasSelectedPrivateChat: boolean;
  showUserList: boolean;
}): boolean {
  if (Boolean(input.roomId) || Boolean(input.targetPersonaId)) {
    return true;
  }
  return (
    input.showChatWindow &&
    (input.hasSelectedRoom || input.hasSelectedPrivateChat || input.showUserList)
  );
}
