// client/src/components/common/GlobalMusicPlayerBar.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  GripVertical,
  SkipBack,
  SkipForward,
  PictureInPicture2,
  Maximize2,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Search,
  AudioLines,
} from 'lucide-react';
import { isCapacitorNative } from '../../lib/supabase';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import { useLyricsPip } from '../../contexts/lyricsPipContextShared';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { openLink } from '../../utils/openLink';
import { getOriginBackLabel } from '../../utils/voiceRoomHelpers';
import {
  PIP_PREVIEW_DIMENSIONS,
  getPipTierLabel,
  resolveEffectivePipTier,
  resolvePipMinimalLyricLine,
  resolvePipSurfaceState,
  type PipPreviewSizePreset,
} from '../../utils/pipHelpers';

const EDGE_MARGIN_PX = 12;
const DRAG_THRESHOLD_PX = 10;
const STORAGE_KEY_PLAYER_ANCHOR = 'omnige_global_player_anchor_v1';

interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface ViewportMetrics {
  width: number;
  height: number;
  insets: SafeInsets;
}

interface FloatingAnchorPos {
  anchorX: 'left' | 'right';
  offsetX: number;
  anchorY: 'top' | 'bottom';
  offsetY: number;
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, val));
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function loadSavedAnchorPos(): FloatingAnchorPos | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PLAYER_ANCHOR);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingAnchorPos>;
    if (
      (parsed.anchorX === 'left' || parsed.anchorX === 'right') &&
      (parsed.anchorY === 'top' || parsed.anchorY === 'bottom') &&
      typeof parsed.offsetX === 'number' &&
      Number.isFinite(parsed.offsetX) &&
      parsed.offsetX >= 0 &&
      typeof parsed.offsetY === 'number' &&
      Number.isFinite(parsed.offsetY) &&
      parsed.offsetY >= 0
    ) {
      return {
        anchorX: parsed.anchorX,
        offsetX: parsed.offsetX,
        anchorY: parsed.anchorY,
        offsetY: parsed.offsetY,
      };
    }
  } catch {
    // ignore storage read error
  }
  return null;
}

function persistAnchorPos(pos: FloatingAnchorPos): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_PLAYER_ANCHOR, JSON.stringify(pos));
  } catch {
    // ignore storage quota/privacy mode error
  }
}

function readViewportMetrics(insetEl: HTMLElement | null): ViewportMetrics {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const width =
    typeof window !== 'undefined'
      ? Math.round(vv?.width || window.innerWidth || 375)
      : 375;
  const height =
    typeof window !== 'undefined'
      ? Math.round(vv?.height || window.innerHeight || 667)
      : 667;

  let insets: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  if (insetEl && typeof window !== 'undefined') {
    const cs = window.getComputedStyle(insetEl);
    insets = {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
    };
  }

  return { width, height, insets };
}

