// client/src/services/api.ts
// API 基础配置
import toast from 'react-hot-toast';

const isDev = typeof window !== 'undefined' && (
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname.includes('run.app') ||
  window.location.hostname.includes('ais-dev') ||
  window.location.hostname.includes('ais-pre') ||
  window.location.hostname.includes('aistudio') ||
  window.location.hostname.includes('cloudworkstations.dev') ||
  Boolean(import.meta.env?.DEV)
);

const isRenderDomain = (url: string) => {
  return typeof url === 'string' && (url.includes('onrender.com') || url.includes('render.com'));
};

const getApiBaseUrl = () => {
  const env = import.meta.env || {};

  // 1. 优先读取环境变量 VITE_API_URL (及其兼容变量 VITE_API_BASE_URL / VITE_API_BASE / VITE_SERVER_URL)
  const rawUrl = env.VITE_API_URL || env.VITE_API_BASE_URL || env.VITE_API_BASE || env.VITE_SERVER_URL;

  // 在 Preview / 沙盒开发环境下，屏蔽任何指向 Render 的线上 URL，强制打往沙盒本地代理 /api
  if (isDev && rawUrl && typeof rawUrl === 'string' && isRenderDomain(rawUrl)) {
    console.warn('⚠️ [API] Preview/Dev 沙盒环境检测到 Render 线上域名，已自动更正为本地代理 /api');
    return '/api';
  }

  if (rawUrl && typeof rawUrl === 'string' && rawUrl.trim()) {
    const trimmed = rawUrl.trim().replace(/\/$/, '');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
    }
    return trimmed;
  }

  // 检测是否为 Native Capacitor 或 file:// 离线/包环境
  const isCapacitorOrFile = typeof window !== 'undefined' && (
    (('Capacitor' in window && (window as any).Capacitor?.getPlatform && (window as any).Capacitor.getPlatform() !== 'web')) ||
    window.location.protocol === 'file:'
  );

  if (isCapacitorOrFile) {
    // Native APK 绝对后端回退路径
    const FALLBACK_RENDER_URL = 'https://omnige-server.onrender.com/api';
    console.info('📱 [API] 检测到 Native APK 环境，自动应用绝对 API 地址:', FALLBACK_RENDER_URL);
    return FALLBACK_RENDER_URL;
  }

  // 2. 未配置时默认退回本地/沙盒代理路径 /api (开启 2-in-1 本地前后端联调)
  return '/api';
};

const API_BASE = getApiBaseUrl();
const SERVER_URL = API_BASE.startsWith('http') ? API_BASE.replace(/\/api$/, '') : '';

console.log('🔧 [API] 环境:', isDev ? '开发/沙箱环境' : '生产环境', 'API_BASE:', API_BASE);

// ========== 断路器 (Circuit Breaker) & 超时控制 ==========
interface CircuitBreakerState {
  failures: number;
  lastFailureTime: number;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
}

const circuitBreaker: CircuitBreakerState = {
  failures: 0,
  lastFailureTime: 0,
  state: 'CLOSED',
};

const FAILURE_THRESHOLD = 5; // 连续 5 次 5xx/网络故障触发熔断
const RECOVERY_TIMEOUT = 10000; // 熔断 10 秒后允许半开试探
const DEFAULT_TIMEOUT = 30000; // 30s 默认请求超时 (提升 Preview/Dev 开发稳定性)

function checkCircuitBreaker(): boolean {
  if (circuitBreaker.state === 'OPEN') {
    const now = Date.now();
    if (now - circuitBreaker.lastFailureTime > RECOVERY_TIMEOUT) {
      circuitBreaker.state = 'HALF_OPEN';
      return true;
    }
    return false;
  }
  return true;
}

function recordSuccess() {
  circuitBreaker.failures = 0;
  circuitBreaker.state = 'CLOSED';
}

function recordFailure() {
  circuitBreaker.failures += 1;
  circuitBreaker.lastFailureTime = Date.now();
  if (circuitBreaker.failures >= FAILURE_THRESHOLD) {
    circuitBreaker.state = 'OPEN';
    console.warn('⚠️ [API 断路器] 连续网络/服务端异常触达上限，已启动熔断保护模式');
  }
}

// ========== 全局变量 ==========
let isRefreshing = false;
let failedQueue: Array<{ resolve: (value: string) => void; reject: (reason?: any) => void }> = [];
let isRedirecting = false;
let redirectTimer: ReturnType<typeof setTimeout> | null = null;

// ========== 辅助函数 ==========
const getToken = (): string | null => {
  return localStorage.getItem('token');
};

// 统一请求 URL 格式化工具：确保始终带有 /api 前缀且不重复叠加
export const buildFullUrl = (url: string): string => {
  if (!url) return API_BASE;
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  
  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  
  if (normalizedPath.startsWith('/api/') || normalizedPath === '/api') {
    if (SERVER_URL) {
      return `${SERVER_URL}${normalizedPath}`;
    }
    return normalizedPath;
  }
  
  if (API_BASE.endsWith('/api')) {
    return `${API_BASE}${normalizedPath}`;
  } else {
    return `${API_BASE}/api${normalizedPath}`;
  }
};

// 通用 fetchWithAuth，支持全集中链路及超时熔断
export const fetchWithAuth = async (url: string, options: RequestInit = {}) => {
  if (!checkCircuitBreaker()) {
    throw new Error('网络服务正在自我修复中，请稍后再试');
  }
  const token = getToken();
  const bypassToken = localStorage.getItem('maintenance_bypass_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` }),
    ...(bypassToken && { 'x-maintenance-bypass-token': bypassToken }),
    ...options.headers,
  };
  const fullUrl = buildFullUrl(url);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);
  
  try {
    const res = await fetch(fullUrl, {
      ...options,
      signal: options.signal || controller.signal,
      headers,
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      recordSuccess();
    } else if (res.status >= 500) {
      recordFailure();
    }
    return res;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (!(err?.name === 'AbortError' || err?.message?.includes('aborted') || options?.signal?.aborted)) {
      recordFailure();
    }
    throw err;
  }
};

