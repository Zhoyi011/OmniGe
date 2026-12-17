// client/src/contexts/AFKContext.tsx
import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { isCapacitorNative } from '../lib/supabase';
import { shouldSuppressPrivacyLockForPip } from '../utils/pipHelpers';

// 配置
export const AFK_CONFIG = {
  TIMEOUT_MS: 5 * 60 * 1000, // 5 分钟无操作进入 AFK
  ...(import.meta.env.DEV && { TIMEOUT_MS: 3 * 60 * 1000 }), // 开发环境 3 分钟
};

// 全局禁用标志（用于特定沉浸式场景，可临时禁用 AFK）
let globalAFKDisabled = false;

export const setGlobalAFKDisabled = (disabled: boolean) => {
  globalAFKDisabled = disabled;
  console.log(`🚫 [AFK] 全局禁用状态: ${disabled ? '已禁用' : '已启用'}`);
};

interface AFKContextType {
  isAFK: boolean;
  isReady: boolean;
  afkEligible: boolean;
  setAFKEligible: (eligible: boolean) => void;
  lastActivityTime: Date | null;
  afkDuration: number;
  resetTimer: () => void;
  setCustomTimeout: (seconds: number) => void;
  afkPassword: string;
  setAFKPassword: (password: string) => void;
  afkPasswordEnabled: boolean;
  setAFKPasswordEnabled: (enabled: boolean) => void;
  unlockAFK: (password: string) => boolean;
  enterAFKManually: () => void;
  pipSuppressed: boolean;
  setPipSuppressed: (suppressed: boolean) => void;
  // 🆕 iOS 播放相关
  requestIOSPlayback: () => void;
  showIOSPlayButton: boolean;
  setShowIOSPlayButton: (show: boolean) => void;
}

const AFKContext = createContext<AFKContextType | undefined>(undefined);

const MIN_AFK_MINUTES = 1;
const MAX_AFK_MINUTES = 120;
const MIN_AFK_MS = 10 * 1000;

const parseAfkTimeoutMs = (raw: string | null, fallbackMs: number): { ms: number; normalizedMinutes: number | null } => {
  if (!raw) return { ms: fallbackMs, normalizedMinutes: null };
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ms: fallbackMs, normalizedMinutes: null };
  }
  // 兼容历史遗留：早期版本可能写入过秒数（如 300），统一归一化为分钟 [1, 120]
  const rawMinutes = parsed > MAX_AFK_MINUTES ? Math.round(parsed / 60) : Math.round(parsed);
  const clampedMinutes = Math.max(MIN_AFK_MINUTES, Math.min(MAX_AFK_MINUTES, rawMinutes));
  return {
    ms: clampedMinutes * 60 * 1000,
    normalizedMinutes: parsed > MAX_AFK_MINUTES ? clampedMinutes : null,
  };
};

export const useAFK = () => {
  const context = useContext(AFKContext);
  if (!context) {
    throw new Error('useAFK must be used within AFKProvider');
  }
  return context;
};

interface AFKProviderProps {
  children: React.ReactNode;
  timeoutMs?: number;
}

type Timer = ReturnType<typeof setTimeout>;

const getInitialAfkConfig = (fallbackMs: number) => {
  try {
    const savedPassword = localStorage.getItem('afkPassword') || '1234';
    const savedEnabled = localStorage.getItem('afkPasswordEnabled');
    const savedTimeout = localStorage.getItem('afkTimeout');
    const { ms, normalizedMinutes } = parseAfkTimeoutMs(savedTimeout, fallbackMs);
    if (normalizedMinutes !== null) {
      localStorage.setItem('afkTimeout', normalizedMinutes.toString());
    }
    return {
      password: savedPassword,
      passwordEnabled: savedEnabled === 'true',
      timeoutMs: ms,
    };
  } catch {
    return {
      password: '1234',
      passwordEnabled: false,
      timeoutMs: fallbackMs,
    };
  }
};

