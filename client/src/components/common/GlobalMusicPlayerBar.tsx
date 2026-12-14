// client/src/components/common/GlobalMusicPlayerBar.tsx
import React, { useEffect, useRef, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Play,
  Pause,
  X,
  MessageSquareReply,
  ListMusic,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ExternalLink,
  Disc3,
  Video,
  Sparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { extractYouTubeVideoId, extractBilibiliBvid } from '../../services/musicApi';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { openLink } from '../../utils/openLink';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const GlobalMusicPlayerBar: React.FC = () => {
  const location = useLocation();
  const { isKeyboardOpen } = useKeyboardHeight();
  const lyricsViewportRef = useRef<HTMLDivElement>(null);

  const {
    currentTrack,
    origin,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    isLyricsOpen,
    isVideoOpen,
    isMinimized,
    lyricsState,
    activeLyricIndex,
    canReturnToOrigin,
    audioRef,
    iframeRef,
    togglePlayPause,
    seekTo,
    stopAndClose,
    setLyricsOpen,
    toggleLyricsOpen,
    toggleVideoOpen,
    setMinimized,
    retryLyrics,
    returnToOrigin,
    notifyIframeLoaded,
    reportTimeAndDuration,
  } = useMusicPlayer();

  // Auto-scroll active lyric line smoothly into center when drawer is open
  useEffect(() => {
    if (!isLyricsOpen || isMinimized || lyricsState.status !== 'synced' || activeLyricIndex < 0) return;
    const container = lyricsViewportRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-lyric-index="${activeLyricIndex}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex, isLyricsOpen, isMinimized, lyricsState.status]);

  // Persistent embed URL computation (keyed solely by track videoUrl/platform/id so mode toggles NEVER reload media)
  const trackId = currentTrack?.id;
  const trackPlatform = currentTrack?.platform;
  const trackVideoUrl = currentTrack?.videoUrl;

  const embedConfig = useMemo(() => {
    if (!trackVideoUrl || !trackPlatform) return null;
    if (trackPlatform === 'youtube') {
      const ytId = extractYouTubeVideoId(trackVideoUrl) || trackId;
      if (!ytId) return null;
      const originParam =
        typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';
      return {
        kind: 'iframe' as const,
        key: `yt-${ytId}`,
        src: `https://www.youtube.com/embed/${ytId}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1&origin=${originParam}`,
        canExpandVideo: true,
      };
    }
    if (trackPlatform === 'bilibili') {
      const bvid = extractBilibiliBvid(trackVideoUrl) || trackId;
      if (!bvid) return null;
      return {
        kind: 'iframe' as const,
        key: `bili-${bvid}`,
        src: `https://www.bilibili.com/blackboard/html5mobileplayer.html?bvid=${encodeURIComponent(
          bvid
        )}&page=1&autoplay=1&danmaku=0`,
        canExpandVideo: true,
      };
    }
    if (trackPlatform === 'netease') {
      const idMatch = trackVideoUrl.match(/[?&]id=(\d+)/);
      if (idMatch?.[1]) {
        return {
          kind: 'iframe' as const,
          key: `netease-${idMatch[1]}`,
          src: `https://music.163.com/outchain/player?type=2&id=${idMatch[1]}&auto=1&height=66`,
          canExpandVideo: true,
        };
      }
    }
    if (trackPlatform === 'spotify') {
      const spMatch = trackVideoUrl.match(
        /open\.spotify\.com\/(track|album|playlist)\/([A-Za-z0-9]+)/
      );
      if (spMatch) {
        return {
          kind: 'iframe' as const,
          key: `spotify-${spMatch[2]}`,
          src: `https://open.spotify.com/embed/${spMatch[1]}/${spMatch[2]}`,
          canExpandVideo: true,
        };
      }
    }
    if (trackPlatform === 'audio') {
      return {
        kind: 'audio' as const,
        key: `audio-${trackVideoUrl}`,
        src: trackVideoUrl,
        canExpandVideo: false,
      };
    }
    return {
      kind: 'external' as const,
      key: `ext-${trackVideoUrl}`,
      src: trackVideoUrl,
      canExpandVideo: false,
    };
  }, [trackId, trackPlatform, trackVideoUrl]);

  if (!currentTrack) return null;

  // Smart bottom positioning so mini-bar never collides with MobileLayout bottom tab bar or chat composer
  const path = location.pathname;
  const isChatConversation =
    path.startsWith('/chat/') || path.startsWith('/private-chat/');
  const isVoiceRoom = path.startsWith('/voice-room/');
  const hasMobileBottomNav =
    path === '/chat' || path === '/feed' || path === '/home';

  const containerPositionClass = hasMobileBottomNav
    ? 'bottom-[calc(4.15rem+env(safe-area-inset-bottom,0px))] lg:bottom-4'
    : isChatConversation || isVoiceRoom
    ? 'bottom-[calc(4.95rem+env(safe-area-inset-bottom,0px))] lg:bottom-[5.25rem]'
    : 'bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-4';

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const isDrawerVisible = isLyricsOpen && !isMinimized;
  const isVideoVisible = isDrawerVisible && isVideoOpen;

  return (
    <div data-unified-ui="true" className="pointer-events-none fixed inset-0 z-40">
      {/* Persistent Audio Element (for direct MP3/M4A/iTunes audio streams) */}
      {embedConfig?.kind === 'audio' && (
        <audio
          ref={audioRef}
          key={embedConfig.key}
          src={embedConfig.src}
          autoPlay
          playsInline
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            reportTimeAndDuration(el.currentTime, el.duration, !el.paused);
          }}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            reportTimeAndDuration(el.currentTime, el.duration, !el.paused);
          }}
          onPlay={() => reportTimeAndDuration(undefined, undefined, true)}
          onPause={() => reportTimeAndDuration(undefined, undefined, false)}
          onEnded={() => reportTimeAndDuration(duration, duration, false)}
        />
      )}

      {/* Keyboard-safe compact floating dock */}
      <div
        className={`pointer-events-auto fixed ${containerPositionClass} left-3 right-3 sm:left-auto sm:right-5 sm:w-[420px] transition-opacity duration-200 ${
          isKeyboardOpen && !isMinimized ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Single Persistent Drawer + Media Shell (iframe stays mounted in the exact same tree slot across收起/歌词/视频/最小化) */}
        <div
          aria-hidden={!isDrawerVisible}
          className={
            isDrawerVisible
              ? 'mb-2 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[min(62dvh,460px)]'
              : 'h-0 w-0 overflow-hidden opacity-0 pointer-events-none m-0 p-0 border-0'
          }
        >
          {/* Drawer Header */}
          <div className="px-4 py-2.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {lyricsState.normalizedTitle || currentTrack.title}
                </h4>
                {lyricsState.usedAi && (
                  <span title="AI 已辅助识别标准歌名与原唱" className="inline-flex shrink-0">
                    <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {lyricsState.normalizedArtist || currentTrack.artist}
                {origin?.label ? ` · 来自 ${origin.label}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {embedConfig?.canExpandVideo && (
                <button
                  type="button"
                  onClick={toggleVideoOpen}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition cursor-pointer ${
                    isVideoOpen
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                  title={isVideoOpen ? '收起画面' : '展开视频画面'}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>{isVideoOpen ? '收起视频' : '画面'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openLink(currentTrack.videoUrl)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                title="在原平台打开"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLyricsOpen(false)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                title="收起歌词面板"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Persistent IFrame Viewport (single instance, never remounted on mode switches) */}
          {embedConfig?.kind === 'iframe' && (
            <div
              className={
                isVideoVisible
                  ? 'w-full aspect-video max-h-[180px] shrink-0 bg-black border-b border-slate-200/70 dark:border-slate-800 overflow-hidden flex items-center justify-center'
                  : 'h-0 overflow-hidden opacity-0 pointer-events-none shrink-0'
              }
            >
              <div className={isVideoVisible ? 'w-full h-full max-h-[180px]' : 'w-[320px] h-[180px]'}>
                <iframe
                  ref={iframeRef}
                  key={embedConfig.key}
                  src={embedConfig.src}
                  onLoad={notifyIframeLoaded}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  title={currentTrack.title}
                />
              </div>
            </div>
          )}

          {/* Lyrics Body (scrolls within remaining viewport height) */}
          <div
            ref={lyricsViewportRef}
            className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-1.5 overscroll-contain"
          >
            {lyricsState.status === 'loading' && (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                <span>正在通过 AI 校对歌名并检索 LRCLIB 歌词...</span>
              </div>
            )}

            {lyricsState.status === 'synced' && (
              <div className="space-y-1 text-center py-1">
                {lyricsState.lines.map((line, index) => {
                  const active = index === activeLyricIndex;
                  return (
                    <button
                      key={`${line.time}-${index}`}
                      type="button"
                      data-lyric-index={index}
                      onClick={() => seekTo(line.time)}
                      className={`w-full py-1.5 px-2.5 rounded-xl transition-all duration-200 cursor-pointer text-center leading-relaxed ${
                        active
                          ? 'text-sky-600 dark:text-sky-400 font-semibold text-sm bg-sky-50/90 dark:bg-sky-950/50 scale-[1.01]'
                          : 'text-slate-500 dark:text-slate-400 text-xs hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {line.text || '♪'}
                    </button>
                  );
                })}
              </div>
            )}

            {lyricsState.status === 'static' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 text-[11px] font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>暂无滚动同步 · 已展示完整静态歌词</span>
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-7 text-center px-2 pb-2 select-text">
                  {lyricsState.plainText}
                </div>
              </div>
            )}

            {(lyricsState.status === 'empty' || lyricsState.status === 'error') && (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lyricsState.error || 'LRCLIB 暂未收录该歌曲歌词'}
                </p>
                <button
                  type="button"
                  onClick={retryLyrics}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重新检索歌词</span>
                </button>
              </div>
            )}
          </div>

          {/* Scrubber Footer */}
          <div className="px-4 py-2 border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 space-y-1 shrink-0">
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.5}
              value={duration > 0 ? Math.min(currentTime, duration) : 0}
              disabled={duration <= 0}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
              aria-label="调整播放进度"
              className="w-full h-1.5 accent-sky-500 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{formatClock(currentTime)}</span>
              <span className="truncate max-w-[200px] font-sans text-[10px] text-slate-400">
                {lyricsState.status === 'synced'
                  ? '点击任意歌词跳转进度'
                  : lyricsState.status === 'static'
                  ? '暂无滚动同步'
                  : 'LRCLIB'}
              </span>
              <span>{duration > 0 ? formatClock(duration) : '--:--'}</span>
            </div>
          </div>
        </div>

        {/* Minimized Disc Floating Bubble vs Floating Mini-Player Bar */}
        {isMinimized ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="min-w-[48px] min-h-[48px] px-3 py-2 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 shadow-xl flex items-center gap-2 hover:scale-105 active:scale-95 transition cursor-pointer"
              title="展开音乐悬浮条"
            >
              <div className="relative w-8 h-8 rounded-full overflow-hidden bg-sky-500/15 shrink-0">
                {currentTrack.coverUrl ? (
                  <img
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover ${isPlaying ? 'animate-spin' : ''}`}
                    style={isPlaying ? { animationDuration: '8s' } : undefined}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-sky-500">
                    <Disc3 className={`w-4 h-4 ${isPlaying ? 'animate-spin' : ''}`} />
                  </div>
                )}
              </div>
              <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-300" />
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xl shadow-slate-900/10 dark:shadow-black/40 overflow-hidden">
            {/* Top hairline progress track */}
            <div className="h-1 w-full bg-slate-200/70 dark:bg-slate-800">
              <div
                className="h-full bg-gradient-to-r from-sky-500 to-cyan-500 transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="px-2.5 py-2 flex items-center gap-2.5 min-h-[56px]">
              {/* Cover + Title (tap to expand lyrics) */}
              <button
                type="button"
                onClick={toggleLyricsOpen}
                className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer group"
                title={isLyricsOpen ? '收起歌词' : '展开歌词'}
              >
                <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 ring-1 ring-slate-200/70 dark:ring-slate-700/70">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-500 to-cyan-500 text-white">
                      <Disc3 className="w-5 h-5" />
                    </div>
                  )}
                  {isBuffering && isPlaying && (
                    <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                      <Loader2 className="w-4 h-4 text-white animate-spin" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    {currentTrack.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                    {lyricsState.status === 'synced' && activeLyricIndex >= 0
                      ? lyricsState.lines[activeLyricIndex]?.text
                      : `${currentTrack.artist}${duration > 0 ? ` · ${formatClock(currentTime)}/${formatClock(duration)}` : ''}`}
                  </div>
                </div>
              </button>

              {/* Action Controls */}
              <div className="flex items-center gap-0.5 shrink-0">
                {canReturnToOrigin && (
                  <button
                    type="button"
                    onClick={returnToOrigin}
                    className="min-h-[40px] px-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-600 dark:text-sky-400 text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                    title={`回到${origin?.label || '原对话'}`}
                  >
                    <MessageSquareReply className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden xs:inline sm:inline">回群</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleLyricsOpen}
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                    isLyricsOpen
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title={isLyricsOpen ? '收起歌词' : '展开歌词'}
                  aria-label="歌词"
                >
                  <ListMusic className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl bg-sky-500 hover:bg-sky-600 text-white shadow-sm transition active:scale-95 cursor-pointer"
                  title={isPlaying ? '暂停' : '播放'}
                  aria-label={isPlaying ? '暂停' : '播放'}
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  className="min-w-[34px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  title="最小化悬浮条"
                  aria-label="最小化"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={stopAndClose}
                  className="min-w-[34px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  title="关闭播放器"
                  aria-label="关闭播放器"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GlobalMusicPlayerBar;
