// client/src/components/common/LyricsDocumentPipHost.tsx
// 桌面端 Document Picture-in-Picture（PiP）置顶歌词挂起小窗宿主：
// 1. 仅在安全上下文 + 桌面端 + 浏览器支持 window.documentPictureInPicture 时启用
// 2. 必须由用户手势触发打开；自动同步主文档样式与深浅主题
// 3. 严格只读：仅读取已有缓存/已存歌词，绝不触发新的 AI 或外网检索
// 4. 随队列自动切歌无缝刷新封面、歌名/歌手、进度条与同步高亮歌词

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Disc3, Music2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import {
  useMusicPavilionClock,
  useMusicPavilionPlayback,
} from '../../contexts/MusicPavilionPlaybackContext';
import {
  LyricsPipContext,
  type LyricsPipContextValue,
} from '../../contexts/lyricsPipContextShared';
import { useResponsive } from '../../hooks/useResponsive';
import { useI18n } from '../../i18n/i18nContextShared';
import { isCapacitorNative } from '../../lib/supabase';
import {
  buildCanonicalTrackIdentity,
  getCloudLyrics,
  getLocalLyrics,
  subscribeLyricsUpdates,
} from '../../services/lyricsCacheService';
import { storedRecordToLyricsResponse } from '../../services/lyricsApi';
import { doesLyricsRecordMatchTrack } from '../../utils/musicSearchHelpers';
import {
  computeAfkProgressPercent,
  findActiveAfkLyricIndex,
  formatAfkClock,
  hasDisplayableAfkLyrics,
  type AfkCachedLyricsPayload,
} from '../../utils/afkHelpers';
import {
  closeDocumentPipWindow,
  observeDocumentThemeAndStyles,
  openDocumentPipWindow,
} from '../../utils/documentPipHelper';
import {
  detectLyricsDocumentPipSupport,
  formatLyricsPipWindowTitle,
  LYRICS_PIP_DEFAULT_HEIGHT,
  LYRICS_PIP_DEFAULT_WIDTH,
  resolveLyricsPipTrack,
  type LyricsPipTrackSnapshot,
} from '../../utils/lyricsPipHelpers';

function recordToPipLyrics(
  record: NonNullable<Awaited<ReturnType<typeof getLocalLyrics>>>
): AfkCachedLyricsPayload | null {
  const parsed = storedRecordToLyricsResponse(record);
  if (parsed.isSynced && parsed.lines.length > 0) {
    return {
      status: 'synced',
      lines: parsed.lines,
      plainText: parsed.plain || '',
      normalizedTitle: parsed.normalizedTitle,
      normalizedArtist: parsed.normalizedArtist,
    };
  }
  if (parsed.plain && parsed.plain.trim().length > 0) {
    return {
      status: 'static',
      lines: [],
      plainText: parsed.plain.trim(),
      normalizedTitle: parsed.normalizedTitle,
      normalizedArtist: parsed.normalizedArtist,
    };
  }
  return null;
}

interface LyricsPipContentProps {
  track: LyricsPipTrackSnapshot | null;
  onReturnToMain: () => void;
  onClose: () => void;
}