export const AFKProvider: React.FC<AFKProviderProps> = ({ children, timeoutMs = AFK_CONFIG.TIMEOUT_MS }) => {
  const [initialConfig] = useState(() => getInitialAfkConfig(timeoutMs));
  const [isAFK, setIsAFK] = useState(false);
  const [isReady] = useState(true);
  const [afkEligible, setAfkEligibleState] = useState(false);
  const [afkDuration, setAfkDuration] = useState(0);
  const [customTimeout, setCustomTimeout] = useState(initialConfig.timeoutMs);
  const [afkPassword, setAfkPassword] = useState(initialConfig.password);
  const [afkPasswordEnabled, setAfkPasswordEnabled] = useState(initialConfig.passwordEnabled);
  const [pipSuppressed, setPipSuppressedState] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    shouldSuppressPrivacyLockForPip({
      isPipMode: false,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      isNativePlatform: isCapacitorNative(),
    })
  );
  
  // 🆕 iOS 播放按钮状态
  const [showIOSPlayButton, setShowIOSPlayButton] = useState(false);
  
  // 使用 ref 存储最新值，避免闭包问题
  const isAFKRef = useRef(isAFK);
  const isReadyRef = useRef(isReady);
  const afkEligibleRef = useRef(afkEligible);
  const pipSuppressedRef = useRef(pipSuppressed);
  const timerRef = useRef<Timer | null>(null);
  const afkStartTimeRef = useRef<number | null>(null);
  const resetTimerRef = useRef<() => void>(() => {});
  
  // 同步 ref
  useEffect(() => {
    isAFKRef.current = isAFK;
  }, [isAFK]);

  useEffect(() => {
    isReadyRef.current = isReady;
  }, [isReady]);

  useEffect(() => {
    afkEligibleRef.current = afkEligible;
  }, [afkEligible]);

  useEffect(() => {
    pipSuppressedRef.current = pipSuppressed;
  }, [pipSuppressed]);

  // 进入 AFK 的函数
  const enterAFK = useCallback(() => {
    if (!isReadyRef.current || !afkEligibleRef.current || pipSuppressedRef.current) {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      shouldSuppressPrivacyLockForPip({
        isPipMode: false,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        isNativePlatform: isCapacitorNative(),
      })
    ) {
      return;
    }
    // 检查全局禁用标志
    if (globalAFKDisabled) {
      console.log('⏸️ [AFK] 全局禁用中，跳过自动进入');
      return;
    }
    if (isAFKRef.current) return;
    
    console.log('🔴 [AFK] 用户长时间无操作，进入 AFK');
    setIsAFK(true);
    afkStartTimeRef.current = Date.now();
    
    // 清除计时器，避免重复触发
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // 手动进入 AFK
  const enterAFKManually = useCallback(() => {
    if (!isReadyRef.current || !afkEligibleRef.current || pipSuppressedRef.current) {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      shouldSuppressPrivacyLockForPip({
        isPipMode: false,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        isNativePlatform: isCapacitorNative(),
      })
    ) {
      return;
    }
    // 检查全局禁用标志
    if (globalAFKDisabled) {
      console.log('⏸️ [AFK] 全局禁用中，无法手动进入');
      return;
    }
    if (isAFKRef.current) return;
    
    console.log('🔴 [AFK] 用户手动进入 AFK');
    setIsAFK(true);
    afkStartTimeRef.current = Date.now();
    
    // 清除计时器，避免自动进入重复触发
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // 🆕 请求 iOS 播放（由外部调用，如手动进入后或点击按钮）
  const requestIOSPlayback = useCallback(() => {
    console.log('📱 [AFK] 请求 iOS 播放视频');
    setShowIOSPlayButton(false);
    // 触发自定义事件，让 AFKScreen 响应
    window.dispatchEvent(new CustomEvent('requestIOSVideoPlay'));
  }, []);

  // 退出 AFK 的函数
  const exitAFK = useCallback(() => {
    if (!isAFKRef.current) return;
    
    console.log('🟢 [AFK] 用户恢复活动，退出 AFK');
    setIsAFK(false);
    afkStartTimeRef.current = null;
    setAfkDuration(0);
    setShowIOSPlayButton(false); // 🆕 退出时隐藏播放按钮
  }, []);

  // 解锁 AFK（需要密码验证）
  const unlockAFK = useCallback((password: string): boolean => {
    if (!afkPasswordEnabled) {
      exitAFK();
      return true;
    }
    if (password === afkPassword) {
      exitAFK();
      return true;
    }
    return false;
  }, [afkPassword, afkPasswordEnabled, exitAFK]);

  // 重置计时器（用户活动时调用）
  const resetTimer = useCallback(() => {
    // 清除旧计时器
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    // 未就绪、未登录/不允许、正在 AFK、处于 PiP 模式或全局禁用时，不启动自动锁定计时器
    if (
      !isReadyRef.current ||
      !afkEligibleRef.current ||
      isAFKRef.current ||
      pipSuppressedRef.current ||
      globalAFKDisabled
    ) {
      return;
    }

    const safeTimeoutMs = Number.isFinite(customTimeout) && customTimeout >= MIN_AFK_MS
      ? customTimeout
      : AFK_CONFIG.TIMEOUT_MS;

    timerRef.current = setTimeout(() => {
      enterAFK();
    }, safeTimeoutMs);
  }, [customTimeout, enterAFK]);

  useEffect(() => {
    resetTimerRef.current = resetTimer;
  }, [resetTimer]);

  const setPipSuppressed = useCallback((suppressed: boolean) => {
    pipSuppressedRef.current = suppressed;
    setPipSuppressedState(suppressed);
    if (suppressed) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (isAFKRef.current) {
        isAFKRef.current = false;
        setIsAFK(false);
        afkStartTimeRef.current = null;
        setAfkDuration(0);
        setShowIOSPlayButton(false);
      }
    } else {
      resetTimerRef.current();
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let playerPipActive = false;

    const syncSuppressed = () => {
      setPipSuppressed(
        shouldSuppressPrivacyLockForPip({
          isPipMode: playerPipActive,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          isNativePlatform: isCapacitorNative(),
        })
      );
    };

    const handlePlayerPipChange = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      playerPipActive = Boolean(detail?.active);
      syncSuppressed();
    };

    window.addEventListener('omnige:pip-active-change', handlePlayerPipChange);
    window.addEventListener('resize', syncSuppressed);
    return () => {
      window.removeEventListener('omnige:pip-active-change', handlePlayerPipChange);
      window.removeEventListener('resize', syncSuppressed);
    };
  }, [setPipSuppressed]);

  const setAFKEligible = useCallback((eligible: boolean) => {
    setAfkEligibleState(eligible);
    if (!eligible) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (isAFKRef.current) {
        setIsAFK(false);
        afkStartTimeRef.current = null;
        setAfkDuration(0);
        setShowIOSPlayButton(false);
      }
    }
  }, []);

  // 就绪、PiP 状态或超时配置变更时重新装载空闲计时器
  useEffect(() => {
    if (isReady && afkEligible && !isAFK && !pipSuppressed) {
      resetTimer();
    } else if ((!isReady || !afkEligible || pipSuppressed) && timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [isReady, afkEligible, isAFK, pipSuppressed, customTimeout, resetTimer]);

  // 监听用户活动及页面可见性恢复（通过 resetTimerRef 始终调用最新逻辑）
  useEffect(() => {
    const events = [
      'mousedown', 'mousemove', 'click', 'scroll',
      'keydown', 'keypress', 'touchstart', 'touchmove',
      'wheel', 'pointerdown'
    ];
    
    const handleActivity = () => {
      resetTimerRef.current();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !isAFKRef.current) {
        resetTimerRef.current();
      }
    };
    
    events.forEach(event => {
      window.addEventListener(event, handleActivity, { passive: true });
    });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      events.forEach(event => {
        window.removeEventListener(event, handleActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // 更新 AFK 持续时间
  useEffect(() => {
    if (isAFK && afkStartTimeRef.current) {
      const interval = setInterval(() => {
        if (isAFKRef.current && afkStartTimeRef.current) {
          const duration = Math.floor((Date.now() - afkStartTimeRef.current) / 1000);
          setAfkDuration(duration);
        }
      }, 1000);
      return () => clearInterval(interval);
    } else {
      setAfkDuration(0);
    }
  }, [isAFK]);

  // 🆕 进入 AFK 后检查是否需要显示 iOS 播放按钮
  useEffect(() => {
    if (!isAFK || !isReady || !afkEligible) return;
    // 延迟一点检查视频是否真的在播放
    const checkTimer = setTimeout(() => {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      if (isIOS) {
        // 检查是否有视频在播放
        const videos = document.querySelectorAll('video');
        const anyPlaying = Array.from(videos).some(v => !v.paused && v.currentTime > 0);
        if (!anyPlaying) {
          console.log('📱 [AFK] iOS 视频未自动播放，显示播放按钮');
          setShowIOSPlayButton(true);
        }
      }
    }, 1500);

    return () => clearTimeout(checkTimer);
  }, [isAFK, isReady, afkEligible]);

  // 设置自定义超时时间（入参为秒；持久化统一以分钟存储，避免单位错乱）
  const setCustomTimeoutHandler = useCallback((seconds: number) => {
    const safeSeconds = Number.isFinite(seconds) && seconds >= 60
      ? seconds
      : AFK_CONFIG.TIMEOUT_MS / 1000;
    const minutes = Math.max(MIN_AFK_MINUTES, Math.min(MAX_AFK_MINUTES, Math.round(safeSeconds / 60)));
    const newTimeoutMs = minutes * 60 * 1000;
    setCustomTimeout(newTimeoutMs);
    try {
      localStorage.setItem('afkTimeout', minutes.toString());
    } catch {
      // ignore storage errors
    }
  }, []);

  // 设置 AFK 密码
  const setAFKPasswordHandler = useCallback((password: string) => {
    setAfkPassword(password);
    localStorage.setItem('afkPassword', password);
  }, []);

  // 设置 AFK 密码启用状态
  const setAFKPasswordEnabledHandler = useCallback((enabled: boolean) => {
    setAfkPasswordEnabled(enabled);
    localStorage.setItem('afkPasswordEnabled', String(enabled));
  }, []);

  return (
    <AFKContext.Provider value={{
      isAFK,
      isReady,
      afkEligible,
      setAFKEligible,
      lastActivityTime: null,
      afkDuration,
      resetTimer,
      setCustomTimeout: setCustomTimeoutHandler,
      afkPassword,
      setAFKPassword: setAFKPasswordHandler,
      afkPasswordEnabled,
      setAFKPasswordEnabled: setAFKPasswordEnabledHandler,
      unlockAFK,
      enterAFKManually,
      pipSuppressed,
      setPipSuppressed,
      // 🆕 iOS 播放相关
      requestIOSPlayback,
      showIOSPlayButton,
      setShowIOSPlayButton,
    }}>
      {children}
    </AFKContext.Provider>
  );
};