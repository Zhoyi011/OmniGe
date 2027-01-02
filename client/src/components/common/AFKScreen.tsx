// client/src/components/common/AFKScreen.tsx
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import type { Variants } from 'framer-motion';
import { useAFK } from '../../contexts/afkContextShared';
import { useMusicPlayer } from '../../contexts/MusicPlayerContext';
import {
  useMusicPavilionClock,
  useMusicPavilionPlayback,
} from '../../contexts/MusicPavilionPlaybackContext';
import { Pause, Play, Repeat, ShieldCheck, SkipForward } from 'lucide-react';
import { useResponsive } from '../../hooks/useResponsive';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  AFK_LAYER_Z_INDEX,
  getAfkGlassSurfaceTokens,
  resolveAfkEscapeAction,
  resolveAfkPlayingTrack,
} from '../../utils/afkHelpers';
import { DraggableAFKStatus } from './DraggableAFKStatus';
import { AFKMusicShowcase } from './AFKMusicShowcase';
import { AfkGlassLockButton } from './AfkGlassLockButton';

interface AFKScreenProps {
  children: React.ReactNode;
  enabled?: boolean;
}

// 1x1 透明占位海报，彻底阻止 Android WebView 在首帧解码前或退出清理时绘制系统默认巨大播放三角图标
const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// Cloudinary 视频直链基址（不使用 q_auto,f_auto 动态变换参数，避免触发视频变换额度消耗）
const CLOUDINARY_BASE = 'https://res.cloudinary.com/dz8luzlsg/video/upload';

// 桌面壁纸 URL（原始 MP4 直链，便于浏览器与 Service Worker 缓存复用）
const DESKTOP_WALLPAPERS = [
  `${CLOUDINARY_BASE}/v1796819022/n7bvtcenqp9qleeq3dw7.mp4`,
  `${CLOUDINARY_BASE}/v1796819009/w2lda6t1i9xkjrz9xa2y.mp4`,
  `${CLOUDINARY_BASE}/v1796819019/y4k8tk4jspm1vsik81fx.mp4`,
  `${CLOUDINARY_BASE}/v1796819007/ckhxxrjjmz1eong0l0ws.mp4`,
  `${CLOUDINARY_BASE}/v1796819017/pttctlrvgzsuij0ld1xo.mp4`,
];

// 手机壁纸 URL（原始 MP4 直链）
const MOBILE_WALLPAPERS = [
  `${CLOUDINARY_BASE}/v1796819005/laexvojwrj3vvksafn9p.mp4`,
  `${CLOUDINARY_BASE}/v1796819017/pttctlrvgzsuij0ld1xo.mp4`,
];

// 动画变体
const containerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.3 } },
  exit: { opacity: 0, transition: { duration: 0.2 } }
};

const contentVariants: Variants = {
  hidden: { scale: 0.95, opacity: 0, y: 20 },
  visible: { scale: 1, opacity: 1, y: 0, transition: { type: "spring", damping: 25, stiffness: 300, delay: 0.1 } },
  exit: { scale: 0.95, opacity: 0, y: 20, transition: { duration: 0.2 } }
};

const durationVariants: Variants = {
  hidden: { scale: 0.9, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { delay: 0.3, duration: 0.3 } }
};

const buttonVariants: Variants = {
  hidden: { y: 20, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { delay: 0.4, duration: 0.3 } },
  hover: { scale: 1.02, transition: { type: "spring", stiffness: 400 } },
  tap: { scale: 0.98, transition: { duration: 0.1 } }
};

const inputVariants: Variants = {
  hidden: { y: 10, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { delay: 0.35, duration: 0.3 } },
  exit: { y: -20, opacity: 0, transition: { duration: 0.2 } }
};

const titleVariants: Variants = {
  hidden: { y: 20, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { delay: 0.15, duration: 0.4 } }
};

const subtitleVariants: Variants = {
  hidden: { y: 20, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { delay: 0.2, duration: 0.4 } }
};

const overlayVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.5 } }
};

const iosPlayButtonVariants: Variants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { delay: 0.2, duration: 0.3 } },
  exit: { opacity: 0, y: 20, transition: { duration: 0.2 } }
};