// 🆕 判断是否在公开页面（访客可访问）
const isPublicPage = (): boolean => {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  if (path.startsWith('/moxiangge')) return true;
  if (path.startsWith('/tianyige')) return true;
  return false;
};

// 处理队列中的请求
const processQueue = (error: Error | null, token: string | null = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// 刷新 token 的函数
const refreshToken = async (): Promise<string> => {
  const oldToken = localStorage.getItem('token');
  if (!oldToken) {
    throw new Error('No token to refresh');
  }
  
  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${oldToken}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (!response.ok) {
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        throw new Error('SESSION_EXPIRED');
      } else {
        throw new Error('NETWORK_OR_SERVER_ERROR');
      }
    }
    
    const data = await response.json().catch(() => null);
    if (!data || !data.token) {
      throw new Error('NETWORK_OR_SERVER_ERROR');
    }
    const newToken = data.token;
    localStorage.setItem('token', newToken);
    return newToken;
  } catch (err: any) {
    if (err.message === 'SESSION_EXPIRED') {
      throw err;
    }
    throw new Error('NETWORK_OR_SERVER_ERROR');
  }
};

// ========== 核心请求函数 ==========
async function request<T>(
  endpoint: string,
  options: RequestInit & { silent?: boolean; timeout?: number } = {},
  retryCount = 0,
  htmlRetryCount = 0
): Promise<T> {
  const isSilent = options.silent || false;
  
  if (!checkCircuitBreaker()) {
    if (!isSilent) toast.error('网络服务正在自我修复中，请稍后再试');
    throw new Error('API_CIRCUIT_OPEN');
  }

  const token = getToken();
  const maxRetries = 2;
  
  // 为 GET 请求添加时间戳参数，彻底防止缓存
  const method = options.method || 'GET';
  let finalEndpoint = endpoint;
  
  if (method === 'GET') {
    const timestamp = Date.now();
    const separator = endpoint.includes('?') ? '&' : '?';
    finalEndpoint = `${endpoint}${separator}_t=${timestamp}`;
  }
  
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` }),
    ...options.headers,
  };

  const fullUrl = buildFullUrl(finalEndpoint);
  
  const controller = new AbortController();
  const timeoutMs = options.timeout || DEFAULT_TIMEOUT;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(fullUrl, {
      ...options,
      signal: options.signal || controller.signal,
      headers,
      mode: 'cors',
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      recordSuccess();
    } else if (response.status >= 500) {
      recordFailure();
    }

    // 处理 401 未授权错误
    if (response.status === 401) {
      if (!isSilent) console.warn('⚠️ token 无效或已过期', endpoint);
      
      // 🆕 如果在公开页面（墨香阁/天仪阁），不跳转登录，直接抛出错误
      if (isPublicPage()) {
        if (!isSilent) console.log('🔓 公开页面，401 不跳转登录');
        throw new Error('请登录后操作');
      }
      
      // 如果是刷新 token 接口本身失败，不再重试
      const isRefreshRequest = endpoint.includes('/auth/refresh');
      
      if (!isRefreshRequest && !isRefreshing && retryCount < maxRetries) {
        isRefreshing = true;
        
        try {
          const newToken = await refreshToken();
          processQueue(null, newToken);
          
          // 用新 token 重试原请求
          const newHeaders = {
            ...headers,
            'Authorization': `Bearer ${newToken}`
          };
          
          const retryResponse = await fetch(fullUrl, {
            ...options,
            headers: newHeaders,
          });
          
          if (!retryResponse.ok) {
            throw new Error(`Request failed with status ${retryResponse.status}`);
          }
          
          const retryData = await retryResponse.json();
          isRefreshing = false;
          return retryData as T;
        } catch (refreshError: any) {
          isRefreshing = false;
          
          const isNetworkOrServerError = 
            refreshError?.message === 'NETWORK_OR_SERVER_ERROR' ||
            refreshError instanceof TypeError ||
            (refreshError?.message && refreshError.message.includes('Failed to fetch')) ||
            (refreshError?.message && refreshError.message.includes('network'));
            
          if (isNetworkOrServerError) {
            if (!isSilent) console.warn('📡 [API] 刷新 Token 遭遇网络或服务器临时故障，保持登录状态不注销。');
            processQueue(new Error('网络连接异常，刷新 Token 失败'), null);
            if (!isSilent) toast.error('网络连接不稳定，请稍后重试');
            throw new Error('网络连接异常，请重试');
          }
          
          // 真正的 Session 已经过期/被禁用，清除本地存储并跳转
          processQueue(refreshError as Error, null);
          localStorage.removeItem('token');
          localStorage.removeItem('lastUsedPersonaId');
          
          if (!isAuthPage() && !isRedirecting) {
            isRedirecting = true;
            if (!isSilent) toast.error('登录已过期，请重新登录');
            if (redirectTimer) clearTimeout(redirectTimer);
            redirectTimer = setTimeout(() => {
              window.location.href = '/';
              isRedirecting = false;
              redirectTimer = null;
            }, 1500);
          }
          
          throw new Error('登录已过期，请重新登录');
        }
      } else if (isRefreshing) {
        // 正在刷新中，等待队列
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(async (newToken) => {
          const newHeaders = {
            ...headers,
            'Authorization': `Bearer ${newToken}`
          };
          const retryResponse = await fetch(fullUrl, {
            ...options,
            headers: newHeaders,
          });
          
          let retryData: any = null;
          const retryContentType = retryResponse.headers.get('content-type');
          if (retryContentType && retryContentType.includes('application/json')) {
            try {
              retryData = await retryResponse.json();
            } catch (e) {
              if (!isSilent) console.error('解析队列重试 JSON 失败:', e);
            }
          }
          
          if (!retryResponse.ok) {
            throw new Error((retryData && retryData.error) || `请求失败 (${retryResponse.status})`);
          }
          
          return retryData as T;
        });
      } else {
        // 刷新失败或已达重试上限
        localStorage.removeItem('token');
        localStorage.removeItem('lastUsedPersonaId');
        
        if (!isAuthPage() && !isRedirecting) {
          isRedirecting = true;
          if (!isSilent) toast.error('登录已过期，请重新登录');
          if (redirectTimer) clearTimeout(redirectTimer);
          redirectTimer = setTimeout(() => {
            window.location.href = '/';
            isRedirecting = false;
            redirectTimer = null;
          }, 1500);
        }
        
        throw new Error('登录已过期，请重新登录');
      }
    }

    if (response.status === 429) {
      const isBackgroundPolling = 
        isSilent ||
        endpoint.includes('/maintenance/status') ||
        endpoint.includes('/health') ||
        endpoint.includes('/unread-total') ||
        endpoint.includes('/stats') ||
        endpoint.includes('/user-behavior') ||
        endpoint.includes('/notifications') ||
        endpoint.includes('/friend/requests') ||
        endpoint.includes('/friend/list');

      if (isBackgroundPolling) {
        console.warn(`⚠️ [API 429 静默避让] 后台静默请求触发频率限制 (429)，已自动避让: ${endpoint}`);
        return null as unknown as T;
      }

      console.warn(`⚠️ [API 429 限流避让] 请求触发频率限制 (429): ${endpoint}`);
      if (retryCount < maxRetries) {
        const backoffDelay = (retryCount + 1) * 2000;
        console.log(`⏳ [API 429 退避重试] 延迟 ${backoffDelay}ms 后重试 (${retryCount + 1}/${maxRetries}): ${endpoint}`);
        await new Promise((resolve) => setTimeout(resolve, backoffDelay));
        return request<T>(endpoint, options, retryCount + 1, htmlRetryCount);
      }

      throw new Error('系统繁忙，请求过于频繁，请稍后再试');
    }

    const contentType = response.headers.get('content-type') || '';
    const rawText = await response.text();
    const trimmedText = rawText.trim();

    // 1. 精准辨别 HTML 代理响应 (沙盒/Proxy HTML 或 Starting Server 页面)
    const isHtmlResponse =
      contentType.includes('text/html') ||
      trimmedText.startsWith('<') ||
      trimmedText.toLowerCase().includes('<!doctype html') ||
      trimmedText.toLowerCase().includes('starting server');

    if (isHtmlResponse) {
      if (htmlRetryCount < 5) {
        if (!isSilent) {
          console.warn(`⏳ [API Server Starting] 拦截到代理 HTML，自动静默重试 (${htmlRetryCount + 1}/5) - ${endpoint}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return request<T>(endpoint, options, retryCount, htmlRetryCount + 1);
      }
      if (!isSilent) {
        console.warn(`⚠️ [API Response] 重试 5 次后仍为 HTML 代理响应 (${endpoint}, Status ${response.status}):`, rawText.substring(0, 150));
      }
      if (isSilent) {
        return null as unknown as T;
      }
      throw new Error('后端服务正在启动或接口路径错误，请稍后重试');
    }

    // 2. 解析 JSON 响应
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch (parseErr) {
      if (!isSilent) {
        console.error(`❌ [API JSON Parse Error] URL: ${fullUrl}, Status: ${response.status}, Raw text:`, rawText.substring(0, 300));
      }
      if (isSilent) {
        return null as unknown as T;
      }
      if (!response.ok) {
        throw new Error(`请求失败 (${response.status})`);
      }
      throw new Error('服务器响应数据格式异常');
    }

    // 3. 校验 HTTP 状态码
    if (!response.ok) {
      if (isSilent) {
        console.warn(`⚠️ [API Silent Fallback] 静默后台接口返回状态码 ${response.status} (${endpoint})`);
        return null as unknown as T;
      }
      const errMsg = (data && (data.error || data.message)) || `请求失败 (${response.status})`;
      throw new Error(errMsg);
    }

    // 4. 平滑适配数据结构 (Unwrap Strategy)
    if (data && typeof data === 'object') {
      if (typeof data.data === 'string' && data.data.startsWith('<')) {
        if (htmlRetryCount < 5) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return request<T>(endpoint, options, retryCount, htmlRetryCount + 1);
        }
        if (isSilent) return null as unknown as T;
        throw new Error('后端服务正在启动或接口路径错误，请稍后重试');
      }
    }

    return data as T;
  } catch (error: any) {
    // 💡 识别并静默取消请求的报错：绝对不能返回 null，直接 throw error 让上层 try...catch 可识别
    if (error?.name === 'AbortError' || error?.message?.includes('aborted') || options?.signal?.aborted) {
      const abortErr = error instanceof Error ? error : new Error('Request aborted');
      (abortErr as any).isAborted = true;
      throw abortErr;
    }

    if (isSilent) {
      console.warn(`⚠️ [API Silent Exception] 静默拦截异常 (${endpoint}):`, error?.message || error);
      return null as unknown as T;
    }

    console.error('❌ [API] 错误:', error);
    if (error instanceof TypeError && error.message === 'Failed to fetch') {
      toast.error('网络连接失败，请检查网络');
      throw new Error('网络连接失败');
    }
    throw error;
  }
}