const LyricsPipWindowContent: React.FC<LyricsPipContentProps> = ({
  track,
  onReturnToMain,
  onClose,
}) => {
  const { t } = useI18n();
  const [loadedLyricsState, setLoadedLyricsState] = useState<{
    trackKey: string;
    lyrics: AfkCachedLyricsPayload | null;
  }>({ trackKey: '', lyrics: null });
  const [failedCoverUrl, setFailedCoverUrl] = useState('');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const trackIdentity = useMemo(
    () => (track ? buildCanonicalTrackIdentity(track.identity) : null),
    [track]
  );

  // 仅读取已有缓存/已存歌词，严禁在小窗内自动发起新的检索
  useEffect(() => {
    if (!track || !trackIdentity) return undefined;
    if (hasDisplayableAfkLyrics(track.preloadedLyrics)) return undefined;

    let cancelled = false;
    const currentKey = track.trackKey;

    const readCachedOnly = async () => {
      try {
        const localHit = await getLocalLyrics(trackIdentity, track.identity);
        if (cancelled) return;
        if (localHit) {
          const parsedLocal = recordToPipLyrics(localHit);
          if (parsedLocal) {
            setLoadedLyricsState({ trackKey: currentKey, lyrics: parsedLocal });
            return;
          }
        }

        const cloudHit = await getCloudLyrics(trackIdentity);
        if (cancelled) return;
        if (cloudHit) {
          const parsedCloud = recordToPipLyrics(cloudHit);
          if (parsedCloud) {
            setLoadedLyricsState({ trackKey: currentKey, lyrics: parsedCloud });
            return;
          }
        }
      } catch {
        // 缓存读取异常时静默回退无歌词占位提示
      }

      if (!cancelled) {
        setLoadedLyricsState({ trackKey: currentKey, lyrics: null });
      }
    };

    void readCachedOnly();

    const unsubscribe = subscribeLyricsUpdates(({ trackKey: updatedKey, metaKey, record }) => {
      const matched =
        updatedKey === trackIdentity.trackKey ||
        Boolean(metaKey && trackIdentity.candidateMetaKeys.includes(metaKey)) ||
        doesLyricsRecordMatchTrack(track.identity, record);
      if (!matched) return;
      const parsed = recordToPipLyrics(record);
      if (parsed && !cancelled) {
        setLoadedLyricsState({ trackKey: currentKey, lyrics: parsed });
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [track, trackIdentity]);

  const effectiveLyrics = track
    ? hasDisplayableAfkLyrics(track.preloadedLyrics)
      ? track.preloadedLyrics
      : loadedLyricsState.trackKey === track.trackKey
        ? loadedLyricsState.lyrics
        : null
    : null;

  const isSynced = Boolean(
    effectiveLyrics && effectiveLyrics.status === 'synced' && effectiveLyrics.lines.length > 0
  );
  const isStatic = Boolean(
    effectiveLyrics && effectiveLyrics.status === 'static' && effectiveLyrics.plainText.trim().length > 0
  );

  const activeIndex = useMemo(() => {
    if (!track || !isSynced || !effectiveLyrics) return -1;
    return findActiveAfkLyricIndex(effectiveLyrics.lines, track.currentTime);
  }, [effectiveLyrics, isSynced, track]);

  useEffect(() => {
    if (!isSynced || activeIndex < 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-pip-lyric-index="${activeIndex}"]`);
    if (!activeEl) return;
    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [activeIndex, isSynced]);

  const coverUrl =
    track && track.coverUrl && failedCoverUrl !== track.coverUrl ? track.coverUrl : '';
  const progressPct = track ? computeAfkProgressPercent(track.currentTime, track.duration) : 0;

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden bg-slate-950 text-white select-none">
      {/* 背景模糊封面 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => {
              if (track?.coverUrl) setFailedCoverUrl(track.coverUrl);
            }}
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl saturate-150 opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-sky-950/90 to-indigo-950/85" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/60 to-slate-950/85 backdrop-blur-2xl" />
      </div>

      {/* 顶部小窗操作栏 */}
      <div className="relative z-10 shrink-0 px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-white/10 bg-slate-950/35 backdrop-blur-xl">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              track?.isPlaying ? 'bg-sky-300 animate-pulse' : 'bg-white/35'
            }`}
          />
          <span className="text-[11px] font-medium text-white/75 truncate">
            {t('lyricsPip.title', '歌词小窗')}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onReturnToMain}
            title={t('lyricsPip.returnMain', '返回主窗口')}
            aria-label={t('lyricsPip.returnMain', '返回主窗口')}
            className="min-h-[30px] px-2.5 rounded-xl bg-white/12 hover:bg-white/22 border border-white/18 text-[11px] font-medium text-white/90 inline-flex items-center gap-1 transition cursor-pointer"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{t('lyricsPip.returnMainShort', '主窗')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title={t('lyricsPip.closeWindow', '关闭歌词小窗')}
            aria-label={t('lyricsPip.closeWindow', '关闭歌词小窗')}
            className="min-h-[30px] min-w-[30px] rounded-xl bg-white/10 hover:bg-rose-500/35 border border-white/16 text-white/85 inline-flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 曲目信息与只读进度 */}
      {track ? (
        <>
          <div className="relative z-10 shrink-0 px-4 pt-3.5 pb-3 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl overflow-hidden shrink-0 ring-1 ring-white/20 bg-slate-900/70 shadow-lg">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedCoverUrl(track.coverUrl)}
                    className="w-full h-full object-cover"
                    draggable={false}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-900/80 to-indigo-950/90">
                    <Disc3 className="w-6 h-6 text-sky-200/75" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{track.title}</p>
                <p className="text-xs text-white/70 truncate mt-0.5">{track.artist}</p>
              </div>
            </div>

            <div className="mt-3 select-none pointer-events-none">
              <div
                role="progressbar"
                aria-label={t('afk.readonlyProgress', '当前播放进度（只读）')}
                aria-valuemin={0}
                aria-valuemax={Math.round(track.duration)}
                aria-valuenow={Math.round(Math.min(track.currentTime, track.duration || track.currentTime))}
                className="w-full h-1.5 rounded-full bg-white/18 overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-300 via-cyan-200 to-white transition-[width] duration-300 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-white/60 tabular-nums">
                <span>{formatAfkClock(track.currentTime)}</span>
                <span>{track.duration > 0 ? formatAfkClock(track.duration) : '--:--'}</span>
              </div>
            </div>
          </div>

          {/* 歌词展示区（仅缓存/已存歌词） */}
          <div
            ref={scrollContainerRef}
            className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 py-6 text-center [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
          >
            {isSynced && effectiveLyrics ? (
              <div className="flex flex-col gap-3.5 py-6">
                {effectiveLyrics.lines.map((line, idx) => {
                  const isActive = idx === activeIndex;
                  const isPassed = activeIndex >= 0 && idx < activeIndex;
                  return (
                    <p
                      key={`${line.time}-${idx}`}
                      data-pip-lyric-index={idx}
                      className={`leading-relaxed transition-all duration-300 break-words ${
                        isActive
                          ? 'text-base sm:text-lg font-bold text-white scale-[1.03] drop-shadow-[0_2px_12px_rgba(255,255,255,0.22)]'
                          : isPassed
                            ? 'text-sm font-medium text-white/42'
                            : 'text-sm font-medium text-white/60'
                      }`}
                    >
                      {line.text}
                    </p>
                  );
                })}
              </div>
            ) : isStatic && effectiveLyrics ? (
              <div className="whitespace-pre-line text-sm leading-loose text-white/85 break-words py-2">
                {effectiveLyrics.plainText}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-white/55 px-2">
                <Music2 className="w-7 h-7 text-sky-200/50" />
                <p className="text-xs leading-relaxed">
                  {t('lyricsPip.noCachedLyrics', '暂无已存歌词，可在主窗口手动查找后自动同步至此')}
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-2 text-white/55 px-4 text-center">
          <Disc3 className="w-8 h-8 text-sky-200/45" />
          <p className="text-xs">{t('lyricsPip.noTrack', '当前暂无播放中的曲目')}</p>
        </div>
      )}
    </div>
  );
};

export const LyricsPipProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isMobile, isTablet } = useResponsive();
  const { t } = useI18n();
  const musicPlayer = useMusicPlayer();
  const pavilionPlayback = useMusicPavilionPlayback();
  const pavilionClock = useMusicPavilionClock();

  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const pipOpeningRef = useRef(false);
  const cleanupObserverRef = useRef<(() => void) | null>(null);
  const pageHideHandlerRef = useRef<(() => void) | null>(null);

  const canUseLyricsPip = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const win = window as Window & {
      documentPictureInPicture?: { requestWindow?: unknown };
    };
    return detectLyricsDocumentPipSupport({
      hasWindow: true,
      isSecureContext: Boolean(window.isSecureContext),
      hasDocumentPipApi: typeof win.documentPictureInPicture?.requestWindow === 'function',
      isNative: isCapacitorNative(),
      isMobile: isMobile && !isTablet,
    }).supported;
  }, [isMobile, isTablet]);

  const activeTrack = useMemo(
    () =>
      resolveLyricsPipTrack({
        pavilionTrack: pavilionPlayback.currentTrack,
        pavilionIsPlaying: Boolean(pavilionPlayback.roomState?.isPlaying),
        pavilionCurrentTime: pavilionClock.playbackTime,
        pavilionDuration: pavilionClock.duration,
        playerTrack: musicPlayer.currentTrack,
        playerIsPlaying: musicPlayer.isPlaying,
        playerCurrentTime: musicPlayer.currentTime,
        playerDuration: musicPlayer.duration,
        playerLyrics: musicPlayer.lyricsState,
      }),
    [
      musicPlayer.currentTime,
      musicPlayer.currentTrack,
      musicPlayer.duration,
      musicPlayer.isPlaying,
      musicPlayer.lyricsState,
      pavilionClock.duration,
      pavilionClock.playbackTime,
      pavilionPlayback.currentTrack,
      pavilionPlayback.roomState?.isPlaying,
    ]
  );

  const activeTrackTitleRef = useRef<string>('');
  useEffect(() => {
    activeTrackTitleRef.current = activeTrack?.title || '';
  }, [activeTrack?.title]);

  const detachPipListeners = useCallback((win: Window | null) => {
    if (cleanupObserverRef.current) {
      cleanupObserverRef.current();
      cleanupObserverRef.current = null;
    }
    if (win && pageHideHandlerRef.current) {
      try {
        win.removeEventListener('pagehide', pageHideHandlerRef.current);
      } catch {
        // ignore closed window
      }
    }
    pageHideHandlerRef.current = null;
  }, []);

  const closeLyricsPip = useCallback(() => {
    const win = pipWindowRef.current;
    detachPipListeners(win);
    pipWindowRef.current = null;
    setPipWindow(null);
    closeDocumentPipWindow(win);
  }, [detachPipListeners]);

  const openLyricsPip = useCallback(async () => {
    if (!canUseLyricsPip || pipOpeningRef.current) return;
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.focus();
      } catch {
        // ignore
      }
      return;
    }

    pipOpeningRef.current = true;
    try {
      const win = await openDocumentPipWindow({
        width: LYRICS_PIP_DEFAULT_WIDTH,
        height: LYRICS_PIP_DEFAULT_HEIGHT,
        rawTitle: formatLyricsPipWindowTitle(activeTrackTitleRef.current),
      });

      const handlePageHide = () => {
        detachPipListeners(win);
        if (pipWindowRef.current === win) {
          pipWindowRef.current = null;
          setPipWindow(null);
        }
      };

      pageHideHandlerRef.current = handlePageHide;
      win.addEventListener('pagehide', handlePageHide, { once: true });
      cleanupObserverRef.current = observeDocumentThemeAndStyles(document, win.document);

      pipWindowRef.current = win;
      setPipWindow(win);
    } catch {
      toast.error(t('lyricsPip.openFailed', '打开歌词小窗失败，请确认当前浏览器允许文档画中画'));
    } finally {
      pipOpeningRef.current = false;
    }
  }, [canUseLyricsPip, detachPipListeners, t]);

  const toggleLyricsPip = useCallback(async () => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      closeLyricsPip();
      return;
    }
    await openLyricsPip();
  }, [closeLyricsPip, openLyricsPip]);

  const handleReturnToMain = useCallback(() => {
    try {
      window.focus();
    } catch {
      // ignore focus restrictions
    }
    closeLyricsPip();
  }, [closeLyricsPip]);

  // 切歌时同步更新小窗标题
  useEffect(() => {
    const win = pipWindowRef.current;
    if (!win || win.closed) return;
    try {
      win.document.title = formatLyricsPipWindowTitle(activeTrack?.title);
    } catch {
      // ignore closed window
    }
  }, [activeTrack?.title, pipWindow]);

  // 主页面卸载或关闭时彻底清理小窗与监听，无内存泄漏
  useEffect(() => {
    const handleMainUnload = () => {
      const win = pipWindowRef.current;
      detachPipListeners(win);
      pipWindowRef.current = null;
      closeDocumentPipWindow(win);
    };
    window.addEventListener('beforeunload', handleMainUnload);
    return () => {
      window.removeEventListener('beforeunload', handleMainUnload);
      handleMainUnload();
    };
  }, [detachPipListeners]);

  const contextValue = useMemo<LyricsPipContextValue>(
    () => ({
      canUseLyricsPip,
      isLyricsPipOpen: Boolean(pipWindow && !pipWindow.closed),
      openLyricsPip,
      closeLyricsPip,
      toggleLyricsPip,
    }),
    [canUseLyricsPip, closeLyricsPip, openLyricsPip, pipWindow, toggleLyricsPip]
  );

  return (
    <LyricsPipContext.Provider value={contextValue}>
      {children}
      {pipWindow && !pipWindow.closed && pipWindow.document?.body
        ? createPortal(
            <LyricsPipWindowContent
              track={activeTrack}
              onReturnToMain={handleReturnToMain}
              onClose={closeLyricsPip}
            />,
            pipWindow.document.body
          )
        : null}
    </LyricsPipContext.Provider>
  );
};

export default LyricsPipProvider;