export const AFKScreen: React.FC<AFKScreenProps> = ({ children, enabled = true }) => {
  const {
    isAFK,
    isReady,
    afkEligible,
    pipSuppressed,
    afkDuration,
    unlockAFK,
    afkPasswordEnabled,
    showIOSPlayButton,
    requestIOSPlayback,
  } = useAFK();
  const { t } = useI18n();
  const { isMobile, isTablet } = useResponsive();
  const musicPlayer = useMusicPlayer();
  const pavilionPlayback = useMusicPavilionPlayback();
  const pavilionClock = useMusicPavilionClock();
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [showUI, setShowUI] = useState(false);
  const [showPasswordField, setShowPasswordField] = useState(false);
  const [lockIconRotate, setLockIconRotate] = useState(false);
  const [videoLoadError, setVideoLoadError] = useState(false);
  
  const [isVideoPaused, setIsVideoPaused] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const [activeLayer, setActiveLayer] = useState<'A' | 'B'>('A');
  const [layerReady, setLayerReady] = useState<{ A: boolean; B: boolean }>({ A: false, B: false });
  
  const isVideoPausedRef = useRef(false);
  const isInitializedRef = useRef(false);
  const lockRotateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const wallpapers = (isMobile && !isTablet) ? MOBILE_WALLPAPERS : DESKTOP_WALLPAPERS;
  const totalCount = wallpapers.length;
  const shouldRenderAFK = Boolean(enabled && isReady && afkEligible && !pipSuppressed && isAFK && totalCount > 0);

  const activeMusicTrack = useMemo(() => {
    if (!shouldRenderAFK) return null;
    return resolveAfkPlayingTrack({
      pavilionTrack: pavilionPlayback.currentTrack,
      pavilionIsPlaying: Boolean(pavilionPlayback.roomState?.isPlaying),
      pavilionCurrentTime: pavilionClock.playbackTime,
      pavilionDuration: pavilionClock.duration,
      playerTrack: musicPlayer.currentTrack,
      playerIsPlaying: musicPlayer.isPlaying,
      playerCurrentTime: musicPlayer.currentTime,
      playerDuration: musicPlayer.duration,
      playerLyrics: musicPlayer.lyricsState,
    });
  }, [
    shouldRenderAFK,
    pavilionPlayback.currentTrack,
    pavilionPlayback.roomState?.isPlaying,
    pavilionClock.playbackTime,
    pavilionClock.duration,
    musicPlayer.currentTrack,
    musicPlayer.isPlaying,
    musicPlayer.currentTime,
    musicPlayer.duration,
    musicPlayer.lyricsState,
  ]);
  const hasActiveMusic = Boolean(activeMusicTrack);
  const shouldLoadWallpapers = shouldRenderAFK && !hasActiveMusic;
  const wallpaperGlassTokens = useMemo(() => getAfkGlassSurfaceTokens('dark'), []);
  
  const [currentIndex, setCurrentIndex] = useState(0);
  const [nextIndex, setNextIndex] = useState(1);
  const [isTransitioning, setIsTransitioning] = useState(false);
  
  const videoASrc = useRef<HTMLVideoElement>(null);
  const videoBSrc = useRef<HTMLVideoElement>(null);
  const activeLayerRef = useRef<'A' | 'B'>('A');
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const forceTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const healthCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mainLoopTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryCountRef = useRef<number>(0);
  const lastCurrentTimeRef = useRef<number>(0);
  const videoStartTimeRef = useRef<number>(0);

  // ========== 工具函数（必须在 useEffect 之前定义） ==========
  
  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) return `${mins} 分钟 ${secs} 秒`;
    return `${secs} 秒`;
  };

  const getVideoByLayer = useCallback((layer: 'A' | 'B') => {
    return layer === 'A' ? videoASrc.current : videoBSrc.current;
  }, []);

  // ========== useEffect ==========

  useEffect(() => {
    isVideoPausedRef.current = isVideoPaused;
  }, [isVideoPaused]);

  // 监听 iOS 播放请求事件
  useEffect(() => {
    const handleRequestPlay = () => {
      const currentVideo = getVideoByLayer(activeLayerRef.current);
      if (currentVideo && currentVideo.paused) {
        currentVideo.play().catch(() => {});
      }
      const backupVideo = getVideoByLayer(activeLayerRef.current === 'A' ? 'B' : 'A');
      if (backupVideo && backupVideo.paused && backupVideo.src) {
        backupVideo.play().catch(() => {});
      }
    };
    
    window.addEventListener('requestIOSVideoPlay', handleRequestPlay);
    return () => window.removeEventListener('requestIOSVideoPlay', handleRequestPlay);
  }, [getVideoByLayer]);

  useEffect(() => {
    const handleShowUI = () => {
      setShowUI(true);
      setShowPasswordField(false);
      setPassword('');
      setError(false);
      setLockIconRotate(false);
      window.dispatchEvent(new CustomEvent('afkUIShown'));
    };
    const handleHideUI = () => {
      setShowUI(false);
      setShowPasswordField(false);
      setPassword('');
      setError(false);
      setLockIconRotate(false);
      window.dispatchEvent(new CustomEvent('afkUIHidden'));
    };
    const handleToggleUI = () => {
      setShowUI(prev => {
        const newValue = !prev;
        if (newValue) {
          setShowPasswordField(false);
          setPassword('');
          setError(false);
          setLockIconRotate(false);
          window.dispatchEvent(new CustomEvent('afkUIShown'));
        } else {
          setShowPasswordField(false);
          setPassword('');
          setError(false);
          setLockIconRotate(false);
          window.dispatchEvent(new CustomEvent('afkUIHidden'));
        }
        return newValue;
      });
    };
    
    window.addEventListener('showAFKUI', handleShowUI);
    window.addEventListener('hideAFKUI', handleHideUI);
    window.addEventListener('toggleAFKUI', handleToggleUI);
    
    return () => {
      window.removeEventListener('showAFKUI', handleShowUI);
      window.removeEventListener('hideAFKUI', handleHideUI);
      window.removeEventListener('toggleAFKUI', handleToggleUI);
    };
  }, []);

  const releaseVideoResources = useCallback(() => {
    if (videoASrc.current) {
      videoASrc.current.pause();
      videoASrc.current.removeAttribute('src');
      videoASrc.current.load();
    }
    if (videoBSrc.current) {
      videoBSrc.current.pause();
      videoBSrc.current.removeAttribute('src');
      videoBSrc.current.load();
    }
  }, []);

  const [prevShouldRenderAFK, setPrevShouldRenderAFK] = useState(shouldRenderAFK);
  if (shouldRenderAFK !== prevShouldRenderAFK) {
    setPrevShouldRenderAFK(shouldRenderAFK);
    if (!shouldRenderAFK) {
      setShowUI(false);
      setShowPasswordField(false);
      setPassword('');
      setError(false);
      setLockIconRotate(false);
      setIsVideoPaused(false);
      setIsRepeating(false);
      setVideoLoadError(false);
      setLayerReady({ A: false, B: false });
    }
  }

  // 进入隐私保护模式时锁定页面背景滚动，退出或卸载时严格恢复，绝不遗留滚动锁
  useEffect(() => {
    if (!shouldRenderAFK || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [shouldRenderAFK]);

  useEffect(() => {
    if (!shouldRenderAFK) {
      retryCountRef.current = 0;
      isInitializedRef.current = false;

      // 退出动画期间仅暂停而不清空 src，防止 Android WebView 在淡出帧绘制默认巨大三角图标
      if (videoASrc.current) {
        videoASrc.current.pause();
      }
      if (videoBSrc.current) {
        videoBSrc.current.pause();
      }
    }
  }, [shouldRenderAFK]);

  const forcePlayVideoRef = useRef<(video: HTMLVideoElement, retry?: number) => void>(() => {});
  const performSmoothTransitionRef = useRef<() => void>(() => {});

  const forcePlayVideo = useCallback((video: HTMLVideoElement, retry = 0) => {
    if (!video) return;
    if (isVideoPausedRef.current) return;
    if (!video.src || video.src === '') {
      if (retry < 3) {
        setTimeout(() => forcePlayVideoRef.current(video, retry + 1), 300);
      }
      return;
    }
    
    const tryPlay = () => {
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            retryCountRef.current = 0;
            setVideoLoadError(false);
            videoStartTimeRef.current = Date.now();
          })
          .catch(() => {
            if (retry < 3) {
              setTimeout(() => {
                video.load();
                setTimeout(() => forcePlayVideoRef.current(video, retry + 1), 200);
              }, 500);
            } else {
              setVideoLoadError(true);
            }
          });
      }
    };
    
    if (video.readyState >= 2) {
      tryPlay();
    } else {
      const handleCanPlay = () => {
        video.removeEventListener('canplay', handleCanPlay);
        tryPlay();
      };
      video.addEventListener('canplay', handleCanPlay);
      setTimeout(() => {
        video.removeEventListener('canplay', handleCanPlay);
        if (retry < 3) forcePlayVideoRef.current(video, retry + 1);
      }, 2000);
    }
  }, []);

  const handleVideoError = useCallback(() => {
    setVideoLoadError(true);
  }, []);

  const loadVideoToLayer = useCallback((layer: 'A' | 'B', videoUrl: string, shouldPlay = false) => {
    const video = getVideoByLayer(layer);
    if (!video || !videoUrl) return;

    const currentSrc = video.currentSrc || video.getAttribute('src') || '';
    const isSameVideo = currentSrc === videoUrl && video.readyState >= 1;

    if (!isSameVideo) {
      setLayerReady(prev => ({ ...prev, [layer]: false }));
      video.pause();
      video.poster = TRANSPARENT_VIDEO_POSTER;
      video.src = videoUrl;
      video.load();
    } else if (video.readyState >= 2) {
      setLayerReady(prev => ({ ...prev, [layer]: true }));
    }
    video.loop = isRepeating;
    video.onerror = () => handleVideoError();
    
    if (shouldPlay && !isVideoPaused) {
      const handleCanPlay = () => {
        video.removeEventListener('canplay', handleCanPlay);
        if (video.readyState >= 2) {
          setLayerReady(prev => ({ ...prev, [layer]: true }));
        }
        if (!isVideoPaused) {
          video.play().catch(() => {});
        }
      };
      if (video.readyState >= 2) {
        setLayerReady(prev => ({ ...prev, [layer]: true }));
        video.play().catch(() => {});
      } else {
        video.addEventListener('canplay', handleCanPlay);
        setTimeout(() => {
          video.removeEventListener('canplay', handleCanPlay);
          if (!isVideoPaused) {
            video.play().catch(() => {});
          }
        }, 1000);
      }
    }
  }, [getVideoByLayer, handleVideoError, isRepeating, isVideoPaused]);

  const clearAllTimers = useCallback(() => {
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    if (forceTransitionTimerRef.current) clearTimeout(forceTransitionTimerRef.current);
    if (progressCheckRef.current) clearInterval(progressCheckRef.current);
    if (healthCheckRef.current) clearInterval(healthCheckRef.current);
    if (mainLoopTimerRef.current) clearInterval(mainLoopTimerRef.current);
    if (lockRotateTimerRef.current) clearTimeout(lockRotateTimerRef.current);
    if (errorResetTimerRef.current) clearTimeout(errorResetTimerRef.current);
    transitionTimerRef.current = null;
    forceTransitionTimerRef.current = null;
    progressCheckRef.current = null;
    healthCheckRef.current = null;
    mainLoopTimerRef.current = null;
    lockRotateTimerRef.current = null;
    errorResetTimerRef.current = null;
  }, []);

  const forceSwitchVideo = useCallback(() => {
    if (isTransitioning || !shouldLoadWallpapers || isRepeating || isVideoPaused) return;
    performSmoothTransitionRef.current();
  }, [isTransitioning, shouldLoadWallpapers, isRepeating, isVideoPaused]);

  const startMainLoop = useCallback(() => {
    if (mainLoopTimerRef.current) clearInterval(mainLoopTimerRef.current);
    mainLoopTimerRef.current = setInterval(() => forceSwitchVideo(), 180000);
  }, [forceSwitchVideo]);

  const preloadNextVideo = useCallback(() => {
    if (isTransitioning || isRepeating) return;
    const nextIdx = (currentIndex + 1) % totalCount;
    if (nextIdx === nextIndex) return;
    setNextIndex(nextIdx);
    const backupLayer = activeLayerRef.current === 'A' ? 'B' : 'A';
    const nextVideoUrl = wallpapers[nextIdx];
    if (nextVideoUrl) loadVideoToLayer(backupLayer, nextVideoUrl);
  }, [currentIndex, nextIndex, totalCount, wallpapers, loadVideoToLayer, isTransitioning, isRepeating]);

  const performSmoothTransition = useCallback(() => {
    if (isTransitioning || isRepeating) return;
    setIsTransitioning(true);
    
    const oldLayer = activeLayerRef.current;
    const newLayer = oldLayer === 'A' ? 'B' : 'A';
    const newVideo = getVideoByLayer(newLayer);
    const oldVideo = getVideoByLayer(oldLayer);
    const nextIdx = nextIndex;
    
    if (!newVideo) {
      setIsTransitioning(false);
      return;
    }
    
    if (newVideo.readyState < 2) {
      const currentVideoUrl = wallpapers[nextIdx];
      if (currentVideoUrl) loadVideoToLayer(newLayer, currentVideoUrl, true);
      setTimeout(() => {
        if (!isTransitioning) performSmoothTransitionRef.current();
      }, 1000);
      return;
    }
    
    newVideo.currentTime = 0;
    setLayerReady(prev => ({ ...prev, [newLayer]: true }));
    if (!isVideoPaused) newVideo.play().catch(() => {});
    if (oldVideo) {
      setTimeout(() => oldVideo.pause(), 500);
    }
    
    activeLayerRef.current = newLayer;
    setActiveLayer(newLayer);
    
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    transitionTimerRef.current = setTimeout(() => {
      setCurrentIndex(nextIdx);
      const afterNextIdx = (nextIdx + 1) % totalCount;
      setNextIndex(afterNextIdx);
      const backupLayer = activeLayerRef.current === 'A' ? 'B' : 'A';
      const nextVideoUrl = wallpapers[afterNextIdx];
      if (nextVideoUrl && !isRepeating) loadVideoToLayer(backupLayer, nextVideoUrl);
      setIsTransitioning(false);
      const currentVideo = getVideoByLayer(activeLayerRef.current);
      if (currentVideo && !currentVideo.paused && shouldLoadWallpapers && !isVideoPaused) {
        videoStartTimeRef.current = Date.now();
      }
    }, 500);
  }, [nextIndex, totalCount, wallpapers, getVideoByLayer, loadVideoToLayer, isTransitioning, shouldLoadWallpapers, isRepeating, isVideoPaused]);

  useEffect(() => {
    forcePlayVideoRef.current = forcePlayVideo;
    performSmoothTransitionRef.current = performSmoothTransition;
  }, [forcePlayVideo, performSmoothTransition]);

  const startProgressCheck = useCallback(() => {
    if (progressCheckRef.current) clearInterval(progressCheckRef.current);
    if (forceTransitionTimerRef.current) clearTimeout(forceTransitionTimerRef.current);
    forceTransitionTimerRef.current = setTimeout(() => {
      if (!isTransitioning && shouldLoadWallpapers && !isRepeating && !isVideoPaused) {
        performSmoothTransition();
      }
    }, 35000);
    
    progressCheckRef.current = setInterval(() => {
      const currentVideo = getVideoByLayer(activeLayerRef.current);
      if (!currentVideo || currentVideo.paused || currentVideo.ended) return;
      const duration = currentVideo.duration;
      const currentTime = currentVideo.currentTime;
      if (!isFinite(duration) || duration <= 0) return;
      const remaining = duration - currentTime;
      if (remaining <= 3 && remaining > 0 && !isTransitioning && !isRepeating) preloadNextVideo();
      if (remaining <= 0.3 && remaining > -0.5 && !isTransitioning && !isRepeating) performSmoothTransition();
    }, 200);
  }, [getVideoByLayer, isTransitioning, shouldLoadWallpapers, isRepeating, isVideoPaused, performSmoothTransition, preloadNextVideo]);

  const stopProgressCheck = useCallback(() => {
    if (progressCheckRef.current) clearInterval(progressCheckRef.current);
    if (forceTransitionTimerRef.current) clearTimeout(forceTransitionTimerRef.current);
  }, []);

  const startHealthCheck = useCallback(() => {
    if (healthCheckRef.current) clearInterval(healthCheckRef.current);
    healthCheckRef.current = setInterval(() => {
      const currentVideo = getVideoByLayer(activeLayerRef.current);
      if (!currentVideo || !shouldLoadWallpapers || isTransitioning || isVideoPaused) return;
      if (!currentVideo.paused && !currentVideo.ended) {
        if (lastCurrentTimeRef.current === currentVideo.currentTime && currentVideo.currentTime > 0) {
          currentVideo.play().catch(() => {});
        }
        lastCurrentTimeRef.current = currentVideo.currentTime;
      } else if (currentVideo.paused && !currentVideo.ended && currentVideo.readyState >= 2 && !isVideoPaused) {
        currentVideo.play().catch(() => {});
      }
    }, 5000);
  }, [getVideoByLayer, shouldLoadWallpapers, isTransitioning, isVideoPaused]);

  const stopHealthCheck = useCallback(() => {
    if (healthCheckRef.current) clearInterval(healthCheckRef.current);
  }, []);

  useEffect(() => {
    const currentLayer = activeLayerRef.current;
    const currentVideo = getVideoByLayer(currentLayer);
    if (!currentVideo || isTransitioning) {
      stopProgressCheck();
      stopHealthCheck();
      return;
    }
    
    const handleEnded = () => {
      if (!isTransitioning && !isRepeating) performSmoothTransition();
    };
    const handleCanPlay = () => {
      stopProgressCheck();
      stopHealthCheck();
      startProgressCheck();
      startHealthCheck();
    };
    
    currentVideo.addEventListener('ended', handleEnded);
    currentVideo.addEventListener('canplay', handleCanPlay);
    if (currentVideo.readyState >= 2) {
      startProgressCheck();
      startHealthCheck();
    }
    
    return () => {
      currentVideo.removeEventListener('ended', handleEnded);
      currentVideo.removeEventListener('canplay', handleCanPlay);
      stopProgressCheck();
      stopHealthCheck();
    };
  }, [getVideoByLayer, isTransitioning, isRepeating, performSmoothTransition, startProgressCheck, startHealthCheck, stopProgressCheck, stopHealthCheck]);

  useEffect(() => {
    if (shouldLoadWallpapers) {
      if (isInitializedRef.current) return;
      isInitializedRef.current = true;
      
      activeLayerRef.current = 'A';
      setActiveLayer('A');
      setLayerReady({ A: false, B: false });
      setIsTransitioning(false);
      setCurrentIndex(0);
      setNextIndex(1);
      lastCurrentTimeRef.current = 0;
      retryCountRef.current = 0;
      setVideoLoadError(false);
      setIsVideoPaused(false);
      setIsRepeating(false);
      clearAllTimers();
      loadVideoToLayer('A', wallpapers[0], true);
      if (totalCount > 1) loadVideoToLayer('B', wallpapers[1]);
      startMainLoop();
    } else {
      isInitializedRef.current = false;
      clearAllTimers();
      if (videoASrc.current) videoASrc.current.pause();
      if (videoBSrc.current) videoBSrc.current.pause();
    }
  }, [shouldLoadWallpapers, totalCount, wallpapers, loadVideoToLayer, startMainLoop, clearAllTimers]);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const handlePauseToggle = useCallback((paused: boolean) => {
    setIsVideoPaused(paused);
    const currentVideo = getVideoByLayer(activeLayerRef.current);
    if (currentVideo) {
      if (paused) currentVideo.pause();
      else currentVideo.play().catch(() => {});
    }
  }, [getVideoByLayer]);

  const handleRepeatToggle = useCallback((repeating: boolean) => {
    setIsRepeating(repeating);
    const currentVideo = getVideoByLayer(activeLayerRef.current);
    if (currentVideo) currentVideo.loop = repeating;
    if (!repeating) startMainLoop();
    else if (mainLoopTimerRef.current) clearInterval(mainLoopTimerRef.current);
  }, [getVideoByLayer, startMainLoop]);

  const handleSkip = useCallback(() => {
    if (isTransitioning) return;
    if (isRepeating) {
      setIsRepeating(false);
      const currentVideo = getVideoByLayer(activeLayerRef.current);
      if (currentVideo) currentVideo.loop = false;
    }
    performSmoothTransition();
  }, [isTransitioning, isRepeating, getVideoByLayer, performSmoothTransition]);

  const resetLocalUIState = useCallback(() => {
    setPassword('');
    setError(false);
    setShowPasswordField(false);
    setShowUI(false);
    setLockIconRotate(false);
    window.dispatchEvent(new CustomEvent('afkUIHidden'));
  }, []);

  const handleToggleUI = useCallback(() => {
    if (showUI) {
      resetLocalUIState();
      return;
    }
    setPassword('');
    setError(false);
    setShowPasswordField(false);
    setLockIconRotate(false);
    setShowUI(true);
    window.dispatchEvent(new CustomEvent('afkUIShown'));
  }, [resetLocalUIState, showUI]);

  // 统一干净退出逻辑：按 ESC 与点击「退出挂机模式」严格复用此入口，彻底清理状态与定时器
  const performCleanExit = useCallback(() => {
    clearAllTimers();
    resetLocalUIState();
    setIsVideoPaused(false);
    setIsRepeating(false);
    setVideoLoadError(false);
    unlockAFK('');
  }, [clearAllTimers, resetLocalUIState, unlockAFK]);

  // 捕获阶段监听 Escape，避免被底层弹窗/输入框/组件的 stopPropagation 吞掉，且无论焦点在何处均生效
  useEffect(() => {
    if (!shouldRenderAFK) return undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.code !== 'Escape') return;
      const action = resolveAfkEscapeAction({
        shouldRenderAFK,
        afkPasswordEnabled,
        showUI,
        showPasswordField,
        isMusicMode: hasActiveMusic,
      });
      if (action === 'ignore') return;

      e.preventDefault();
      e.stopPropagation();

      if (action === 'exit') {
        performCleanExit();
      } else if (action === 'hide_password') {
        setShowPasswordField(false);
        setPassword('');
        setError(false);
        setLockIconRotate(false);
      } else if (action === 'hide_ui') {
        resetLocalUIState();
      } else if (action === 'show_unlock_ui') {
        setShowUI(true);
        setShowPasswordField(true);
        setPassword('');
        setError(false);
        window.dispatchEvent(new CustomEvent('afkUIShown'));
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [
    shouldRenderAFK,
    afkPasswordEnabled,
    showUI,
    showPasswordField,
    hasActiveMusic,
    performCleanExit,
    resetLocalUIState,
  ]);

  const handleUnlockLocal = useCallback(() => {
    if (afkPasswordEnabled) {
      if (unlockAFK(password)) {
        clearAllTimers();
        resetLocalUIState();
        setIsVideoPaused(false);
        setIsRepeating(false);
        setVideoLoadError(false);
      } else {
        setError(true);
        setLockIconRotate(true);
        if (lockRotateTimerRef.current) clearTimeout(lockRotateTimerRef.current);
        if (errorResetTimerRef.current) clearTimeout(errorResetTimerRef.current);
        lockRotateTimerRef.current = setTimeout(() => {
          lockRotateTimerRef.current = null;
          setLockIconRotate(false);
        }, 500);
        errorResetTimerRef.current = setTimeout(() => {
          errorResetTimerRef.current = null;
          setError(false);
        }, 2000);
      }
    } else {
      performCleanExit();
    }
  }, [afkPasswordEnabled, clearAllTimers, password, performCleanExit, resetLocalUIState, unlockAFK]);

  const afkPortalContent = (
    <AnimatePresence onExitComplete={releaseVideoResources}>
      {shouldRenderAFK && (
        <motion.div
          key="omnige-afk-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={t('afk.privacyTitle', '隐私保护模式')}
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 bg-slate-950 overflow-hidden"
          style={{ zIndex: AFK_LAYER_Z_INDEX.OVERLAY }}
        >
          {activeMusicTrack ? (
            <AFKMusicShowcase
              track={activeMusicTrack}
              currentTime={activeMusicTrack.currentTime}
              duration={activeMusicTrack.duration}
              afkDuration={afkDuration}
              afkPasswordEnabled={afkPasswordEnabled}
              showUI={showUI}
              showPasswordField={showPasswordField}
              password={password}
              error={error}
              lockIconRotate={lockIconRotate}
              onToggleUI={handleToggleUI}
              onPasswordChange={(val) => {
                setPassword(val);
                if (error) setError(false);
              }}
              onOpenPasswordField={() => {
                setShowPasswordField(true);
                setError(false);
              }}
              onClosePasswordField={() => {
                setShowPasswordField(false);
                setPassword('');
                setError(false);
              }}
              onExitOrUnlock={handleUnlockLocal}
              formatDuration={formatDuration}
            />
          ) : (
            <>
              {/* 视频元素 - 绑定透明 poster 并在首帧就绪前隐藏，避免 Android WebView 闪现巨大默认播放三角 */}
              <video
                ref={videoASrc}
                poster={TRANSPARENT_VIDEO_POSTER}
                muted
                playsInline
                preload="auto"
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                loop={false}
                className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500 pointer-events-none"
                style={{
                  opacity: activeLayer === 'A' && layerReady.A ? 1 : 0,
                  visibility: (activeLayer === 'A' || isTransitioning) && layerReady.A ? 'visible' : 'hidden',
                }}
                onLoadedData={() => setLayerReady(prev => (prev.A ? prev : { ...prev, A: true }))}
                onPlaying={() => setLayerReady(prev => (prev.A ? prev : { ...prev, A: true }))}
                onError={handleVideoError}
              />
              <video
                ref={videoBSrc}
                poster={TRANSPARENT_VIDEO_POSTER}
                muted
                playsInline
                preload="auto"
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                loop={false}
                className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500 pointer-events-none"
                style={{
                  opacity: activeLayer === 'B' && layerReady.B ? 1 : 0,
                  visibility: (activeLayer === 'B' || isTransitioning) && layerReady.B ? 'visible' : 'hidden',
                }}
                onLoadedData={() => setLayerReady(prev => (prev.B ? prev : { ...prev, B: true }))}
                onPlaying={() => setLayerReady(prev => (prev.B ? prev : { ...prev, B: true }))}
                onError={handleVideoError}
              />
              {videoLoadError && (
                <div className="absolute inset-0 bg-gradient-to-br from-gray-900 to-gray-800" />
              )}
              {!videoLoadError && (
                <motion.div variants={overlayVariants} initial="hidden" animate="visible" className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/20 to-black/40" />
              )}
              
              <AnimatePresence>
                {showUI && (
                  <motion.div
                    variants={contentVariants}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    className="relative flex items-center justify-center w-full h-full px-4 pointer-events-none"
                    style={{ zIndex: AFK_LAYER_Z_INDEX.CONTENT }}
                  >
                    <div
                      className={`w-full max-w-md rounded-3xl p-6 sm:p-8 text-center pointer-events-auto ${wallpaperGlassTokens.panel}`}
                    >
                      <div className="mx-auto mb-5 flex justify-center">
                        <AfkGlassLockButton
                          expanded={false}
                          tone="dark"
                          size="lg"
                          errorShake={lockIconRotate}
                          asStaticVisual
                          ariaLabel={t('afk.privacyTitle', '隐私保护模式')}
                        />
                      </div>

                      <motion.h2
                        variants={titleVariants}
                        initial="hidden"
                        animate="visible"
                        className="inline-flex items-center justify-center gap-2 text-2xl sm:text-3xl font-bold text-white mb-2 drop-shadow-[0_4px_18px_rgba(0,0,0,0.4)]"
                      >
                        <ShieldCheck className="w-6 h-6 text-sky-200 shrink-0" />
                        <span>{t('afk.privacyTitle', '隐私保护模式')}</span>
                      </motion.h2>
                      <motion.p
                        variants={subtitleVariants}
                        initial="hidden"
                        animate="visible"
                        className={`${wallpaperGlassTokens.mutedText} text-sm sm:text-base mb-5`}
                      >
                        {t('afk.screenLocked', '您的屏幕已被锁定')}
                      </motion.p>

                      <motion.div
                        variants={durationVariants}
                        initial="hidden"
                        animate="visible"
                        className="inline-flex items-baseline gap-2 rounded-2xl bg-white/10 border border-white/15 px-4 py-2.5 mb-5 backdrop-blur-xl"
                      >
                        <span className={`text-xs sm:text-sm ${wallpaperGlassTokens.mutedText}`}>
                          {t('afk.awayPrefix', '已离开')}
                        </span>
                        <span className={`text-xl sm:text-2xl font-bold tabular-nums ${wallpaperGlassTokens.accentText}`}>
                          {formatDuration(afkDuration)}
                        </span>
                      </motion.div>

                      {/* 轻量毛玻璃壁纸控制条（仅无歌壁纸态显示） */}
                      <div className="flex items-center justify-center gap-2 mb-5">
                        <button
                          type="button"
                          onClick={() => handlePauseToggle(!isVideoPaused)}
                          title={isVideoPaused ? t('afk.playWallpaper', '播放壁纸') : t('afk.pauseWallpaper', '暂停壁纸')}
                          aria-label={isVideoPaused ? t('afk.playWallpaper', '播放壁纸') : t('afk.pauseWallpaper', '暂停壁纸')}
                          className={`min-h-[44px] min-w-[44px] px-3 rounded-2xl inline-flex items-center justify-center gap-1.5 text-xs font-medium transition cursor-pointer ${wallpaperGlassTokens.chipButton}`}
                        >
                          {isVideoPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                          <span className="hidden sm:inline">
                            {isVideoPaused ? t('afk.playWallpaper', '播放壁纸') : t('afk.pauseWallpaper', '暂停壁纸')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRepeatToggle(!isRepeating)}
                          title={isRepeating ? t('afk.cancelRepeat', '取消循环') : t('afk.repeatWallpaper', '循环播放')}
                          aria-label={isRepeating ? t('afk.cancelRepeat', '取消循环') : t('afk.repeatWallpaper', '循环播放')}
                          className={`min-h-[44px] min-w-[44px] px-3 rounded-2xl inline-flex items-center justify-center gap-1.5 text-xs font-medium transition cursor-pointer ${
                            isRepeating
                              ? 'bg-sky-400/28 border border-sky-200/45 text-sky-50 backdrop-blur-xl'
                              : wallpaperGlassTokens.chipButton
                          }`}
                        >
                          <Repeat className="w-4 h-4" />
                          <span className="hidden sm:inline">
                            {isRepeating ? t('afk.cancelRepeat', '取消循环') : t('afk.repeatWallpaper', '循环播放')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSkip}
                          title={t('afk.skipWallpaper', '切换壁纸')}
                          aria-label={t('afk.skipWallpaper', '切换壁纸')}
                          className={`min-h-[44px] min-w-[44px] px-3 rounded-2xl inline-flex items-center justify-center gap-1.5 text-xs font-medium transition cursor-pointer ${wallpaperGlassTokens.chipButton}`}
                        >
                          <SkipForward className="w-4 h-4" />
                          <span className="hidden sm:inline">{t('afk.skipWallpaper', '切换壁纸')}</span>
                        </button>
                      </div>

                      {/* iOS 播放按钮 - 当视频未自动播放时显示 */}
                      <AnimatePresence>
                        {showIOSPlayButton && (
                          <motion.div
                            variants={iosPlayButtonVariants}
                            initial="hidden"
                            animate="visible"
                            exit="exit"
                            className="mb-5"
                          >
                            <button
                              type="button"
                              onClick={requestIOSPlayback}
                              className={`min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-medium inline-flex items-center gap-2 mx-auto transition cursor-pointer ${wallpaperGlassTokens.chipButton}`}
                            >
                              <Play className="w-4 h-4 fill-current" />
                              点击播放动态壁纸
                            </button>
                            <p className="text-white/45 text-xs mt-2">iOS 设备需要手动点击播放</p>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <AnimatePresence mode="wait">
                        {afkPasswordEnabled && showPasswordField && (
                          <motion.div
                            key="password-input"
                            variants={inputVariants}
                            initial="hidden"
                            animate="visible"
                            exit="exit"
                            className="space-y-2.5 mb-4"
                          >
                            <input
                              type="password"
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                if (error) setError(false);
                              }}
                              onKeyDown={(e) => e.key === 'Enter' && handleUnlockLocal()}
                              placeholder={t('afk.enterPasswordPlaceholder', '输入解锁密码')}
                              aria-label={t('afk.enterPasswordPlaceholder', '输入解锁密码')}
                              autoFocus
                              className={`w-full min-h-[44px] px-4 py-2.5 border rounded-2xl text-base sm:text-sm focus:outline-none focus:ring-2 transition ${wallpaperGlassTokens.input}`}
                            />
                            {error && (
                              <motion.p
                                initial={{ opacity: 0, y: -8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="text-rose-300 text-xs"
                              >
                                {t('afk.wrongPassword', '密码错误，请重试')}
                              </motion.p>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <motion.div
                        variants={buttonVariants}
                        initial="hidden"
                        animate="visible"
                        whileHover="hover"
                        whileTap="tap"
                        className="space-y-3.5"
                      >
                        {!showPasswordField ? (
                          afkPasswordEnabled ? (
                            <button
                              type="button"
                              onClick={() => setShowPasswordField(true)}
                              className="w-full min-h-[44px] px-6 py-2.5 rounded-2xl bg-sky-500/30 hover:bg-sky-500/42 border border-sky-200/40 text-sm font-semibold text-white transition shadow-lg cursor-pointer"
                            >
                              {t('afk.enterPasswordUnlock', '输入密码解锁')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleUnlockLocal}
                              className={`w-full min-h-[44px] px-6 py-2.5 rounded-2xl text-sm font-semibold transition shadow-lg cursor-pointer ${wallpaperGlassTokens.chipButton}`}
                            >
                              {t('afk.exitMode', '退出挂机模式')}
                            </button>
                          )
                        ) : (
                          <div className="flex gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowPasswordField(false);
                                setPassword('');
                                setError(false);
                              }}
                              className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl text-sm font-medium transition cursor-pointer ${wallpaperGlassTokens.chipButton}`}
                            >
                              {t('common.cancel', '取消')}
                            </button>
                            <button
                              type="button"
                              onClick={handleUnlockLocal}
                              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-500/78 hover:bg-sky-500/92 border border-sky-200/40 text-sm font-semibold text-white transition shadow-lg cursor-pointer"
                            >
                              {t('afk.unlock', '解锁')}
                            </button>
                          </div>
                        )}

                        <p className={`text-xs ${wallpaperGlassTokens.mutedText}`}>
                          {afkPasswordEnabled ? (
                            <>
                              {t('afk.escPasswordHintPrefix', '按 ')}{' '}
                              <kbd className={`px-2 py-0.5 rounded-md border text-[10px] font-mono ${wallpaperGlassTokens.kbd}`}>
                                ESC
                              </kbd>{' '}
                              {showPasswordField
                                ? t('afk.escPasswordHintSuffix', '切换解锁框')
                                : t('afk.escClosePanelSuffix', '关闭面板')}
                            </>
                          ) : (
                            <>
                              {t('afk.escExitHintPrefix', '按 ')}{' '}
                              <kbd className={`px-2 py-0.5 rounded-md border text-[10px] font-mono ${wallpaperGlassTokens.kbd}`}>
                                ESC
                              </kbd>{' '}
                              {t('afk.escExitHintSuffix', '退出挂机模式')}
                            </>
                          )}
                        </p>
                      </motion.div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {children}
      
      <DraggableAFKStatus
        enabled={enabled && isReady && afkEligible && !pipSuppressed && !hasActiveMusic}
        isExpanded={showUI}
        tone="dark"
        size="md"
        errorShake={lockIconRotate}
        onToggleUI={handleToggleUI}
      />
      
      {typeof document !== 'undefined' ? createPortal(afkPortalContent, document.body) : null}
    </>
  );
};

export default AFKScreen;