// ========== 上传 API（包含音频） ==========
export const uploadApi = {
  uploadUserAvatar: (file: File): Promise<{ success: boolean; avatar: string; message: string }> => {
    const formData = new FormData();
    formData.append('avatar', file);
    const token = getToken();
    
    return fetch(`${API_BASE}/upload/user`, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '上传失败');
      return data;
    });
  },

  deleteUserAvatar: (): Promise<{ success: boolean; message: string }> => {
    const token = getToken();
    return fetch(`${API_BASE}/upload/user`, {
      method: 'DELETE',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
    }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '删除失败');
      return data;
    });
  },

  uploadPersonaAvatar: (personaId: string, file: File): Promise<{ success: boolean; avatar: string; message: string }> => {
    const formData = new FormData();
    formData.append('avatar', file);
    const token = getToken();
    
    return fetch(`${API_BASE}/upload/persona/${personaId}`, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '上传失败');
      return data;
    });
  },

  deletePersonaAvatar: (personaId: string): Promise<{ success: boolean; message: string }> => {
    const token = getToken();
    return fetch(`${API_BASE}/upload/persona/${personaId}`, {
      method: 'DELETE',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
    }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '删除失败');
      return data;
    });
  },

  uploadNovelCover: (personaId: string, file: File): Promise<{ success: boolean; cover: string; message: string }> => {
    const formData = new FormData();
    formData.append('cover', file);
    const token = getToken();
    
    return fetch(`${API_BASE}/upload/novel-cover/${personaId}`, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '上传失败');
      return data;
    });
  },

  uploadAudio: async (audioBlob: Blob): Promise<{ success: boolean; url: string; message: string }> => {
    const formData = new FormData();
    const fileName = `voice_${Date.now()}.mp3`;
    const file = new File([audioBlob], fileName, { type: 'audio/mpeg' });
    formData.append('audio', file);
    
    const token = getToken();
    
    const response = await fetch(`${API_BASE}/upload/audio`, {
      method: 'POST',
      headers: {
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: formData,
    });
    
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || '音频上传失败');
    }
    
    return data;
  },

  deleteAudio: async (audioUrl: string): Promise<{ success: boolean; message: string }> => {
    const token = getToken();
    const response = await fetch(`${API_BASE}/upload/audio`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: JSON.stringify({ url: audioUrl }),
    });
    
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || '删除失败');
    }
    return data;
  },
};

