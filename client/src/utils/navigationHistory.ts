// client/src/utils/navigationHistory.ts
import { NavigationType } from 'react-router-dom';

const STORAGE_KEY = 'omnige_nav_history_v1';
const MAX_HISTORY_LENGTH = 50;

export const TRANSIENT_AUTH_PATHS = new Set([
  '/login',
  '/register',
  '/auth/callback',
  '/auth/reset-password',
  '/invite',
  '/onboarding',
]);

export const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/register',
  '/auth/callback',
  '/auth/reset-password',
  '/privacy',
  '/terms',
  '/tianyige',
]);

export const ERROR_ISOLATION_PATHS = new Set([
  '/error',
  '/crash',
  '/404',
]);

export interface CrashRecoveryResolution {
  target: string;
  strategy: 'predecessor' | 'home';
  isPredecessor: boolean;
}

export interface NavEntry {
  fullPath: string;
  pathname: string;
  search: string;
  timestamp: number;
}

export interface SmartBackResolution {
  target: string;
  strategy: 'stack' | 'fallback';
  poppedToIndex?: number;
}

let memoryStack: NavEntry[] = [];
let stackLoaded = false;
let minimizedRoomPath: string | null = null;
const closedRoomPaths = new Set<string>();

function isExcludedRoomPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  if (minimizedRoomPath && clean === minimizedRoomPath) {
    return true;
  }
  return closedRoomPaths.has(clean);
}

export function setMinimizedRoomPath(pathname: string | null): void {
  minimizedRoomPath = pathname ? normalizePathname(pathname) : null;
}

export function getMinimizedRoomPath(): string | null {
  return minimizedRoomPath;
}

export function markRoomClosedPath(pathname: string): void {
  const clean = normalizePathname(pathname);
  if (!clean) return;
  closedRoomPaths.add(clean);
  if (minimizedRoomPath === clean) {
    minimizedRoomPath = null;
  }
}

export function clearRoomClosedPath(pathname: string): void {
  closedRoomPaths.delete(normalizePathname(pathname));
}

export function isRoomClosedPath(pathname: string): boolean {
  return closedRoomPaths.has(normalizePathname(pathname));
}

export function getRoomLobbyFallbackFromPath(pathname: string): string | null {
  const clean = normalizePathname(pathname);
  if (clean.startsWith('/music-pavilion/')) return '/music-pavilion';
  if (clean.startsWith('/voice-room/')) return '/voice-rooms';
  return null;
}

export function removePathsFromHistory(
  matcher: (pathname: string) => boolean
): NavEntry[] {
  const stack = loadStack();
  const filtered = stack.filter((entry) => !matcher(normalizePathname(entry.pathname)));
  const collapsed: NavEntry[] = [];
  for (const entry of filtered) {
    const prev = collapsed[collapsed.length - 1];
    if (prev && prev.fullPath === entry.fullPath) continue;
    collapsed.push(entry);
  }
  saveStack(collapsed);
  return collapsed;
}

function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function normalizeFullPath(pathname: string, search = ''): string {
  const cleanPath = normalizePathname(pathname);
  const cleanSearch = search && search !== '?' ? search : '';
  return `${cleanPath}${cleanSearch}`;
}

function loadStack(): NavEntry[] {
  if (stackLoaded) return memoryStack;
  stackLoaded = true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          memoryStack = parsed
            .filter(
              (item): item is NavEntry =>
                Boolean(item) &&
                typeof item.fullPath === 'string' &&
                typeof item.pathname === 'string'
            )
            .slice(-MAX_HISTORY_LENGTH);
        }
      }
    }
  } catch {
    memoryStack = [];
  }
  return memoryStack;
}

function saveStack(stack: NavEntry[]): void {
  memoryStack = stack.slice(-MAX_HISTORY_LENGTH);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memoryStack));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function isTransientAuthPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return TRANSIENT_AUTH_PATHS.has(clean);
}

export function isPublicPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return PUBLIC_PATHS.has(clean);
}

export function isErrorIsolationPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return ERROR_ISOLATION_PATHS.has(clean);
}

