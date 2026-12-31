// client/src/components/voice/VoiceWatchParty.tsx
// 万物阁语音房同步观影组件：支持 YouTube / B站、3档控播权限、远端同步锁、阈值校准、B站异常安全卸载

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  buildBilibiliEmbedUrl,
  buildYouTubeEmbedUrl,
  resolveWatchPartyUrl,
} from '../../utils/watchPartyParser';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { isTrustedPostMessageOrigin } from '../../utils/originSecurity';
import {
  WATCH_PARTY_AUTO_SEEK_COOLDOWN_MS,
  WATCH_PARTY_DRIFT_THRESHOLD_SECONDS,
  evaluateWatchPartySync,
} from '../../utils/voiceRoomHelpers';
import { computeAuthoritativePlaybackTime } from '../../utils/musicPavilionHelpers';
import { voiceRealtimeService } from '../../services/voiceRealtimeService';
import type { VoiceWatchPartyState, WatchControlMode } from '../../services/voiceTypes';

interface WatchPartyErrorBoundaryProps {
  onError: (err: Error) => void;
  children: React.ReactNode;
}

class WatchPartyErrorBoundary extends React.Component<
  WatchPartyErrorBoundaryProps,
  { hasError: boolean }
> {
  constructor(props: WatchPartyErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export interface VoiceWatchPartyProps {
  watchParty: VoiceWatchPartyState;
  isCreator: boolean;
  isAdmin: boolean;
  isSpeaker: boolean;
  currentUserId: string;
  currentPersonaId?: string;
  currentPersonaName: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onUpdateWatchParty: (patch: Partial<VoiceWatchPartyState>) => Promise<void>;
  onChangeControlMode?: (mode: WatchControlMode) => Promise<void>;
  onSafeCloseLocal: () => void;
}

const CONTROL_MODE_LABELS: Record<WatchControlMode, string> = {
  host_only: '仅房主可点',
  host_and_admin: '房主与房管可点',
  host_admin_speaker: '房主·房管·麦上人可点',
};

const REMOTE_SYNC_LOCK_MS = 1400;
const BILIBILI_LOAD_TIMEOUT_MS = 12000;

function formatTimeSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export const VoiceWatchParty: React.FC<VoiceWatchPartyProps> = ({
  watchParty,
  isCreator,
  isAdmin,
  isSpeaker,
  currentUserId,
  currentPersonaId,
  currentPersonaName,
  isExpanded,
  onToggleExpand,
  onUpdateWatchParty,
  onChangeControlMode,
  onSafeCloseLocal,
}) => {
  const canControl = useMemo(() => {
    if (isCreator) return true;
    if (watchParty.controlMode === 'host_and_admin') return isAdmin;
    if (watchParty.controlMode === 'host_admin_speaker') return isAdmin || isSpeaker;
    return false;
  }, [isAdmin, isCreator, isSpeaker, watchParty.controlMode]);

  const permissionDeniedMessage = useMemo(() => {
    if (watchParty.controlMode === 'host_only') return '当前房间仅限房主可控制同步观影';
    if (watchParty.controlMode === 'host_and_admin') return '当前房间仅限房主和房管可控制同步观影';
    return '当前房间仅限房主、房管和麦上成员可控制同步观影';
  }, [watchParty.controlMode]);

  const { volume: unifiedVolume, isMuted: globalMuted, setVolume: setUnifiedVolume, toggleMute: toggleGlobalMute } =
    useMusicPlayer();
  const [urlInput, setUrlInput] = useState(watchParty.rawUrl || '');
  const [resolving, setResolving] = useState(false);
  const [localTime, setLocalTime] = useState<number>(watchParty.baseTime || 0);
  const [duration, setDuration] = useState<number>(0);
  const [mediaReady, setMediaReady] = useState(false);
  const [bilibiliActive, setBilibiliActive] = useState(true);
  const [safeAlertBanner, setSafeAlertBanner] = useState<string | null>(null);
  const localMuted = globalMuted || unifiedVolume <= 0;

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const remoteSyncLockUntilRef = useRef<number>(0);
  const biliTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safeCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iframeSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastAppliedSigRef = useRef<string>('');
  const lastInfoDeliveryAtRef = useRef<number>(0);
  const localTimeRef = useRef<number>(0);
  const lastAutoSeekAtRef = useRef<number>(0);
  const watchPartyRef = useRef<VoiceWatchPartyState>(watchParty);
  const mediaReadyRef = useRef<boolean>(mediaReady);
  const isUnmountedRef = useRef<boolean>(false);

  useEffect(() => {
    localTimeRef.current = localTime;
  }, [localTime]);

  useEffect(() => {
    watchPartyRef.current = watchParty;
  }, [watchParty]);

  useEffect(() => {
    mediaReadyRef.current = mediaReady;
  }, [mediaReady]);

  useEffect(() => {
    if (watchParty.rawUrl && !resolving) {
      const nextUrl = watchParty.rawUrl;
      queueMicrotask(() => setUrlInput(nextUrl));
    }
  }, [watchParty.rawUrl, resolving]);

  const computeTargetPosition = useCallback((state: VoiceWatchPartyState): number => {
    return computeAuthoritativePlaybackTime({
      baseTime: Number(state.baseTime || 0),
      updatedAt: Number(state.updatedAt || 0),
      isPlaying: Boolean(state.isPlaying),
      nowMs: Date.now(),
      clockOffsetMs: voiceRealtimeService.getServerClockOffsetMs(),
    });
  }, []);

  const clearAllWatchTimers = useCallback(() => {
    if (biliTimeoutRef.current) {
      clearTimeout(biliTimeoutRef.current);
      biliTimeoutRef.current = null;
    }
    if (safeCloseTimerRef.current) {
      clearTimeout(safeCloseTimerRef.current);
      safeCloseTimerRef.current = null;
    }
    if (iframeSyncTimerRef.current) {
      clearTimeout(iframeSyncTimerRef.current);
      iframeSyncTimerRef.current = null;
    }
    if (syncTimerRef.current) {
      clearInterval(syncTimerRef.current);
      syncTimerRef.current = null;
    }
  }, []);

  /**
   * B站异常安全熔断与卸载流程（仅本地收起，绝不广播关闭全房观影以免弱网成员误杀他人画面）：
   * 1) 立即停止并销毁媒体实例与所有同步定时器
   * 2) 弹出清晰友好的安全提示
   * 3) 安全卸载/收起该观影组件，保障语音连麦与页面其余功能完全不受影响
   */
  const safeTeardownBilibiliAndNotify = useCallback(
    (reason: string) => {
      if (isUnmountedRef.current) return;
      clearAllWatchTimers();
      setBilibiliActive(false);
      setMediaReady(false);

      if (iframeRef.current) {
        try {
          iframeRef.current.src = 'about:blank';
        } catch {
          // ignore
        }
      }

      const friendlyMsg = `${reason}。为保护房间通话稳定，已仅在本机安全关闭 B站 播放器，不影响房间内其他成员观看。`;
      setSafeAlertBanner(friendlyMsg);
      toast.error(friendlyMsg, { id: 'bili-safe-teardown', duration: 5000 });

      safeCloseTimerRef.current = setTimeout(() => {
        safeCloseTimerRef.current = null;
        if (!isUnmountedRef.current) {
          onSafeCloseLocal();
        }
      }, 2200);
    },
    [clearAllWatchTimers, onSafeCloseLocal]
  );

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      clearAllWatchTimers();
    };
  }, [clearAllWatchTimers]);

  // 每次切换视频时重置状态并针对 B站 启动超时守卫
  useEffect(() => {
    clearAllWatchTimers();
    queueMicrotask(() => {
      if (isUnmountedRef.current) return;
      setMediaReady(false);
      setSafeAlertBanner(null);

      if (!watchParty.enabled || !watchParty.videoId || !watchParty.platform) {
        setBilibiliActive(false);
        return;
      }

      if (watchParty.platform === 'bilibili') {
        setBilibiliActive(true);
      } else {
        setBilibiliActive(false);
      }
    });

    if (
      watchParty.enabled &&
      watchParty.videoId &&
      watchParty.platform === 'bilibili'
    ) {
      biliTimeoutRef.current = setTimeout(() => {
        if (!isUnmountedRef.current) {
          safeTeardownBilibiliAndNotify('B站 播放器加载超时或当前视频不允许外链嵌入');
        }
      }, BILIBILI_LOAD_TIMEOUT_MS);
    }

    return () => {
      clearAllWatchTimers();
    };
  }, [
    watchParty.enabled,
    watchParty.platform,
    watchParty.videoId,
    watchParty.part,
    clearAllWatchTimers,
    safeTeardownBilibiliAndNotify,
  ]);

  const postYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
        }),
        'https://www.youtube.com'
      );
    } catch {
      // ignore cross-origin postMessage errors
    }
  }, []);

  // 应用远端状态到播放器（加远端同步锁 + 仅误差超阈值才跳转校准，音量与静音由独立 Effect 控制）
  const applyRemoteSyncToPlayer = useCallback(
    (state: VoiceWatchPartyState, forceSeek = false) => {
      if (!state.enabled || !state.videoId || !state.platform) return;
      const targetTime = computeTargetPosition(state);
      const drift = Math.abs(localTimeRef.current - targetTime);

      remoteSyncLockUntilRef.current = Date.now() + REMOTE_SYNC_LOCK_MS;

      if (state.platform === 'youtube') {
        if (!state.isPlaying) {
          postYouTubeCommand('pauseVideo');
        }
        if (forceSeek || drift > WATCH_PARTY_DRIFT_THRESHOLD_SECONDS) {
          lastAutoSeekAtRef.current = Date.now();
          postYouTubeCommand('seekTo', [targetTime, true]);
          setLocalTime(targetTime);
        }
        postYouTubeCommand(state.isPlaying ? 'playVideo' : 'pauseVideo');
      } else {
        // B站外链播放器不支持跨域任意 JS 进度命令，通过时钟基线与阈值校准提示保持同步
        if (forceSeek || drift > WATCH_PARTY_DRIFT_THRESHOLD_SECONDS) {
          lastAutoSeekAtRef.current = Date.now();
          setLocalTime(targetTime);
        }
      }
    },
    [computeTargetPosition, postYouTubeCommand]
  );

  // 实时将统一音量同步至 YouTube 观影播放器
  useEffect(() => {
    if (!mediaReady || !watchParty.enabled || watchParty.platform !== 'youtube') return;
    if (localMuted) {
      postYouTubeCommand('mute');
    } else {
      postYouTubeCommand('unMute');
      postYouTubeCommand('setVolume', [Math.round(unifiedVolume * 100)]);
    }
  }, [localMuted, mediaReady, postYouTubeCommand, unifiedVolume, watchParty.enabled, watchParty.platform]);

  // 监听远端 WatchParty 状态变更并套用同步锁
  useEffect(() => {
    const sig = `${watchParty.platform}:${watchParty.videoId}:${watchParty.part}:${watchParty.isPlaying}:${watchParty.baseTime}:${watchParty.updatedAt}`;
    if (sig === lastAppliedSigRef.current) return;
    lastAppliedSigRef.current = sig;

    if (!watchParty.enabled || !watchParty.videoId) return;
    const targetTime = computeTargetPosition(watchParty);
    queueMicrotask(() => {
      if (!isUnmountedRef.current) {
        setLocalTime(targetTime);
      }
    });
    if (mediaReady) {
      applyRemoteSyncToPlayer(watchParty, true);
    }
  }, [applyRemoteSyncToPlayer, computeTargetPosition, mediaReady, watchParty]);

  // 监听 YouTube IFrame 事件 + 定时误差检查（超过 1.8 秒才校准）
  useEffect(() => {
    if (!watchParty.enabled || !watchParty.videoId) return;

    const handleMessage = (event: MessageEvent) => {
      if (watchParty.platform === 'youtube') {
        if (
          !isTrustedPostMessageOrigin(event.origin, ['youtube.com', 'youtube-nocookie.com'])
        ) {
          return;
        }
        try {
          const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          if (!data || typeof data !== 'object') return;

          if (data.event === 'infoDelivery' && data.info) {
            if (typeof data.info.currentTime === 'number') {
              lastInfoDeliveryAtRef.current = Date.now();
              setLocalTime(data.info.currentTime);
            }
            if (typeof data.info.duration === 'number' && data.info.duration > 0) {
              setDuration(data.info.duration);
            }
            if (data.info.playerState === 1 && !watchPartyRef.current.isPlaying) {
              postYouTubeCommand('pauseVideo');
            }
            // 若远端同步锁生效期间，禁止反向触发同步死循环
            if (Date.now() < remoteSyncLockUntilRef.current) return;
          }

          if (data.event === 'onError') {
            toast.error('当前 YouTube 视频不允许嵌入播放，请更换其他链接');
          }
        } catch {
          // ignore non-JSON message
        }
      } else if (watchParty.platform === 'bilibili') {
        if (!isTrustedPostMessageOrigin(event.origin, ['bilibili.com'])) return;
        try {
          const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          if (data && (data.type === 'error' || data.event === 'error')) {
            safeTeardownBilibiliAndNotify('B站 播放器返回异常状态');
          }
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('message', handleMessage);

    syncTimerRef.current = setInterval(() => {
      const latest = watchPartyRef.current;
      if (!latest.isPlaying || !latest.videoId) return;
      const targetTime = computeTargetPosition(latest);
      const nowMs = Date.now();
      const { shouldSeek } = evaluateWatchPartySync({
        localTime: localTimeRef.current,
        targetTime,
        nowMs,
        lastAutoSeekAtMs: lastAutoSeekAtRef.current,
        driftThresholdSec: WATCH_PARTY_DRIFT_THRESHOLD_SECONDS,
        cooldownMs: WATCH_PARTY_AUTO_SEEK_COOLDOWN_MS,
      });

      if (shouldSeek) {
        lastAutoSeekAtRef.current = nowMs;
        if (latest.platform === 'youtube' && mediaReadyRef.current) {
          remoteSyncLockUntilRef.current = nowMs + REMOTE_SYNC_LOCK_MS;
          postYouTubeCommand('seekTo', [targetTime, true]);
        }
        setLocalTime(targetTime);
      } else if (nowMs - lastInfoDeliveryAtRef.current > 1500) {
        setLocalTime((prev) => prev + 1);
      }
    }, 1000);

    return () => {
      window.removeEventListener('message', handleMessage);
      if (syncTimerRef.current) {
        clearInterval(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [
    computeTargetPosition,
    postYouTubeCommand,
    safeTeardownBilibiliAndNotify,
    watchParty.enabled,
    watchParty.platform,
    watchParty.videoId,
  ]);

  const handleIframeLoad = useCallback(() => {
    if (biliTimeoutRef.current) {
      clearTimeout(biliTimeoutRef.current);
      biliTimeoutRef.current = null;
    }
    setMediaReady(true);

    if (watchParty.platform === 'youtube') {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        try {
          win.postMessage(
            JSON.stringify({
              event: 'listening',
              id: 'omnige-watch-party',
              channel: 'widget',
            }),
            'https://www.youtube.com'
          );
        } catch {
          // ignore
        }
      }
      if (iframeSyncTimerRef.current) {
        clearTimeout(iframeSyncTimerRef.current);
      }
      iframeSyncTimerRef.current = setTimeout(() => {
        iframeSyncTimerRef.current = null;
        if (!isUnmountedRef.current) {
          applyRemoteSyncToPlayer(watchPartyRef.current, true);
        }
      }, 220);
    }
  }, [applyRemoteSyncToPlayer, watchParty.platform]);

  const assertCanControl = (): boolean => {
    if (!canControl) {
      toast(permissionDeniedMessage, { icon: '🔒', id: 'watch-permission-denied' });
      return false;
    }
    return true;
  };

  const handleLoadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assertCanControl()) return;

    try {
      setResolving(true);
      const parsed = await resolveWatchPartyUrl(urlInput);
      if ('error' in parsed) {
        if (urlInput.toLowerCase().includes('bili') || urlInput.toLowerCase().includes('b23')) {
          safeTeardownBilibiliAndNotify(parsed.error);
        } else {
          toast.error(parsed.error);
        }
        return;
      }

      setSafeAlertBanner(null);
      await onUpdateWatchParty({
        enabled: true,
        platform: parsed.data.platform,
        videoId: parsed.data.videoId,
        part: parsed.data.part,
        rawUrl: parsed.data.rawUrl,
        title: parsed.data.title,
        isPlaying: true,
        baseTime: 0,
        updatedBy: {
          userId: currentUserId,
          personaId: currentPersonaId,
          personaName: currentPersonaName,
        },
      });
      toast.success(`已同步切播：${parsed.data.title}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '同步视频失败');
    } finally {
      setResolving(false);
    }
  };

  const handleTogglePlay = async () => {
    if (!assertCanControl() || !watchParty.videoId) return;
    if (Date.now() < remoteSyncLockUntilRef.current) return;

    const currentPos = computeTargetPosition(watchParty);
    const nextPlaying = !watchParty.isPlaying;
    remoteSyncLockUntilRef.current = Date.now() + REMOTE_SYNC_LOCK_MS;

    if (watchParty.platform === 'youtube') {
      postYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
    }

    try {
      await onUpdateWatchParty({
        isPlaying: nextPlaying,
        baseTime: currentPos,
        updatedBy: {
          userId: currentUserId,
          personaId: currentPersonaId,
          personaName: currentPersonaName,
        },
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleSeekTo = async (nextSeconds: number) => {
    if (!assertCanControl() || !watchParty.videoId) return;
    const clamped = Math.max(0, duration > 0 ? Math.min(nextSeconds, duration) : nextSeconds);
    remoteSyncLockUntilRef.current = Date.now() + REMOTE_SYNC_LOCK_MS;
    setLocalTime(clamped);

    if (watchParty.platform === 'youtube') {
      postYouTubeCommand('seekTo', [clamped, true]);
    }

    try {
      await onUpdateWatchParty({
        baseTime: clamped,
        updatedBy: {
          userId: currentUserId,
          personaId: currentPersonaId,
          personaName: currentPersonaName,
        },
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '调整进度失败');
    }
  };

  const handleCloseWatchParty = async () => {
    clearAllWatchTimers();
    if (canControl && watchParty.enabled) {
      await onUpdateWatchParty({
        enabled: false,
        isPlaying: false,
        baseTime: 0,
      }).catch(() => {});
    }
    onSafeCloseLocal();
  };

  const handleToggleLocalMute = () => {
    toggleGlobalMute();
  };

  const embedSrc = useMemo(() => {
    if (!watchParty.enabled || !watchParty.videoId || !watchParty.platform) return '';
    if (watchParty.platform === 'youtube') {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      return buildYouTubeEmbedUrl(watchParty.videoId, origin);
    }
    if (watchParty.platform === 'bilibili' && bilibiliActive) {
      return buildBilibiliEmbedUrl(watchParty.videoId, watchParty.part || 1, localMuted);
    }
    return '';
  }, [bilibiliActive, localMuted, watchParty.enabled, watchParty.part, watchParty.platform, watchParty.videoId]);

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (localTime / duration) * 100)) : 0;

  return (
    <section
      data-unified-ui="true"
      className="rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-700/80 shadow-sm overflow-hidden transition-all"
    >
      {/* 顶部控制条：万物阁清新蓝白标题栏 */}
      <div className="px-3.5 py-2.5 border-b border-sky-100/80 dark:border-slate-800 bg-sky-50/70 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Film className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 truncate max-w-[180px] sm:max-w-[260px]">
                {watchParty.title || '同步观影室（YouTube / B站）'}
              </h3>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-700/60">
                {CONTROL_MODE_LABELS[watchParty.controlMode]}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {watchParty.updatedBy
                ? `最近操控：${watchParty.updatedBy.personaName} · ${watchParty.isPlaying ? '同步播放中' : '已暂停'}`
                : '支持粘贴 YouTube / B站 链接多人实时同步观看'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isCreator && onChangeControlMode && (
            <select
              aria-label="同步观影控播权限"
              value={watchParty.controlMode}
              onChange={(e) => {
                const nextMode = e.target.value as WatchControlMode;
                void onChangeControlMode(nextMode);
              }}
              className="h-9 sm:h-8 px-2.5 rounded-xl text-xs bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-sky-200 dark:border-slate-600 outline-none focus:border-sky-500 cursor-pointer"
            >
              <option value="host_only">仅房主可点</option>
              <option value="host_and_admin">房主+房管可点</option>
              <option value="host_admin_speaker">房主+房管+麦上人可点</option>
            </select>
          )}

          <button
            type="button"
            onClick={onToggleExpand}
            className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] p-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center justify-center transition cursor-pointer"
            title={isExpanded ? '收起剧场模式' : '展开剧场模式'}
          >
            {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleCloseWatchParty}
            className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] p-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-900/30 text-slate-500 hover:text-rose-500 border border-slate-200 dark:border-slate-700 flex items-center justify-center transition cursor-pointer"
            title={canControl ? '关闭同步观影' : '收起观影窗口'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* B站 异常安全提示条 */}
      {safeAlertBanner && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{safeAlertBanner}</span>
        </div>
      )}

      {/* 粘贴链接切视频栏 */}
      <form
        onSubmit={handleLoadUrl}
        className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-white dark:bg-slate-900"
      >
        <div className="relative flex-1 min-w-0">
          <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            disabled={!canControl || resolving}
            placeholder={
              canControl
                ? '粘贴 YouTube / B站 视频链接或 BV 号...'
                : permissionDeniedMessage
            }
            className="w-full h-10 sm:h-9 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400 disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={resolving}
          onClick={() => {
            if (!canControl) {
              toast(permissionDeniedMessage, { icon: '🔒' });
            }
          }}
          className={`h-10 sm:h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
            canControl
              ? 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white shadow-sm'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
          }`}
        >
          {resolving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : !canControl ? (
            <Lock className="w-3.5 h-3.5" />
          ) : null}
          <span>{resolving ? '解析中' : '同步点播'}</span>
        </button>
      </form>

      {/* 视频画面容器 */}
      {watchParty.videoId && watchParty.platform ? (
        <div className="relative bg-slate-950">
          <div
            className={`relative w-full mx-auto transition-all ${
              isExpanded ? 'aspect-video max-h-[52dvh]' : 'aspect-video max-h-[30dvh] sm:max-h-[36dvh]'
            }`}
          >
            <WatchPartyErrorBoundary
              onError={() => safeTeardownBilibiliAndNotify('观影播放器发生内部渲染异常')}
            >
              {embedSrc ? (
                <iframe
                  ref={iframeRef}
                  key={`${watchParty.platform}-${watchParty.videoId}-${watchParty.part}`}
                  src={embedSrc}
                  title={watchParty.title || '同步观影播放器'}
                  className="w-full h-full border-0"
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={handleIframeLoad}
                  onError={() => {
                    if (watchParty.platform === 'bilibili') {
                      safeTeardownBilibiliAndNotify('B站 视频嵌入加载失败');
                    } else {
                      toast.error('YouTube 播放器加载失败，请检查网络连接');
                    }
                  }}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 gap-2 p-4 text-center">
                  <AlertTriangle className="w-7 h-7 text-amber-400" />
                  <p className="text-xs">当前观影面板已安全停止运行</p>
                </div>
              )}
            </WatchPartyErrorBoundary>

            {/* 无控播权限成员的防误触拦截层（提示但不阻止音量和全屏） */}
            {!canControl && (
              <div
                onClick={() => toast(permissionDeniedMessage, { icon: '🔒' })}
                className="absolute inset-0 z-10 cursor-not-allowed bg-transparent"
                title={permissionDeniedMessage}
              />
            )}
          </div>

          {/* 统一万物阁底部控播条 */}
          <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl flex items-center justify-center transition cursor-pointer ${
                  canControl
                    ? 'bg-sky-500 hover:bg-sky-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                }`}
                title={canControl ? (watchParty.isPlaying ? '同步暂停' : '同步播放') : permissionDeniedMessage}
              >
                {watchParty.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => handleSeekTo(localTime - 15)}
                className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
                title="快退 15 秒"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleSeekTo(localTime + 15)}
                className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
                title="快进 15 秒"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 px-1.5">
                {formatTimeSec(localTime)}
                {duration > 0 ? ` / ${formatTimeSec(duration)}` : ''}
              </span>
            </div>

            {/* 进度滑块（YouTube 支持精确拖拽；B站提示外链校准） */}
            <div className="flex-1 min-w-[120px] hidden sm:flex items-center gap-2 px-2">
              <input
                type="range"
                min={0}
                max={Math.max(duration || 300, localTime + 30)}
                value={localTime}
                disabled={!canControl}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setLocalTime(val);
                }}
                onMouseUp={(e) => void handleSeekTo(Number((e.target as HTMLInputElement).value))}
                onTouchEnd={(e) => void handleSeekTo(Number((e.target as HTMLInputElement).value))}
                onKeyUp={(e) => void handleSeekTo(Number((e.target as HTMLInputElement).value))}
                className="w-full accent-sky-500 cursor-pointer disabled:cursor-not-allowed"
                style={{
                  background: `linear-gradient(to right, #0ea5e9 ${progressPct}%, transparent ${progressPct}%)`,
                }}
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleLocalMute}
                className="min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] px-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 text-xs transition cursor-pointer"
                title={localMuted ? '恢复声音' : '静音'}
              >
                {localMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Volume2 className="w-3.5 h-3.5 text-sky-500" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={localMuted ? 0 : unifiedVolume}
                onChange={(e) => setUnifiedVolume(parseFloat(e.target.value))}
                aria-label="同步观影统一音量"
                className="w-20 sm:w-24 h-1.5 accent-sky-500 cursor-pointer"
              />
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums w-8 text-right shrink-0">
                {Math.round((localMuted ? 0 : unifiedVolume) * 100)}%
              </span>

              {!canControl && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <Users className="w-3 h-3" />
                  <span>同步观看中</span>
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="px-4 py-6 bg-slate-50/70 dark:bg-slate-900/50 text-center flex flex-col items-center justify-center gap-1.5">
          <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
            同步观影已就绪 · 粘贴链接即可一起看
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            支持 YouTube 精确进度同步，以及 B站（BV号 / b23.tv）安全托管播放
          </p>
        </div>
      )}
    </section>
  );
};

export default VoiceWatchParty;