// ========== 类型定义 ==========
export interface ReferralRecord {
  _id: string;
  username: string;
  email: string;
  createdAt: string;
}

export interface LoginResponse {
  message: string;
  token: string;
  user: User;
  needsInvite?: boolean;
}

export interface User {
  _id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  role: 'owner' | 'super_admin' | 'admin' | 'user';
  status: 'active' | 'banned' | 'muted' | 'online' | 'away';
  hasAccess: boolean;
  coins: number;
  diamonds: number;
  paidDiamonds?: number;
  freeDiamonds?: number;
  theme: string;
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: string;
  createdAt: string;
  lastLogin?: string;
  loginStreak?: number;
  dailyDiamondStreak?: number;
  birthday?: string | null;
  zodiac?: string;
  myReferralCode?: string;
  referredBy?: string;
  referralCount?: number;
  referralEarnings?: number;
  equippedItems?: {
    avatarFrame?: string;
    ring?: string;
    relationshipCard?: string;
  };
  stats?: {
    totalMessages: number;
    totalRooms: number;
    totalPersonas: number;
  };
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'auto';
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: 'off' | 'simplified' | 'traditional';
}

export interface Room {
  _id: string;
  name: string;
  description?: string;
  avatar?: string;
  announcement?: string;
  createdBy?: string;
  creatorUserId?: string;
  creatorName?: string;
  createdAt: string;
  updatedAt?: string;
  isPublic?: boolean;
  requireApproval?: boolean;
  isActive?: boolean;
  messageCount?: number;
  unreadCount?: number;
  memberCount?: number;
  onlineCount?: number;
  inviteCode?: string;
  lastMessage?: {
    content: string;
    senderName: string;
    createdAt: string;
    isAction: boolean;
    isRecalled: boolean;
  };
}

export interface ReplyToInfo {
  _id: string;
  content: string;
  isRecalled: boolean;
  isDeleted: boolean;
}

export interface Message {
  _id: string;
  content: string;
  isAction: boolean;
  isPat?: boolean;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  isEmoji?: boolean;
  emojiId?: string;
  emojiUrl?: string;
  createdAt: string;
  roomId: string | { _id: string; name: string };
  personaId: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
    sameNameNumber?: number;
    avatarFrame?: string | null;
    equipped?: {
      avatarFrame?: string | null;
    };
    // 🆕 等级/头衔
    level?: number;
    title?: string;
  };
  userId: {
    _id: string;
    firebaseUid?: string;
  };
  isRecalled?: boolean;
  isDeleted?: boolean;
  replyTo?: ReplyToInfo | null;
}