export function recordNavigation(
  pathname: string,
  search: string,
  navType: NavigationType
): NavEntry[] {
  const stack = [...loadStack()];
  const cleanPath = normalizePathname(pathname);
  // 错误隔离页不写入历史栈，防止崩溃后回退再次命中异常页
  if (isErrorIsolationPath(cleanPath)) {
    return stack;
  }
  const fullPath = normalizeFullPath(cleanPath, search);
  const entry: NavEntry = {
    fullPath,
    pathname: cleanPath,
    search: search && search !== '?' ? search : '',
    timestamp: Date.now(),
  };

  if (stack.length === 0) {
    stack.push(entry);
    saveStack(stack);
    return stack;
  }

  const top = stack[stack.length - 1];

  // 忽略重复推送相同完整路径
  if (top.fullPath === fullPath) {
    saveStack(stack);
    return stack;
  }

  if (navType === NavigationType.Replace) {
    // 如果是认证或回调重定向，保留之前非瞬态来源并替换当前栈顶
    stack[stack.length - 1] = entry;
    saveStack(stack);
    return stack;
  }

  if (navType === NavigationType.Pop) {
    // 若浏览器前进/后退回到栈内某一项，同步裁剪指针到该项
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].fullPath === fullPath) {
        const sliced = stack.slice(0, i + 1);
        saveStack(sliced);
        return sliced;
      }
    }
    stack.push(entry);
    saveStack(stack);
    return stack;
  }

  // PUSH：避免同一路由仅 query 变化造成回退死循环，如 /chat?tab=a -> /chat?tab=b
  if (top.pathname === cleanPath && cleanPath === '/chat') {
    stack[stack.length - 1] = entry;
  } else {
    stack.push(entry);
  }

  saveStack(stack);
  return stack;
}

/**
 * 基于路由层级的智能语义回退解析（无栈记录、直接深链刷新或鉴权回跳时保障必然可达有效上级）
 */
export function resolveFallbackRoute(
  pathname: string,
  isAuthenticated = true
): string {
  const clean = normalizePathname(pathname);
  const defaultHome = isAuthenticated ? '/chat' : '/';

  // /room/:roomId/members or /room/:roomId/pending or /room/:roomId/settings
  const roomSubMatch = clean.match(/^\/room\/([^/]+)\/(members|pending|settings)$/);
  if (roomSubMatch) {
    const roomId = roomSubMatch[1];
    return isAuthenticated ? `/group/${roomId}` : '/';
  }

  // /group/:roomId/settings -> /group/:roomId
  const groupSettingsMatch = clean.match(/^\/group\/([^/]+)\/settings$/);
  if (groupSettingsMatch) {
    const roomId = groupSettingsMatch[1];
    return isAuthenticated ? `/group/${roomId}` : '/';
  }

  // /group/:roomId -> /chat/:roomId
  const groupDetailMatch = clean.match(/^\/group\/([^/]+)$/);
  if (groupDetailMatch) {
    const roomId = groupDetailMatch[1];
    return isAuthenticated ? `/chat/${roomId}` : '/';
  }

  // /join/:roomId -> /chat
  if (clean.startsWith('/join/')) {
    return defaultHome;
  }

  // /chat/:roomId or /private-chat/:id -> /chat
  if (clean.startsWith('/chat/') || clean.startsWith('/private-chat/')) {
    return isAuthenticated ? '/chat' : '/';
  }

  // /voice-room/:roomId -> /voice-rooms
  if (clean.startsWith('/voice-room/')) {
    return isAuthenticated ? '/voice-rooms' : '/';
  }

  // /music-pavilion/:roomId -> /music-pavilion
  if (clean.startsWith('/music-pavilion/')) {
    return isAuthenticated ? '/music-pavilion' : '/';
  }

  // /persona/create or /persona/:id -> /persona
  if (clean === '/persona/create' || (clean.startsWith('/persona/') && clean !== '/persona')) {
    return isAuthenticated ? '/persona' : '/';
  }

  // 认证及公开页面
  if (clean === '/login' || clean === '/register' || clean === '/auth/callback' || clean === '/auth/reset-password') {
    return '/';
  }

  if (clean === '/privacy' || clean === '/terms' || clean === '/tianyige' || clean === '/changelog' || clean === '/feedback') {
    return defaultHome;
  }

  if (clean === '/chat') {
    return isAuthenticated ? '/home' : '/';
  }

  return defaultHome;
}

export function resolveSmartBackTarget(
  currentPathname: string,
  currentSearch: string,
  isAuthenticated: boolean,
  overrideFallback?: string
): SmartBackResolution {
  const stack = loadStack();
  const cleanCurrentPath = normalizePathname(currentPathname);
  const currentFullPath = normalizeFullPath(cleanCurrentPath, currentSearch);
  const currentIsAuthFlow = isTransientAuthPath(cleanCurrentPath);

  for (let i = stack.length - 1; i >= 0; i--) {
    const candidate = stack[i];

    // 跳过当前位置本身，避免原地踏步
    if (candidate.fullPath === currentFullPath || candidate.pathname === cleanCurrentPath) {
      continue;
    }

    // 跳过已缩小或已解散/关闭的房间路由（除非用户主动点击浮窗「回到房间」）
    if (isExcludedRoomPath(candidate.pathname)) {
      continue;
    }

    // 非认证流程中，绝不回退到登录/注册/OAuth回调/邀请码/引导页（否则会立即被路由守卫弹回）
    if (!currentIsAuthFlow && isTransientAuthPath(candidate.pathname)) {
      continue;
    }

    // 未登录状态下，若上一条是受保护路由，则跳过，防止被 ProtectedRoute 踢回 /login
    if (!isAuthenticated && !isPublicPath(candidate.pathname)) {
      continue;
    }

    return {
      target: candidate.fullPath,
      strategy: 'stack',
      poppedToIndex: i,
    };
  }

  const computedFallback =
    overrideFallback || resolveFallbackRoute(cleanCurrentPath, isAuthenticated);
  const safeFallback =
    normalizePathname(computedFallback) === cleanCurrentPath
      ? isAuthenticated
        ? '/chat'
        : '/'
      : computedFallback;

  return {
    target: safeFallback,
    strategy: 'fallback',
  };
}