export const GlobalMusicPlayerBar: React.FC = () => {
  const location = useLocation();
  const { isKeyboardOpen } = useKeyboardHeight();
  const lyricsViewportRef = useRef<HTMLDivElement>(null);
  const insetProbeRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  const [savedAnchor, setSavedAnchor] = useState<FloatingAnchorPos | null>(() =>
    loadSavedAnchorPos()
  );
  const [viewport, setViewport] = useState<ViewportMetrics>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 375,
    height: typeof window !== 'undefined' ? window.innerHeight : 667,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  }));
  const [capsuleSize, setCapsuleSize] = useState<{ width: number; height: number }>({
    width: 84,
    height: 48,
  });
  const [barSize, setBarSize] = useState<{ width: number; height: number }>({
    width: 351,
    height: 60,
  });
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pipPreviewPreset, setPipPreviewPreset] = useState<PipPreviewSizePreset>('standard');
  const [isPipVideoOpen, setIsPipVideoOpen] = useState(false);

  const suppressClickUntilRef = useRef<number>(0);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const { canUseLyricsPip, isLyricsPipOpen, toggleLyricsPip } = useLyricsPip();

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
    pipSupported,
    canUseWebPipPreview,
    webPipPreviewActive,
    isPipMode,
    isNativePip,
    pipTierPreference,
    lyricsState,
    activeLyricIndex,
    canReturnToOrigin,
    playbackError,
    embedConfig,
    iframeReloadNonce,
    canPlayNext,
    canPlayPrevious,
    volume,
    isMuted,
    fadeSeconds,
    canFadeCurrentSource,
    clearPlaybackError,
    iframeRef,
    playNext,
    playPrevious,
    togglePlayPause,
    seekTo,
    setVolume,
    setFadeSeconds,
    toggleMute,
    stopAndClose,
    setLyricsOpen,
    toggleLyricsOpen,
    toggleVideoOpen,
    setMinimized,
    cyclePipTierPreference,
    enterPipMode,
    exitPipMode,
    retryLyrics,
    findAndSaveLyricsWithAi,
    returnToOrigin,
    notifyIframeLoaded,
    reportPlaybackError,
  } = useMusicPlayer();

  const hasTrack = Boolean(currentTrack);
  const [isRequestingLyrics, setIsRequestingLyrics] = useState(false);

  const handleFindLyricsWithAi = useCallback(
    async (forceRefresh: boolean) => {
      if (isRequestingLyrics) return;
      setIsRequestingLyrics(true);
      try {
        await findAndSaveLyricsWithAi(forceRefresh);
      } finally {
        setIsRequestingLyrics(false);
      }
    },
    [findAndSaveLyricsWithAi, isRequestingLyrics]
  );

  // Sync viewport dimensions, orientation changes, visualViewport & Capacitor safe-area insets
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const updateMetrics = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setViewport(readViewportMetrics(insetProbeRef.current));
      });
    };

    updateMetrics();

    window.addEventListener('resize', updateMetrics);
    window.addEventListener('orientationchange', updateMetrics);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateMetrics);
    vv?.addEventListener('scroll', updateMetrics);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateMetrics);
      window.removeEventListener('orientationchange', updateMetrics);
      vv?.removeEventListener('resize', updateMetrics);
      vv?.removeEventListener('scroll', updateMetrics);
    };
  }, [hasTrack]);

  // Measure actual control bar / capsule dimensions dynamically
  useEffect(() => {
    const el = dockRef.current;
    if (!el || !hasTrack) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w <= 0 || h <= 0) return;
      if (isMinimized) {
        setCapsuleSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h }
        );
      } else {
        setBarSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h }
        );
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasTrack, isMinimized, canReturnToOrigin, viewport.width]);

  // Clean up window pointer listeners if component unmounts mid-drag
  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  // Auto-scroll active lyric line smoothly into center when drawer is open
  useEffect(() => {
    if (!isLyricsOpen || isMinimized || isPipMode || lyricsState.status !== 'synced' || activeLyricIndex < 0) return;
    const container = lyricsViewportRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-lyric-index="${activeLyricIndex}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex, isLyricsOpen, isMinimized, isPipMode, lyricsState.status]);

  const activeIframeSrc = useMemo(() => {
    if (!embedConfig || embedConfig.kind !== 'iframe') return '';
    if (!embedConfig.supportsJsPlaybackControl && !isPlaying) {
      return 'about:blank';
    }
    if (currentTrack?.platform === 'youtube' && iframeReloadNonce > 0) {
      const joiner = embedConfig.src.includes('?') ? '&' : '?';
      return `${embedConfig.src}${joiner}_r=${iframeReloadNonce}`;
    }
    return embedConfig.src;
  }, [currentTrack?.platform, embedConfig, iframeReloadNonce, isPlaying]);

  // Safe viewport bounds (12px outer padding + platform safe areas)
  const safeBounds = useMemo(() => {
    const minX = EDGE_MARGIN_PX + viewport.insets.left;
    const maxX = Math.max(minX + 120, viewport.width - EDGE_MARGIN_PX - viewport.insets.right);
    const minY = EDGE_MARGIN_PX + viewport.insets.top;
    const maxY = Math.max(minY + 120, viewport.height - EDGE_MARGIN_PX - viewport.insets.bottom);
    return {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }, [viewport]);

  // Expanded bar target width always fits inside safe viewport
  const expandedBarWidth = useMemo(
    () => Math.min(420, Math.max(220, Math.floor(safeBounds.width))),
    [safeBounds.width]
  );

  // Route-aware default clearance when user has not manually dragged the bar
  const defaultAnchor = useMemo<FloatingAnchorPos>(() => {
    const path = location.pathname;
    const isChatConversation =
      path.startsWith('/chat/') || path.startsWith('/private-chat/');
    const isVoiceRoom = path.startsWith('/voice-room/');
    const hasMobileBottomNav =
      path === '/chat' || path === '/feed' || path === '/home';
    const isDesktop = viewport.width >= 1024;

    let offsetY = 4;
    if (hasMobileBottomNav && !isDesktop) {
      offsetY = 56;
    } else if (isChatConversation || isVoiceRoom) {
      offsetY = isDesktop ? 72 : 68;
    }

    return {
      anchorX: 'right',
      offsetX: isDesktop ? 8 : 0,
      anchorY: 'bottom',
      offsetY,
    };
  }, [location.pathname, viewport.width]);

  const activeAnchor = savedAnchor || defaultAnchor;
  const activeWidth = isMinimized ? capsuleSize.width : expandedBarWidth;
  const activeHeight = isMinimized ? capsuleSize.height : barSize.height;

  // Compute clamped top-left position for the active dock (automatically expands leftward/rightward based on anchor & bounds)
  const resolvedPos = useMemo(() => {
    if (dragPos) {
      return {
        x: clamp(dragPos.x, safeBounds.minX, Math.max(safeBounds.minX, safeBounds.maxX - activeWidth)),
        y: clamp(dragPos.y, safeBounds.minY, Math.max(safeBounds.minY, safeBounds.maxY - activeHeight)),
      };
    }

    const rawX =
      activeAnchor.anchorX === 'left'
        ? safeBounds.minX + activeAnchor.offsetX
        : safeBounds.maxX - activeAnchor.offsetX - activeWidth;

    const rawY =
      activeAnchor.anchorY === 'top'
        ? safeBounds.minY + activeAnchor.offsetY
        : safeBounds.maxY - activeAnchor.offsetY - activeHeight;

    return {
      x: clamp(rawX, safeBounds.minX, Math.max(safeBounds.minX, safeBounds.maxX - activeWidth)),
      y: clamp(rawY, safeBounds.minY, Math.max(safeBounds.minY, safeBounds.maxY - activeHeight)),
    };
  }, [activeAnchor, activeHeight, activeWidth, dragPos, safeBounds]);

  const isDrawerVisible = isLyricsOpen && !isMinimized;
  const isVideoVisible = isDrawerVisible && isVideoOpen;

  // Determine smart vertical drawer placement ('top' vs 'bottom') and nudge Y slightly if squeezed in the middle of a very short screen
  const drawerLayout = useMemo(() => {
    const idealH = isVideoVisible
      ? Math.min(460, Math.round(safeBounds.height * 0.62))
      : Math.min(340, Math.round(safeBounds.height * 0.54));

    const spaceAbove = resolvedPos.y - safeBounds.minY;
    const spaceBelow = safeBounds.maxY - (resolvedPos.y + activeHeight);

    let placement: 'top' | 'bottom';
    if (spaceAbove >= idealH && spaceBelow < idealH) {
      placement = 'top';
    } else if (spaceBelow >= idealH && spaceAbove < idealH) {
      placement = 'bottom';
    } else if (resolvedPos.y + activeHeight / 2 < safeBounds.minY + safeBounds.height / 2) {
      placement = 'bottom';
    } else {
      placement = 'top';
    }

    let adjustedY = resolvedPos.y;
    const minComfortableDrawer = Math.min(220, Math.floor(safeBounds.height - activeHeight - 16));
    if (isDrawerVisible && !isDragging && minComfortableDrawer > 120) {
      const chosenSpace = placement === 'top' ? spaceAbove : spaceBelow;
      if (chosenSpace - 8 < minComfortableDrawer) {
        if (placement === 'top') {
          adjustedY = clamp(
            safeBounds.minY + minComfortableDrawer + 8,
            safeBounds.minY,
            Math.max(safeBounds.minY, safeBounds.maxY - activeHeight)
          );
        } else {
          adjustedY = clamp(
            safeBounds.maxY - activeHeight - minComfortableDrawer - 8,
            safeBounds.minY,
            Math.max(safeBounds.minY, safeBounds.maxY - activeHeight)
          );
        }
      }
    }

    const finalSpace =
      placement === 'top'
        ? adjustedY - safeBounds.minY
        : safeBounds.maxY - (adjustedY + activeHeight);
    const maxHeight = Math.max(100, Math.min(idealH, Math.floor(finalSpace - 8)));

    return {
      placement,
      maxHeight,
      y: adjustedY,
    };
  }, [activeHeight, isDrawerVisible, isDragging, isVideoVisible, resolvedPos.y, safeBounds]);

  // Pointer drag handler (supports touch, stylus, mouse; 6px drag threshold prevents accidental clicks)
  const handleDockPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-drag="true"], input[type="range"], textarea, select')) {
        return;
      }

      // Reset trailing click suppression for a fresh pointer interaction
      if (e.isPrimary !== false) {
        suppressClickUntilRef.current = 0;
      }

      activeDragCleanupRef.current?.();

      const pointerId = e.pointerId;
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startX = resolvedPos.x;
      const startY = drawerLayout.y;
      const dragWidth = activeWidth;
      const dragHeight = activeHeight;
      const bounds = safeBounds;
      const targetBarWidth = expandedBarWidth;
      const currentlyMinimized = isMinimized;
      const vpWidth = viewport.width;
      const vpHeight = viewport.height;
      const dockEl = e.currentTarget;

      let hasMoved = false;
      let latestX = startX;
      let latestY = startY;

      const onPointerMove = (moveEvt: PointerEvent) => {
        if (moveEvt.pointerId !== pointerId) return;
        const dx = moveEvt.clientX - startClientX;
        const dy = moveEvt.clientY - startClientY;

        if (!hasMoved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
          hasMoved = true;
          setIsDragging(true);
          try {
            dockEl.setPointerCapture(pointerId);
          } catch {
            // ignore pointer capture issues in synthetic environments
          }
          if (typeof window !== 'undefined') {
            window.getSelection?.()?.removeAllRanges?.();
          }
        }

        if (hasMoved) {
          if (moveEvt.cancelable) moveEvt.preventDefault();
          latestX = clamp(startX + dx, bounds.minX, Math.max(bounds.minX, bounds.maxX - dragWidth));
          latestY = clamp(startY + dy, bounds.minY, Math.max(bounds.minY, bounds.maxY - dragHeight));
          setDragPos({ x: latestX, y: latestY });
        }
      };

      const cleanupListeners = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerEnd);
          window.removeEventListener('pointercancel', onPointerEnd);
        }
        try {
          if (dockEl.hasPointerCapture?.(pointerId)) {
            dockEl.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore release errors
        }
        activeDragCleanupRef.current = null;
      };

      const onPointerEnd = (endEvt: PointerEvent) => {
        if (endEvt.pointerId !== pointerId) return;
        cleanupListeners();

        if (hasMoved) {
          suppressClickUntilRef.current = Date.now() + 260;

          // If dragging capsule near right edge (where expanding right would overflow) or right half of screen,
          // lock anchorX to 'right' so expanding later pushes leftward inside safe viewport.
          const wouldOverflowRightOnExpand = latestX + targetBarWidth > bounds.maxX;
          const isInRightHalf = latestX + dragWidth / 2 > vpWidth / 2;
          const anchorX: 'left' | 'right' =
            currentlyMinimized
              ? wouldOverflowRightOnExpand || isInRightHalf
                ? 'right'
                : 'left'
              : isInRightHalf
                ? 'right'
                : 'left';

          const offsetX =
            anchorX === 'left'
              ? Math.max(0, latestX - bounds.minX)
              : Math.max(0, bounds.maxX - (latestX + dragWidth));

          const anchorY: 'top' | 'bottom' =
            latestY + dragHeight / 2 >= vpHeight / 2 ? 'bottom' : 'top';
          const offsetY =
            anchorY === 'top'
              ? Math.max(0, latestY - bounds.minY)
              : Math.max(0, bounds.maxY - (latestY + dragHeight));

          const nextAnchor: FloatingAnchorPos = {
            anchorX,
            offsetX,
            anchorY,
            offsetY,
          };
          setSavedAnchor(nextAnchor);
          persistAnchorPos(nextAnchor);
        }

        setDragPos(null);
        setIsDragging(false);
      };

      activeDragCleanupRef.current = cleanupListeners;
      if (typeof window !== 'undefined') {
        window.addEventListener('pointermove', onPointerMove, { passive: false });
        window.addEventListener('pointerup', onPointerEnd);
        window.addEventListener('pointercancel', onPointerEnd);
      }
    },
    [
      activeHeight,
      activeWidth,
      drawerLayout.y,
      expandedBarWidth,
      isMinimized,
      resolvedPos.x,
      safeBounds,
      viewport.height,
      viewport.width,
    ]
  );

  const handleDockClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const { isPipSurfaceActive, isFullBleedPip } = resolvePipSurfaceState({
    isNativePlatform: isCapacitorNative(),
    isNativePip,
    webPipPreviewActive,
    canUseWebPipPreview,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });

  const pipWindowSize = useMemo(() => {
    if (isFullBleedPip) {
      return { width: viewport.width, height: viewport.height };
    }
    const presetDim = PIP_PREVIEW_DIMENSIONS[pipPreviewPreset];
    return {
      width: Math.min(presetDim.width, Math.max(180, viewport.width - 24)),
      height: Math.min(presetDim.height, Math.max(108, viewport.height - 84)),
    };
  }, [isFullBleedPip, pipPreviewPreset, viewport.height, viewport.width]);

  const effectivePipTier = useMemo(
    () =>
      resolveEffectivePipTier({
        preference: pipTierPreference,
        width: pipWindowSize.width,
        height: pipWindowSize.height,
      }),
    [pipTierPreference, pipWindowSize.height, pipWindowSize.width]
  );

  const isPipVideoVisible =
    isPipSurfaceActive &&
    effectivePipTier === 'full' &&
    isPipVideoOpen &&
    Boolean(embedConfig?.canExpandVideo);

  const showIframeExpanded = isPipSurfaceActive ? isPipVideoVisible : isVideoVisible;

  const activeLyricText = useMemo(() => {
    if (lyricsState.status === 'synced' && activeLyricIndex >= 0) {
      return lyricsState.lines[activeLyricIndex]?.text || '♪';
    }
    return '';
  }, [activeLyricIndex, lyricsState.lines, lyricsState.status]);

  const minimalLyricLine = useMemo(
    () =>
      resolvePipMinimalLyricLine({
        status: lyricsState.status,
        lines: lyricsState.lines,
        activeIndex: activeLyricIndex,
      }),
    [activeLyricIndex, lyricsState.lines, lyricsState.status]
  );

  if (!currentTrack) return null;

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const shouldHideForKeyboard =
    !isPipSurfaceActive &&
    isKeyboardOpen &&
    !isMinimized &&
    !isLyricsOpen &&
    !isVideoOpen &&
    !playbackError;

  const drawerPositionClass =
    drawerLayout.placement === 'top'
      ? 'absolute bottom-full left-0 right-0 mb-2'
      : 'absolute top-full left-0 right-0 mt-2';

  const transformOrigin = `${activeAnchor.anchorX} ${
    drawerLayout.placement === 'top' ? 'bottom' : 'top'
  }`;

  return (
    <div
      data-unified-ui="true"
      data-pip-active={isPipSurfaceActive ? 'true' : 'false'}
      data-pip-tier={isPipSurfaceActive ? effectivePipTier : undefined}
      className={
        isFullBleedPip
          ? 'fixed inset-0 z-[11000] bg-transparent text-white overflow-hidden select-none'
          : isPipSurfaceActive
          ? 'pointer-events-none fixed inset-0 z-[11000] flex flex-col items-end justify-end p-4 sm:p-6'
          : 'pointer-events-none fixed inset-0 z-[80]'
      }
    >
      {/* Hidden safe-area probe for iOS/Android notch & home indicator measurements */}
      <div
        ref={insetProbeRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none invisible"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
        }}
      />

      {/* Explicit Developer Debug Web PiP Preview Controls (never shown on Android native or normal Web/PWA) */}
      {isPipSurfaceActive && !isFullBleedPip && canUseWebPipPreview && (
        <div
          data-no-drag="true"
          className="pointer-events-auto mb-2 flex flex-wrap items-center justify-end gap-1.5 rounded-xl bg-slate-900/75 border border-white/15 px-2.5 py-1.5 text-[11px] text-slate-100 shadow-lg shadow-slate-950/25 backdrop-blur-xl backdrop-saturate-150"
        >
          <span className="text-slate-200/85 font-medium mr-0.5">画中画预览:</span>
          {(['tiny', 'standard', 'wide'] as PipPreviewSizePreset[]).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setPipPreviewPreset(preset)}
              className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                pipPreviewPreset === preset
                  ? 'bg-sky-500 text-white font-semibold'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {PIP_PREVIEW_DIMENSIONS[preset].label}
            </button>
          ))}
          <button
            type="button"
            onClick={cyclePipTierPreference}
            className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium inline-flex items-center gap-1 transition cursor-pointer"
            title="切换画中画信息层级"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>{getPipTierLabel(pipTierPreference)}</span>
          </button>
          <button
            type="button"
            onClick={exitPipMode}
            className="px-2 py-0.5 rounded-md bg-slate-700 hover:bg-slate-600 text-white font-medium inline-flex items-center gap-1 transition cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>退出</span>
          </button>
        </div>
      )}

      {/* Draggable & Viewport-Clamped Floating Dock / PiP Surface */}
      <div
        ref={dockRef}
        onPointerDown={isPipSurfaceActive ? undefined : handleDockPointerDown}
        onClickCapture={isPipSurfaceActive ? undefined : handleDockClickCapture}
        style={
          isFullBleedPip
            ? { width: '100%', height: '100%', touchAction: 'manipulation' }
            : isPipSurfaceActive
            ? { width: `${pipWindowSize.width}px`, height: `${pipWindowSize.height}px`, touchAction: 'manipulation' }
            : {
                width: isMinimized ? 'auto' : `${expandedBarWidth}px`,
                transform: `translate3d(${resolvedPos.x}px, ${drawerLayout.y}px, 0)`,
                transformOrigin,
                touchAction: 'none',
              }
        }
        className={
          isFullBleedPip
            ? 'pointer-events-auto relative w-full h-full select-none touch-manipulation'
            : isPipSurfaceActive
            ? 'pointer-events-auto relative select-none touch-manipulation transition-[width,height] duration-200'
            : `pointer-events-auto fixed left-0 top-0 select-none ${
                isDragging
                  ? 'transition-none cursor-grabbing'
                  : 'transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none'
              } ${shouldHideForKeyboard ? 'opacity-0 pointer-events-none' : 'opacity-100'}`
        }
      >
        {/* Single Persistent Shell (keeps <iframe key={embedConfig.key}> mounted across normal drawer and all PiP tiers) */}
        <div
          data-no-drag="true"
          style={
            isPipSurfaceActive
              ? { width: '100%', height: '100%' }
              : isDrawerVisible
              ? { maxHeight: `${drawerLayout.maxHeight}px`, touchAction: 'pan-y' }
              : undefined
          }
          className={
            isPipSurfaceActive
              ? `relative w-full h-full flex flex-col overflow-hidden bg-slate-900/75 backdrop-blur-2xl backdrop-saturate-150 text-white pointer-events-auto touch-manipulation ring-1 ring-inset ring-white/15 ${
                  isFullBleedPip
                    ? ''
                    : 'rounded-2xl border border-white/20 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.48)]'
                }`
              : isDrawerVisible
              ? `${drawerPositionClass} rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl overflow-hidden flex flex-col`
              : 'pointer-events-none absolute left-0 top-0 overflow-visible'
          }
        >
          {/* Ambient Frosted Glass Tint & Cover Wash for PiP Surface */}
          {isPipSurfaceActive && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
              {currentTrack.coverUrl && !isPipVideoVisible && (
                <img
                  src={currentTrack.coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-25 blur-2xl scale-125"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-slate-900/35 via-slate-900/45 to-slate-950/65" />
            </div>
          )}
          {/* Normal Drawer Header */}
          <div
            aria-hidden={isPipSurfaceActive || !isDrawerVisible}
            className={
              !isPipSurfaceActive && isDrawerVisible
                ? 'px-4 py-2.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0'
                : 'hidden'
            }
          >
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
                {lyricsState.status === 'synced' || lyricsState.status === 'static'
                  ? lyricsState.storageOrigin === 'cloud'
                    ? ' · 全站共享歌词'
                    : ' · 本地已存歌词'
                  : ''}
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
              {canUseLyricsPip && (
                <button
                  type="button"
                  onClick={() => void toggleLyricsPip()}
                  className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg transition cursor-pointer ${
                    isLyricsPipOpen
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                  aria-label={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                </button>
              )}
              {pipSupported && !canUseLyricsPip && (
                <button
                  type="button"
                  onClick={() => void enterPipMode()}
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  title="进入画中画模式"
                  aria-label="进入画中画"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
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
                {drawerLayout.placement === 'top' ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* PiP Top Header (Full tier only) */}
          {isPipSurfaceActive && effectivePipTier === 'full' && (
            <div
              className={`relative z-20 px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-2 shrink-0 border-b border-white/15 pointer-events-auto touch-manipulation ${
                isPipVideoVisible ? 'bg-slate-950/45 backdrop-blur-md' : 'bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 rounded-lg overflow-hidden bg-white/10 ring-1 ring-white/20 shrink-0">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-sky-500/25 text-sky-200">
                      <Disc3 className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.55)] truncate">
                    {lyricsState.normalizedTitle || currentTrack.title}
                  </div>
                  <div className="text-[10px] text-slate-200/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] truncate">
                    {lyricsState.normalizedArtist || currentTrack.artist}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {embedConfig?.canExpandVideo && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={() => setIsPipVideoOpen((v) => !v)}
                    className={`min-h-[28px] px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer touch-manipulation ${
                      isPipVideoOpen
                        ? 'bg-sky-500 text-white shadow-sm'
                        : 'bg-white/15 text-white ring-1 ring-white/20 hover:bg-white/25 active:bg-white/30'
                    }`}
                    title={isPipVideoOpen ? '切回歌词' : '显示视频画面'}
                  >
                    {isPipVideoOpen ? '歌词' : '视频'}
                  </button>
                )}
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={cyclePipTierPreference}
                  className="min-h-[28px] px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 active:bg-white/30 ring-1 ring-white/20 text-[11px] text-sky-200 font-medium cursor-pointer transition touch-manipulation"
                  title="切换画中画信息层级"
                >
                  {getPipTierLabel(pipTierPreference)}
                </button>
              </div>
            </div>
          )}

          {/* Persistent IFrame Viewport: keeps non-occluded dimensions across normal drawer and PiP transitions */}
          {embedConfig?.kind === 'iframe' && (
            <div
              aria-hidden={!showIframeExpanded}
              className={
                showIframeExpanded
                  ? isPipSurfaceActive
                    ? 'relative z-10 w-full flex-1 min-h-0 bg-black overflow-hidden flex items-center justify-center'
                    : 'w-full aspect-video max-h-[180px] shrink-0 bg-black border-b border-slate-200/70 dark:border-slate-800 overflow-hidden flex items-center justify-center'
                  : `absolute ${
                      resolvedPos.y < viewport.height / 2 ? 'top-0' : 'bottom-0'
                    } ${
                      resolvedPos.x < viewport.width / 2 ? 'left-0' : 'right-0'
                    } w-[260px] h-[148px] opacity-[0.01] pointer-events-none z-0 overflow-hidden`
              }
            >
              <div
                className={
                  showIframeExpanded
                    ? isPipSurfaceActive
                      ? 'w-full h-full'
                      : 'w-full h-full max-h-[180px]'
                    : 'w-[260px] h-[148px] pointer-events-none'
                }
              >
                <iframe
                  ref={iframeRef}
                  key={embedConfig.key}
                  src={activeIframeSrc}
                  tabIndex={showIframeExpanded ? 0 : -1}
                  onLoad={() => {
                    if (activeIframeSrc && activeIframeSrc !== 'about:blank') {
                      notifyIframeLoaded();
                    }
                  }}
                  onError={() => reportPlaybackError('嵌入式播放器加载失败，请点击「在原平台打开」')}
                  className={`w-full h-full border-0 ${showIframeExpanded ? '' : 'pointer-events-none'}`}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  title={currentTrack.title}
                />
              </div>
            </div>
          )}

          {/* Playback Error / Actionable Recovery Notice (Normal Drawer) */}
          {!isPipSurfaceActive && isDrawerVisible && playbackError && (
            <div className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-rose-50/95 dark:bg-rose-950/45 border border-rose-200/80 dark:border-rose-800/70 text-rose-700 dark:text-rose-200 text-[11px] leading-snug flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-start gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                <span>{playbackError}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="px-2 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-medium text-[10px] cursor-pointer transition"
                >
                  {embedConfig?.kind === 'external' ? '去原平台' : '重试'}
                </button>
                <button
                  type="button"
                  onClick={clearPlaybackError}
                  className="text-rose-500/80 hover:text-rose-700 dark:text-rose-300 p-0.5 cursor-pointer"
                  aria-label="关闭错误提示"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* Lyrics Body (Normal Drawer) */}
          <div
            ref={lyricsViewportRef}
            style={{ touchAction: 'pan-y' }}
            className={
              !isPipSurfaceActive && isDrawerVisible
                ? 'flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-1.5 overscroll-contain'
                : 'hidden'
            }
          >
            {lyricsState.status === 'idle' && (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 px-2">
                  已关闭自动查词，点击下方按钮手动查找当前曲目歌词
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={isRequestingLyrics}
                    onClick={() => retryLyrics()}
                    className="min-h-[36px] px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-xs font-medium text-white shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>手动查找歌词</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRequestingLyrics}
                    onClick={() => void handleFindLyricsWithAi(false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isRequestingLyrics ? 'AI 查找中...' : 'AI 找歌词'}</span>
                  </button>
                </div>
              </div>
            )}

            {lyricsState.status === 'loading' && (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                <span>正在检索已保存歌词或由 AI 查找并保存...</span>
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
                <p className="text-xs text-slate-500 dark:text-slate-400 px-2">
                  {lyricsState.error || '本地与全站共享曲库暂无该曲歌词'}
                </p>
                <button
                  type="button"
                  disabled={isRequestingLyrics}
                  onClick={() => void handleFindLyricsWithAi(false)}
                  className="min-h-[36px] px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-xs font-medium text-white shadow-sm inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isRequestingLyrics ? 'AI 查找中...' : '让 AI 查找并保存（全站共享）'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Scrubber Footer (Normal Drawer) */}
          <div
            className={
              !isPipSurfaceActive && isDrawerVisible
                ? 'px-4 py-2 border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 space-y-1 shrink-0'
                : 'hidden'
            }
          >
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
              {lyricsState.status === 'synced' || lyricsState.status === 'static' ? (
                <button
                  type="button"
                  disabled={isRequestingLyrics}
                  onClick={() => void handleFindLyricsWithAi(true)}
                  className="font-sans text-[11px] text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
                  title="歌词不准确？点击重新让 AI 查找并覆盖保存"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{isRequestingLyrics ? '查找中...' : '重新让 AI 找'}</span>
                </button>
              ) : (
                <span className="truncate max-w-[200px] font-sans text-[10px] text-slate-400">
                  已接入本地与全站共享歌词库
                </span>
              )}
              <span>{duration > 0 ? formatClock(duration) : '--:--'}</span>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/80">
              <button
                type="button"
                onClick={toggleMute}
                className="min-w-[28px] min-h-[28px] rounded-lg flex items-center justify-center text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                title={isMuted || volume <= 0 ? '取消静音' : '静音'}
                aria-label={isMuted || volume <= 0 ? '取消静音' : '静音'}
              >
                {isMuted || volume <= 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation();
                  setVolume(parseFloat(e.target.value));
                }}
                aria-label="统一媒体音量"
                className="flex-1 h-1.5 accent-sky-500 cursor-pointer"
              />
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums w-8 text-right shrink-0">
                {Math.round((isMuted ? 0 : volume) * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <span
                className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap"
                title="播放/暂停/切歌及曲尾淡入淡出时长（0–12秒）"
              >
                <AudioLines className="w-3 h-3 text-sky-500" />
                淡入淡出
              </span>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={fadeSeconds}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation();
                  setFadeSeconds(parseFloat(e.target.value));
                }}
                aria-label="音频淡入淡出时长（秒）"
                className="flex-1 h-1.5 accent-cyan-500 cursor-pointer"
              />
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums w-8 text-right shrink-0">
                {fadeSeconds > 0 ? `${fadeSeconds}s` : '关'}
              </span>
            </div>
            {!canFadeCurrentSource && fadeSeconds > 0 && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-tight">
                当前外链播放器不支持程序化音量渐变，淡入淡出已自动降级
              </p>
            )}
          </div>

          {/* Adaptive Picture-in-Picture Body & Controls (minimal / compact / full) */}
          {isPipSurfaceActive && effectivePipTier === 'minimal' && (
            <div
              data-no-drag="true"
              className="relative z-20 flex-1 min-h-0 flex flex-col justify-between bg-transparent pointer-events-auto touch-manipulation"
            >
              <div className="h-0.5 w-full bg-white/15 shrink-0">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex-1 min-h-0 px-2.5 py-1.5 flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-white/10 shrink-0 ring-1 ring-white/20 shadow-sm">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-sky-500/25 text-sky-200">
                      <Disc3 className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] leading-tight font-semibold text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.55)] truncate">
                    {lyricsState.normalizedTitle || currentTrack.title}
                  </div>
                  <div className="text-[10px] leading-tight text-slate-200/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] truncate mt-0.5">
                    {lyricsState.normalizedArtist || currentTrack.artist}
                  </div>
                </div>
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={togglePlayPause}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-sky-500/95 hover:bg-sky-400 active:bg-sky-600 text-white shadow-md shadow-sky-950/40 ring-1 ring-white/25 flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer touch-manipulation"
                  title={isPlaying ? '暂停' : '播放'}
                  aria-label={isPlaying ? '暂停' : '播放'}
                >
                  {isBuffering && isPlaying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" />
                  )}
                </button>
              </div>
              {minimalLyricLine && (
                <div
                  data-testid="pip-minimal-lyric"
                  className="px-2.5 pb-1.5 pt-1 border-t border-white/15 bg-slate-950/20 shrink-0"
                >
                  <p className="text-[10.5px] leading-[1.25] font-medium text-sky-200 drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)] truncate">
                    {minimalLyricLine}
                  </p>
                </div>
              )}
            </div>
          )}

          {isPipSurfaceActive && effectivePipTier === 'compact' && (
            <div
              data-no-drag="true"
              className="relative z-20 flex-1 min-h-0 flex flex-col justify-between bg-transparent pointer-events-auto touch-manipulation"
            >
              <div className="h-1 w-full bg-white/15 shrink-0">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="px-2.5 pt-1.5 flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-white/10 shrink-0 ring-1 ring-white/20 shadow-sm">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-sky-500/25 text-sky-200">
                      <Disc3 className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.55)] truncate">
                    {lyricsState.normalizedTitle || currentTrack.title}
                  </div>
                  <div className="text-[11px] font-medium text-sky-200 drop-shadow-[0_1px_1px_rgba(0,0,0,0.55)] truncate mt-0.5">
                    {activeLyricText || lyricsState.normalizedArtist || currentTrack.artist}
                  </div>
                </div>
              </div>
              <div className="px-2.5 pb-1.5 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] font-mono text-slate-200/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] tabular-nums">
                  {formatClock(currentTime)}
                  {duration > 0 ? ` / ${formatClock(duration)}` : ''}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playPrevious}
                    disabled={!canPlayPrevious}
                    className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer transition touch-manipulation"
                    aria-label="上一首"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={togglePlayPause}
                    className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-full bg-sky-500/95 hover:bg-sky-400 active:bg-sky-600 text-white shadow-md shadow-sky-950/40 ring-1 ring-white/25 flex items-center justify-center cursor-pointer transition active:scale-95 touch-manipulation"
                    aria-label={isPlaying ? '暂停' : '播放'}
                  >
                    {isBuffering && isPlaying ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playNext}
                    disabled={!canPlayNext}
                    className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer transition touch-manipulation"
                    aria-label="下一首"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {isPipSurfaceActive && effectivePipTier === 'full' && (
            <div
              data-no-drag="true"
              className={`relative z-20 flex flex-col justify-between bg-transparent pointer-events-auto touch-manipulation ${
                isPipVideoVisible ? 'shrink-0' : 'flex-1 min-h-0'
              }`}
            >
              {!isPipVideoVisible && (
                <div className="px-3 py-1 flex-1 min-h-0 flex items-center justify-center text-center">
                  <p className="text-xs font-medium text-sky-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] line-clamp-2 leading-snug">
                    {activeLyricText ||
                      (playbackError
                        ? playbackError
                        : isPlaying
                        ? '正在后台画中画播放'
                        : '已暂停 · 点击播放继续')}
                  </p>
                </div>
              )}
              <div
                className={`px-3 pb-2 pt-1.5 space-y-1 border-t border-white/15 ${
                  isPipVideoVisible ? 'bg-slate-950/45 backdrop-blur-md' : 'bg-slate-950/20'
                }`}
              >
                <div className="flex items-center gap-2 py-0.5">
                  <span className="text-[10px] font-mono text-slate-200/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] tabular-nums shrink-0">
                    {formatClock(currentTime)}
                  </span>
                  <input
                    type="range"
                    data-no-drag="true"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.5}
                    value={duration > 0 ? Math.min(currentTime, duration) : 0}
                    disabled={duration <= 0}
                    onChange={(e) => seekTo(parseFloat(e.target.value))}
                    aria-label="画中画播放进度"
                    className="flex-1 h-4 accent-sky-400 cursor-pointer touch-manipulation"
                  />
                  <span className="text-[10px] font-mono text-slate-200/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] tabular-nums shrink-0">
                    {duration > 0 ? formatClock(duration) : '--:--'}
                  </span>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playPrevious}
                    disabled={!canPlayPrevious}
                    className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer transition touch-manipulation"
                    aria-label="上一首"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={togglePlayPause}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-sky-500/95 hover:bg-sky-400 active:bg-sky-600 text-white shadow-md shadow-sky-950/40 ring-1 ring-white/25 flex items-center justify-center cursor-pointer transition active:scale-95 touch-manipulation"
                    aria-label={isPlaying ? '暂停' : '播放'}
                  >
                    {isBuffering && isPlaying ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playNext}
                    disabled={!canPlayNext}
                    className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer transition touch-manipulation"
                    aria-label="下一首"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Minimized Disc Floating Capsule vs Floating Mini-Player Bar (hidden during PiP mode) */}
        {!isPipSurfaceActive && (isMinimized ? (
          <div
            style={{ touchAction: 'none' }}
            className={`min-h-[48px] pl-2 pr-1.5 py-1.5 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 shadow-xl flex items-center gap-1.5 transition-transform ${
              isDragging ? 'scale-105 cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="flex items-center gap-1.5 min-h-[36px] pr-1 rounded-full cursor-pointer hover:opacity-90 active:scale-95 transition"
              title="拖动调整位置，点击展开播放器"
              aria-label="展开音乐悬浮条"
            >
              <div className="relative w-8 h-8 rounded-full overflow-hidden bg-sky-500/15 shrink-0 pointer-events-none">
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
              <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-300 pointer-events-none" />
            </button>

            <button
              type="button"
              data-no-drag="true"
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-full bg-sky-500 hover:bg-sky-600 text-white shadow-sm flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0"
              title={isPlaying ? '暂停' : '播放'}
              aria-label={isPlaying ? '暂停' : '播放'}
            >
              {isBuffering && isPlaying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 ml-0.5" />
              )}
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

            <div className="px-2 py-2 flex items-center gap-2 min-h-[56px]">
              {/* Subtle tactile drag grip */}
              <div
                aria-hidden="true"
                title="按住拖动播放器位置"
                className={`hidden sm:flex items-center justify-center w-4 h-9 text-slate-300 dark:text-slate-600 shrink-0 ${
                  isDragging ? 'cursor-grabbing text-sky-500' : 'cursor-grab hover:text-slate-400'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5" />
              </div>

              {/* Cover + Title (tap to expand lyrics, drag to move) */}
              <button
                type="button"
                onClick={toggleLyricsOpen}
                className={`flex-1 min-w-0 flex items-center gap-2.5 text-left group ${
                  isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                }`}
                title={isLyricsOpen ? '收起歌词' : '展开歌词'}
              >
                <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 ring-1 ring-slate-200/70 dark:ring-slate-700/70">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pointer-events-none"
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
                  <div
                    className={`text-[11px] truncate mt-0.5 tabular-nums ${
                      playbackError
                        ? 'text-rose-500 dark:text-rose-400 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {playbackError
                      ? playbackError
                      : lyricsState.status === 'synced' && activeLyricIndex >= 0
                      ? lyricsState.lines[activeLyricIndex]?.text
                      : `${currentTrack.artist}${duration > 0 ? ` · ${formatClock(currentTime)}/${formatClock(duration)}` : ''}`}
                  </div>
                </div>
              </button>

              {/* Action Controls (data-no-drag prevents drag threshold from swallowing clicks) */}
              <div data-no-drag="true" className="flex items-center gap-0.5 shrink-0">
                {canReturnToOrigin && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={returnToOrigin}
                    className="min-h-[40px] px-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-600 dark:text-sky-400 text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                    title={`回到${origin?.label || '原页面'}`}
                  >
                    <MessageSquareReply className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden xs:inline sm:inline">{getOriginBackLabel(origin)}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag="true"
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

                {canPlayPrevious && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playPrevious}
                    className="min-w-[34px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    title="上一首"
                    aria-label="上一首"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag="true"
                  onClick={togglePlayPause}
                  className={`min-w-[44px] min-h-[44px] sm:min-w-[42px] sm:min-h-[42px] flex items-center justify-center rounded-xl text-white shadow-sm transition active:scale-95 cursor-pointer ${
                    playbackError
                      ? 'bg-rose-500 hover:bg-rose-600'
                      : 'bg-sky-500 hover:bg-sky-600'
                  }`}
                  title={isPlaying ? '暂停' : playbackError ? '重试播放' : '播放'}
                  aria-label={isPlaying ? '暂停' : '播放'}
                >
                  {isBuffering && isPlaying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" />
                  )}
                </button>

                {canPlayNext && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={playNext}
                    className="min-w-[34px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    title="下一首"
                    aria-label="下一首"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                )}

                {canUseLyricsPip && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={() => void toggleLyricsPip()}
                    className={`min-w-[36px] min-h-[40px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                      isLyricsPipOpen
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-500 hover:text-sky-600 dark:text-slate-300 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                    aria-label={isLyricsPipOpen ? '关闭画中画歌词小窗' : '画中画歌词 / 挂起小窗'}
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

                {pipSupported && !canUseLyricsPip && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={() => void enterPipMode()}
                    className="min-w-[36px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-sky-600 dark:text-slate-300 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    title="画中画模式"
                    aria-label="画中画模式"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag="true"
                  onClick={() => setMinimized(true)}
                  className="min-w-[36px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  title="最小化悬浮条"
                  aria-label="最小化"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  data-no-drag="true"
                  onClick={stopAndClose}
                  className="min-w-[36px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  title="关闭播放器"
                  aria-label="关闭播放器"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default GlobalMusicPlayerBar;