export interface Persona {
  _id: string;
  name: string;
  displayName?: string;
  description: string;
  avatar?: string;
  tags: string[];
  status: 'pending' | 'approved' | 'rejected';
  globalNumber?: number;
  sameNameNumber?: number;
  userId?: string;
  usageCount?: number;
  viewCount?: number;
  likeCount?: number;
  postsCount?: number;
  signature?: string;
  friendCode?: string;
  lastUsedAt?: string;
  createdBy: {
    _id: string;
    username: string;
  };
  createdAt: string;
  homepage?: {
    background?: string;
    intro?: string;
    social?: {
      wechat?: string;
      discord?: string;
    };
  };
  guardians?: Array<{
    userId: { _id: string; username: string; avatar?: string };
    amount: number;
    createdAt: string;
  }>;
  totalGuardianAmount?: number;
  relationships?: Array<{
    targetPersonaId: Persona;
    type: 'friend' | 'couple' | 'soulmate' | 'master' | 'apprentice';
    cardId?: string;
    createdAt: string;
  }>;
  equipped?: {
    avatarFrame?: string;
    ring?: string;
    relationshipCard?: string;
    avatarFrameUrl?: string;
    avatarFrameId?: string;
  };
  avatarFrame?: string | null;
  // 🆕 等级/经验/头衔
  level?: number;
  exp?: number;
  title?: string;
  // 🆕 作者相关字段
  isAuthor?: boolean;
  authorApprovedAt?: string;
  novelSlots?: number;
  createdNovelCount?: number;
  followersCount?: number;
  totalDonationIncome?: number;
}

export interface ActivePersonaResponse {
  activePersona: {
    _id: string;
    userId: string;
    personaId: Persona;
  } | null;
}

export interface InviteCode {
  _id: string;
  code: string;
  type: 'user' | 'admin' | 'super_admin';
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

export interface CreateInviteResponse {
  message: string;
  code: string;
  type: 'user' | 'admin' | 'super_admin';
  expiresAt: string;
  maxUses?: number;
}

export interface Post {
  _id: string;
  content: string;
  images?: string[];
  userId: {
    _id: string;
    username: string;
    avatar?: string;
  };
  personaId?: {
    _id: string;
    name: string;
    displayName?: string;
    avatar?: string;
  };
  likes: string[];
  likeCount: number;
  commentCount: number;
  isLiked?: boolean;
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// ========== 认证 API ==========
export const authApi = {
  register: (username: string, password: string, inviteCode: string) => 
    request<LoginResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, inviteCode }),
    }),
    
  login: (username: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
    
  bindFirebaseUser: (firebaseUid: string, email: string, displayName: string) =>
    request<LoginResponse>('/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ firebaseUid, email, displayName }),
    }),
    
  verifyInvite: (inviteCode: string, firebaseUid: string) =>
    request<LoginResponse>('/auth/verify-invite', {
      method: 'POST',
      body: JSON.stringify({ inviteCode, firebaseUid }),
    }),
    
  getCurrentUser: () =>
    request<User>('/auth/me'),
    
  getMe: () =>
    request<User>('/auth/me'),
    
  getSettings: () =>
    request<UserSettings>('/auth/settings'),
    
  updateSettings: (settings: Partial<UserSettings>) =>
    request<{ message: string; user: User }>('/auth/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
    
  refreshToken: () =>
    request<{ success: boolean; token: string; user: User }>('/auth/refresh', {
      method: 'POST',
    }),
    
  getReferrals: () =>
    request<{ success: boolean; referrals: ReferralRecord[] }>('/auth/referrals'),
};

// ========== 角色 API ==========
export { personaApi } from './personaApi';

// ========== 动态/帖子 API ==========
export const postApi = {
  createPost: (personaId: string, content: string, images?: string[]) =>
    request<{ success: boolean; post: any }>('/post/create', {
      method: 'POST',
      body: JSON.stringify({ personaId, content, images }),
    }),
  getPopularTags: () =>
    request<{ success: boolean; tags: Array<{ name: string; count: number }> }>('/post/tags/popular'),
  getPostsByTag: (tagName: string, page = 1, limit = 20) =>
    request<{ success: boolean; posts: any[]; total: number; page: number; totalPages: number }>(
      `/post/tag/${encodeURIComponent(tagName)}?page=${page}&limit=${limit}`
    ),
};