export function commitSmartBack(resolution: SmartBackResolution): void {
  const stack = [...loadStack()];
  if (resolution.strategy === 'stack' && typeof resolution.poppedToIndex === 'number') {
    saveStack(stack.slice(0, resolution.poppedToIndex + 1));
    return;
  }

  // Fallback 模式：将栈截断为目标兜底页，确保后续回退链路干净
  const cleanTargetPath = normalizePathname(resolution.target.split('?')[0] || '/');
  const queryIndex = resolution.target.indexOf('?');
  const search = queryIndex >= 0 ? resolution.target.slice(queryIndex) : '';
  saveStack([
    {
      fullPath: normalizeFullPath(cleanTargetPath, search),
      pathname: cleanTargetPath,
      search,
      timestamp: Date.now(),
    },
  ]);
}

export function getSmartBackInfo(
  currentPathname: string,
  currentSearch: string,
  isAuthenticated: boolean,
  overrideFallback?: string
): {
  hasPreviousInStack: boolean;
  resolvedTarget: string;
  strategy: 'stack' | 'fallback';
} {
  const res = resolveSmartBackTarget(
    currentPathname,
    currentSearch,
    isAuthenticated,
    overrideFallback
  );
  return {
    hasPreviousInStack: res.strategy === 'stack',
    resolvedTarget: res.target,
    strategy: res.strategy,
  };
}

/**
 * 防崩溃隔离页专用的安全前驱路由解析：
 * - 优先回退到最近一次有效的内部非异常、非瞬态鉴权前驱路由
 * - 自动排除当前崩溃路由本身、/error、/crash、/404 以及登录/回调循环路由
 * - 未登录时跳过受保护路由，避免回退后再次被守卫拦截循环
 * - 若无有效前驱路由，则安全降级至首页（已登录 /chat，未登录 /）
 */
export function resolveCrashRecoveryTarget(
  currentPathname: string,
  currentSearch: string,
  isAuthenticated: boolean,
  stackOverride?: readonly NavEntry[]
): CrashRecoveryResolution {
  const stack = stackOverride ? [...stackOverride] : loadStack();
  const cleanCurrentPath = normalizePathname(currentPathname);
  const currentFullPath = normalizeFullPath(cleanCurrentPath, currentSearch);
  const safeHome = isAuthenticated ? '/chat' : '/';

  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const candidate = stack[i];
    if (!candidate || typeof candidate.pathname !== 'string') continue;

    const cleanCandidatePath = normalizePathname(candidate.pathname);
    const candidateFullPath = normalizeFullPath(cleanCandidatePath, candidate.search || '');

    // 跳过崩溃路由自身
    if (candidateFullPath === currentFullPath || cleanCandidatePath === cleanCurrentPath) {
      continue;
    }

    // 跳过错误隔离页
    if (isErrorIsolationPath(cleanCandidatePath)) {
      continue;
    }

    // 跳过已缩小或已解散/关闭的房间路由
    if (isExcludedRoomPath(cleanCandidatePath)) {
      continue;
    }

    // 跳过瞬态鉴权 / 回调 / 引导循环路由
    if (isTransientAuthPath(cleanCandidatePath)) {
      continue;
    }

    // 未登录状态下跳过受保护路由
    if (!isAuthenticated && !isPublicPath(cleanCandidatePath)) {
      continue;
    }

    // 若前驱是有效站内页面，直接采用
    return {
      target: candidateFullPath,
      strategy: 'predecessor',
      isPredecessor: true,
    };
  }

  // 无有效前驱栈记录时，检查当前路径对应的安全上级，仍避开当前路径本身
  const semanticFallback = resolveFallbackRoute(cleanCurrentPath, isAuthenticated);
  const cleanSemantic = normalizePathname(semanticFallback);
  if (
    cleanSemantic !== cleanCurrentPath &&
    !isErrorIsolationPath(cleanSemantic) &&
    !isTransientAuthPath(cleanSemantic)
  ) {
    return {
      target: semanticFallback,
      strategy: 'home',
      isPredecessor: false,
    };
  }

  return {
    target: safeHome,
    strategy: 'home',
    isPredecessor: false,
  };
}