// ========== 聊天室 API ==========
export const roomApi = {
  getRooms: (signal?: AbortSignal) =>
    request<{ rooms: Room[]; currentPersona?: any }>('/room/my-rooms', { signal }),
  
  createRoom: (name: string, description?: string, avatar?: string) =>
    request<{ message: string; room: Room }>('/room/create', {
      method: 'POST',
      body: JSON.stringify({ name, description, avatar }),
    }),
    
  getMessages: (roomId: string) =>
    request<Message[]>(`/room/${roomId}/messages`),
    
  getMessagesWithLimit: (roomId: string, limit = 40, before?: string) =>
    request<{ messages: Message[]; hasMore: boolean }>(`/room/${roomId}/messages?limit=${limit}${before ? `&before=${before}` : ''}`),
    
  sendMessageWithReply: (roomId: string, content: string, personaId: string, replyToId?: string) =>
    request<{ success: boolean; message: any }>(`/room/${roomId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content, personaId, replyToId }),
    }),
    
  setActivePersona: (personaId: string) =>
    request<{ message: string; activePersona: any }>('/room/active-persona', {
      method: 'POST',
      body: JSON.stringify({ personaId }),
    }),
    
  getActivePersona: () =>
    request<ActivePersonaResponse>('/room/active-persona'),
    
  getUnreadCount: (roomId: string) =>
    request<{ unreadCount: number }>(`/room/${roomId}/unread`),
    
  markRead: (roomId: string) =>
    request<{ message: string }>(`/room/${roomId}/mark-read`, {
      method: 'POST',
    }),
    
  recallMessage: (messageId: string) =>
    request<{ success: boolean }>('/room/message/recall', {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    }),
    
  deleteMessage: (messageId: string) =>
    request<{ success: boolean }>('/room/message/delete', {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    }),

  updateSettings: (roomId: string, settings: any) =>
    request<{ message: string; room: any }>(`/room/${roomId}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  pinMessage: (roomId: string, messageId: string) =>
    request<{ success: boolean; message: string; pinnedMessages: any[] }>(`/room/${roomId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    }),

  unpinMessage: (roomId: string, messageId: string) =>
    request<{ success: boolean; message: string; pinnedMessages: any[] }>(`/room/${roomId}/unpin`, {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    }),
};

// ========== 管理员 API ==========
export const adminApi = {
  getUsers: () => request<User[]>('/auth/admin/users'),
  
  updateUserStatus: (userId: string, status: 'active' | 'banned' | 'muted') =>
    request<{ message: string; user: User }>(`/auth/admin/users/${userId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),
  
  updateUserRole: (userId: string, role: 'user' | 'admin' | 'super_admin') =>
    request<{ message: string; user: User }>(`/auth/admin/users/${userId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    }),
  
  getInviteCodes: () => request<InviteCode[]>('/auth/admin/invite-codes'),
  
  generateInviteCode: (customCode?: string, type?: 'user' | 'admin' | 'super_admin', maxUses?: number, expiresInDays?: number) =>
    request<CreateInviteResponse>('/auth/admin/create-invite', {
      method: 'POST',
      body: JSON.stringify({ customCode, type: type || 'user', maxUses, expiresInDays }),
    }),
    
  deleteInviteCode: (codeId: string) =>
    request<{ message: string }>(`/auth/admin/invite-codes/${codeId}`, {
      method: 'DELETE',
    }),
};

// ========== 充值码 API ==========
export interface RedeemCode {
  _id: string;
  code: string;
  diamondAmount: number;
  createdBy: {
    _id: string;
    username: string;
    email: string;
    role: string;
  };
  usedBy?: {
    _id: string;
    username: string;
    email: string;
  };
  isUsed: boolean;
  usedAt?: string;
  expiresAt: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  isExpired?: boolean;
  isAvailable?: boolean;
}

export interface RedeemCodeListResponse {
  success: boolean;
  data: {
    codes: RedeemCode[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      pages: number;
    };
  };
}

export interface CreateRedeemCodeRequest {
  diamondAmount: number;
  customCode?: string;
  note?: string;
  presetAmount?: number;
}

export interface CreateRedeemCodeResponse {
  success: boolean;
  message: string;
  data: {
    code: string;
    diamondAmount: number;
    expiresAt: string;
    note: string;
    createdAt: string;
  };
}

export interface BatchCreateRedeemCodeRequest {
  diamondAmount: number;
  count: number;
  note?: string;
}

export interface BatchCreateRedeemCodeResponse {
  success: boolean;
  message: string;
  data: {
    created: number;
    failed: number;
    codes: Array<{
      code: string;
      diamondAmount: number;
      expiresAt: string;
    }>;
    errors?: Array<{ index: number; error: string }>;
  };
}

export interface UseRedeemCodeResponse {
  success: boolean;
  message: string;
  data: {
    diamondAmount: number;
    newBalance: number;
  };
}

export interface RedemptionRecord {
  _id: string;
  userId: string;
  redeemCodeId: {
    _id: string;
    code: string;
    diamondAmount: number;
    createdBy: string;
    note: string;
  };
  code: string;
  diamondAmount: number;
  previousBalance: number;
  newBalance: number;
  usedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface RedemptionHistoryResponse {
  success: boolean;
  data: {
    records: RedemptionRecord[];
    totalDiamondsReceived: number;
  };
}

export interface RedeemStatsResponse {
  success: boolean;
  data: {
    totalCodes: number;
    usedCodes: number;
    unusedCodes: number;
    expiredCodes: number;
    totalDiamondsGiven: number;
    usedDiamondsGiven: number;
  };
}

export interface CheckRedeemCodeResponse {
  valid: boolean;
  error?: string;
  data?: {
    diamondAmount: number;
    expiresAt: string;
  };
}

export const redeemApi = {
  create: (data: CreateRedeemCodeRequest): Promise<CreateRedeemCodeResponse> =>
    request('/redeem/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  batchCreate: (data: BatchCreateRedeemCodeRequest): Promise<BatchCreateRedeemCodeResponse> =>
    request('/redeem/batch-create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getList: (page = 1, limit = 20, filters?: { isUsed?: boolean; isExpired?: boolean }): Promise<RedeemCodeListResponse> => {
    let url = `/redeem/list?page=${page}&limit=${limit}`;
    if (filters?.isUsed !== undefined) url += `&isUsed=${filters.isUsed}`;
    if (filters?.isExpired !== undefined) url += `&isExpired=${filters.isExpired}`;
    return request(url);
  },

  delete: (codeId: string): Promise<{ success: boolean; message: string }> =>
    request(`/redeem/${codeId}`, {
      method: 'DELETE',
    }),

  use: (code: string): Promise<UseRedeemCodeResponse> =>
    request('/redeem/use', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  getHistory: (limit = 20): Promise<RedemptionHistoryResponse> =>
    request(`/redeem/history?limit=${limit}`),

  getStats: (): Promise<RedeemStatsResponse> =>
    request('/redeem/stats'),

  check: (code: string): Promise<CheckRedeemCodeResponse> =>
    request(`/redeem/check/${encodeURIComponent(code)}`),
};

// ========== 翻译 API ==========
export { translateApi } from './translateApi';

// ========== AI 建议 API ==========
export interface AISuggestRequest {
  roomId?: string;
  messages?: Array<{
    role: 'user' | 'ai' | 'other';
    content: string;
    personaName?: string;
  }>;
  context?: Record<string, any>;
}

export interface AISuggestResponse {
  success: boolean;
  suggestion: string;
  messageCount: number;
}

export interface AIStatusResponse {
  provider: string;
  models: {
    primary: string;
    fallbacks: string[];
  };
  limits: Record<string, { rpm: number; tpm: number }>;
  status: 'ready' | 'missing_api_key';
  message: string;
}

export const aiApi = {
  getSuggest: (roomId?: string, messages?: AISuggestRequest['messages'], context?: Record<string, any>) =>
    request<AISuggestResponse>('/ai/suggest', {
      method: 'POST',
      body: JSON.stringify({ roomId, messages, context }),
    }),
    
  getAIStatus: () =>
    request<AIStatusResponse>('/ai/status'),
};

// ========== 小说 API ==========
import type { Novel, Chapter, Comment, Favorite, FollowAuthor, AuthorApplication } from '../types/novel';

export interface NovelListResponse {
  novels: Novel[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface NovelDetailResponse {
  novel: Novel;
  chapters: Pick<Chapter, '_id' | 'chapterNumber' | 'title' | 'wordCount' | 'createdAt'>[];
  stats: {
    favoriteCount: number;
    followCount: number;
    commentCount: number;
    donationTotal: number;
  };
}

export interface ChapterContentResponse {
  chapter: Chapter;
  prev: Pick<Chapter, '_id' | 'chapterNumber' | 'title'> | null;
  next: Pick<Chapter, '_id' | 'chapterNumber' | 'title'> | null;
}

export const novelApi = {
  // ========== 公开接口 ==========
  getNovels: (params?: {
    page?: number;
    limit?: number;
    category?: string;
    status?: string;
    search?: string;
    sort?: string;
    authorId?: string;
  }) => {
    const queryParams = new URLSearchParams();
    if (params?.page) queryParams.append('page', String(params.page));
    if (params?.limit) queryParams.append('limit', String(params.limit));
    if (params?.category && params.category !== '全部') queryParams.append('category', params.category);
    if (params?.status) queryParams.append('status', params.status);
    if (params?.search) queryParams.append('search', params.search);
    if (params?.sort) queryParams.append('sort', params.sort);
    if (params?.authorId) queryParams.append('authorId', params.authorId);
    const queryString = queryParams.toString();
    const endpoint = `/novel${queryString ? `?${queryString}` : ''}`;
    return request<NovelListResponse>(endpoint);
  },
  
  getNovelDetail: (novelId: string) => request<NovelDetailResponse>(`/novel/${novelId}`),
  
  getChapter: (novelId: string, chapterId: string) => request<ChapterContentResponse>(`/novel/${novelId}/chapter/${chapterId}`),
  
  getComments: (novelId: string, page?: number, limit?: number) => {
    const queryParams = new URLSearchParams();
    if (page) queryParams.append('page', String(page));
    if (limit) queryParams.append('limit', String(limit));
    const queryString = queryParams.toString();
    const endpoint = `/novel/${novelId}/comments${queryString ? `?${queryString}` : ''}`;
    return request<{ comments: Comment[]; pagination: any }>(endpoint);
  },
  
  // ========== 需要登录 ==========
  applyAuthor: (personaId: string) =>
    request<{ success: boolean; message: string; application: AuthorApplication }>('/novel/apply-author', {
      method: 'POST',
      body: JSON.stringify({ personaId }),
    }),
  
  getMyApplication: (personaId: string) =>
    request<{ application: AuthorApplication | null }>(`/novel/my-application?personaId=${personaId}`),
  
  toggleFavorite: (novelId: string, personaId: string) =>
    request<{ success: boolean; action: 'added' | 'removed'; message: string }>(`/novel/favorite/${novelId}`, {
      method: 'POST',
      body: JSON.stringify({ personaId }),
    }),
  
  getMyFavorites: (personaId: string) =>
    request<{ favorites: Favorite[] }>(`/novel/my/favorites?personaId=${personaId}`),
  
  toggleFollow: (authorPersonaId: string, personaId: string) =>
    request<{ success: boolean; action: 'followed' | 'unfollowed'; message: string }>(`/novel/follow/${authorPersonaId}`, {
      method: 'POST',
      body: JSON.stringify({ personaId }),
    }),
  
  getMyFollows: (personaId: string) =>
    request<{ follows: FollowAuthor[] }>(`/novel/my/follows?personaId=${personaId}`),
  
  addComment: (novelId: string, content: string, chapterId?: string, parentCommentId?: string) =>
    request<{ success: boolean; comment: Comment }>(`/novel/comment/${novelId}`, {
      method: 'POST',
      body: JSON.stringify({ content, chapterId, parentCommentId }),
    }),
  
  likeComment: (commentId: string) =>
    request<{ success: boolean; likes: number; hasLiked: boolean }>(`/novel/comment/${commentId}/like`, {
      method: 'POST',
    }),
  
  donate: (novelId: string, diamondAmount: number, message?: string) =>
    request<{ success: boolean; message: string; newBalance: number }>(`/novel/donate/${novelId}`, {
      method: 'POST',
      body: JSON.stringify({ diamondAmount, message }),
    }),
  
  getAnticipations: () =>
    request<{ list: any[] }>('/novel/anticipation/all'),
  
  createAnticipation: (data: { title: string; description: string; tags: string[] }) =>
    request<{ success: boolean; item: any }>('/novel/anticipation/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  voteAnticipation: (id: string) =>
    request<{ success: boolean; votes: number; hasVoted: boolean }>(`/novel/anticipation/${id}/vote`, {
      method: 'POST',
    }),
  
  getAnticipationAnalysis: () =>
    request<{ tagStats: any[]; totalRequests: number; totalVotes: number; aiReport: string }>('/novel/anticipation/analysis'),
  
  // ========== 作者接口 ==========
  getMyNovels: (personaId: string) =>
    request<{ novels: Novel[]; novelSlots: number; createdNovelCount: number; remainingSlots: number }>(
      `/novel/author/my-novels?personaId=${personaId}`
    ),
  
  createNovel: (data: { personaId: string; title: string; description: string; category: string; tags?: string[]; cover?: string }) =>
    request<{ success: boolean; message: string; novel: Novel }>('/novel/author/novel', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  updateNovel: (novelId: string, data: Partial<{ title: string; description: string; category: string; tags: string[]; cover: string; status: string }>) =>
    request<{ success: boolean; message: string; novel: Novel }>(`/novel/author/novel/${novelId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  
  deleteNovel: (novelId: string) =>
    request<{ success: boolean; message: string }>(`/novel/author/novel/${novelId}`, {
      method: 'DELETE',
    }),
  
  expandNovelSlot: (personaId: string) =>
    request<{ success: boolean; message: string; novelSlots: number; createdNovelCount: number; remainingSlots: number }>(
      '/novel/author/expand-slot',
      { method: 'POST', body: JSON.stringify({ personaId }) }
    ),
  
  getAuthorChapters: (novelId: string) =>
    request<{ chapters: Chapter[] }>(`/novel/author/novel/${novelId}/chapters`),
  
  createChapter: (novelId: string, data: { title: string; content: string; isPublished?: boolean }) =>
    request<{ success: boolean; message: string; chapter: Chapter; chapterNumber: number }>(
      `/novel/author/novel/${novelId}/chapter`,
      { method: 'POST', body: JSON.stringify(data) }
    ),
  
  updateChapter: (chapterId: string, data: { title?: string; content?: string; isPublished?: boolean }) =>
    request<{ success: boolean; message: string; chapter: Chapter }>(`/novel/author/chapter/${chapterId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  
  deleteChapter: (chapterId: string) =>
    request<{ success: boolean; message: string }>(`/novel/author/chapter/${chapterId}`, {
      method: 'DELETE',
    }),
  
  getChapterForEdit: (chapterId: string) =>
    request<{ chapter: Chapter }>(`/novel/author/chapter/${chapterId}`),
  
  // ========== 管理员接口 ==========
  getPendingApplications: () =>
    request<{ applications: AuthorApplication[] }>('/novel/admin/applications', { silent: true } as any),
  
  reviewApplication: (applicationId: string, status: 'approved' | 'rejected', reviewComment?: string) =>
    request<{ success: boolean; message: string }>(`/novel/admin/applications/${applicationId}/review`, {
      method: 'PUT',
      body: JSON.stringify({ status, reviewComment }),
    }),
};

// ========== 语音房 API ==========
export interface VoiceRoom {
  _id: string;
  name: string;
  description: string;
  category: 'chat' | 'music' | 'game' | 'study' | 'rp';
  creatorId: string;
  creatorName: string;
  creatorAvatar: string;
  creatorAvatarFrame?: string;
  isPublic: boolean;
  isActive: boolean;
  memberCount: number;
  createdAt: string;
}

export const voiceApi = {
  getRooms: () => request<VoiceRoom[]>('/voice/rooms'),
  createRoom: (data: { name: string; description?: string; category?: string; isPublic?: boolean }) =>
    request<VoiceRoom>('/voice/rooms', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  getRoomDetails: (roomId: string) => request<VoiceRoom>(`/voice/rooms/${roomId}`),
  closeRoom: (roomId: string) => request<{ message: string }>(`/voice/rooms/${roomId}`, { method: 'DELETE' }),
  getConfig: (channelName?: string, uid?: number | string) => 
    request<{ appId: string; token: string | null }>(
      channelName && uid !== undefined
        ? `/voice/config?channelName=${encodeURIComponent(channelName)}&uid=${encodeURIComponent(uid.toString())}` 
        : '/voice/config'
    )
};

// ========== 反馈 & Bug 接口 ==========
export interface Feedback {
  _id: string;
  userId?: string | null;
  username: string;
  type: 'bug' | 'suggestion' | 'complaint' | 'other';
  title?: string;
  content: string;
  severity: 'low' | 'medium' | 'high';
  contact?: string;
  status: 'pending' | 'processing' | 'resolved' | 'rejected';
  adminNotes?: string;
  createdAt: string;
}

export const feedbackApi = {
  submitFeedback: (data: {
    type: 'bug' | 'suggestion' | 'complaint' | 'other';
    title?: string;
    content: string;
    severity?: 'low' | 'medium' | 'high';
    contact?: string;
  }) => request<{ success: boolean; message: string; feedback: Feedback }>('/feedback', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  getMyFeedbacks: () => request<{ success: boolean; feedbacks: Feedback[] }>('/feedback/my'),

  adminGetFeedbacks: (params?: { status?: string; type?: string; page?: number; limit?: number }) => {
    let query = '';
    if (params) {
      const parts: string[] = [];
      if (params.status) parts.push(`status=${encodeURIComponent(params.status)}`);
      if (params.type) parts.push(`type=${encodeURIComponent(params.type)}`);
      if (params.page) parts.push(`page=${params.page}`);
      if (params.limit) parts.push(`limit=${params.limit}`);
      if (parts.length > 0) query = `?${parts.join('&')}`;
    }
    return request<{
      success: boolean;
      feedbacks: Feedback[];
      pagination: { total: number; page: number; limit: number; pages: number };
    }>(`/feedback/admin/list${query}`);
  },

  adminUpdateFeedback: (id: string, data: { status?: 'pending' | 'processing' | 'resolved' | 'rejected'; adminNotes?: string }) =>
    request<{ success: boolean; message: string; feedback: Feedback }>(`/feedback/admin/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),

  adminDeleteFeedback: (id: string) =>
    request<{ success: boolean; message: string }>(`/feedback/admin/${id}`, {
      method: 'DELETE'
    })
};

// 导出核心 HTTP 工具与 API 常量供全平台统一调用
export { API_BASE, SERVER_URL, request };
