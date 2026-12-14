/* eslint-disable react-refresh/only-export-components */
// client/src/contexts/MusicPlayerContext.tsx
import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  musicApi,
  extractYouTubeVideoId,
  extractBilibiliBvid,
  normalizeCanonicalVideoUrl,
  type MusicPlatform,
} from '../services/musicApi';
import { type LrcLine } from '../services/lyricsApi';
import type { PlaybackOrigin } from './ChatOriginContext';

export interface GlobalMusicTrack {
  id?: string;
  title: string;
  artist: string;
  channelName?: string;
  publishDate?: string;
  coverUrl: string;
  videoUrl: string;
  platform: MusicPlatform;
  duration?: string;
  durationSeconds?: number;
}

export interface GlobalLyricsState {
  status: 'idle' | 'loading' | 'synced' | 'static' | 'empty' | 'error';
  lines: LrcLine[];
  plainText: string;
  normalizedTitle?: string;
  normalizedArtist?: string;
  matchedTrackName?: string;
  matchedArtistName?: string;
  usedAi?: boolean;
  error?: string;
}

interface MusicPlayerContextValue {
  currentTrack: GlobalMusicTrack | null;
  currentTrackKey: string | null;
  origin: PlaybackOrigin | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  isLyricsOpen: boolean;
  isVideoOpen: boolean;
  isMinimized: boolean;
  lyricsState: GlobalLyricsState;
  activeLyricIndex: number;
  canReturnToOrigin: boolean;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  getTrackKey: (track: Pick<GlobalMusicTrack, 'videoUrl' | 'platform' | 'id'>) => string;
  playTrack: (track: GlobalMusicTrack, trackOrigin?: PlaybackOrigin | null) => void;
  togglePlayPause: () => void;
  seekTo: (seconds: number) => void;
  stopAndClose: () => void;
  setLyricsOpen: (open: boolean) => void;
  toggleLyricsOpen: () => void;
  setVideoOpen: (open: boolean) => void;
  toggleVideoOpen: () => void;
  setMinimized: (minimized: boolean) => void;
  retryLyrics: () => void;
  returnToOrigin: () => void;
  notifyIframeLoaded: () => void;
  reportTimeAndDuration: (time?: number, dur?: number, playing?: boolean) => void;
}

const INITIAL_LYRICS_STATE: GlobalLyricsState = {
  status: 'idle',
  lines: [],
  plainText: '',
};

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

function parseDurationString(durationStr?: string): number {
  if (!durationStr) return 0;
  const parts = durationStr.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function buildTrackKey(track: Pick<GlobalMusicTrack, 'videoUrl' | 'platform' | 'id'>): string {
  const platform = track.platform || 'youtube';
  if (platform === 'youtube') {
    const ytId = extractYouTubeVideoId(track.videoUrl) || track.id;
    if (ytId) return `youtube:${ytId}`;
  }
  if (platform === 'bilibili') {
    const bvid = extractBilibiliBvid(track.videoUrl) || track.id;
    if (bvid) return `bilibili:${bvid}`;
  }
  return `${platform}:${track.id || track.videoUrl}`;
}

export const MusicPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const [currentTrack, setCurrentTrack] = useState<GlobalMusicTrack | null>(null);
  const [origin, setOrigin] = useState<PlaybackOrigin | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [isMinimized, setMinimized] = useState(false);
  const [lyricsState, setLyricsState] = useState<GlobalLyricsState>(INITIAL_LYRICS_STATE);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastRemoteTickAtRef = useRef<number>(0);
  const activeTrackKeyRef = useRef<string | null>(null);

  const currentTrackKey = useMemo(
    () => (currentTrack ? buildTrackKey(currentTrack) : null),
    [currentTrack]
  );

  const loadLyricsForTrack = useCallback(async (track: GlobalMusicTrack, trackKey: string) => {
    setLyricsState({
      status: 'loading',
      lines: [],
      plainText: '',
    });

    try {
      const durSec =
        track.durationSeconds && track.durationSeconds > 0
          ? track.durationSeconds
          : parseDurationString(track.duration);

      const res = await musicApi.fetchLyrics(
        track.title,
        track.artist,
        durSec > 0 ? durSec : undefined,
        track.channelName
      );

      // Discard stale response if user switched songs meanwhile
      if (activeTrackKeyRef.current !== trackKey) return;

      if (res.success && res.lines && res.lines.length > 0) {
        setLyricsState({
          status: 'synced',
          lines: res.lines,
          plainText: res.plain || '',
          normalizedTitle: res.normalizedTitle,
          normalizedArtist: res.normalizedArtist,
          matchedTrackName: res.matchedTrackName,
          matchedArtistName: res.matchedArtistName,
          usedAi: res.usedAi,
        });
      } else if (res.success && (res.plain || res.synced)) {
        const plain = (res.plain || res.synced || '')
          .replace(/\[\d{1,3}:\d{2}(?:[:.]\d{1,3})?\]/g, '')
          .trim();
        if (plain) {
          setLyricsState({
            status: 'static',
            lines: [],
            plainText: plain,
            normalizedTitle: res.normalizedTitle,
            normalizedArtist: res.normalizedArtist,
            matchedTrackName: res.matchedTrackName,
            matchedArtistName: res.matchedArtistName,
            usedAi: res.usedAi,
          });
        } else {
          setLyricsState({
            status: 'empty',
            lines: [],
            plainText: '',
            normalizedTitle: res.normalizedTitle,
            normalizedArtist: res.normalizedArtist,
            usedAi: res.usedAi,
            error: 'LRCLIB 暂未收录该歌曲歌词',
          });
        }
      } else {
        setLyricsState({
          status: 'empty',
          lines: [],
          plainText: '',
          normalizedTitle: res.normalizedTitle,
          normalizedArtist: res.normalizedArtist,
          usedAi: res.usedAi,
          error: res.error || 'LRCLIB 暂未收录该歌曲歌词',
        });
      }
    } catch {
      if (activeTrackKeyRef.current !== trackKey) return;
      setLyricsState({
        status: 'error',
        lines: [],
        plainText: '',
        error: '歌词服务连接超时，请点击重试',
      });
    }
  }, []);

  const postYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      '*'
    );
  }, []);

  const currentTrackRef = useRef(currentTrack);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const notifyIframeLoaded = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    const track = currentTrackRef.current;
    if (!win || !track || track.platform !== 'youtube') return;
    try {
      win.postMessage(
        JSON.stringify({
          event: 'listening',
          id: 'omnige-yt-player',
          channel: 'widget',
        }),
        '*'
      );
      setTimeout(() => {
        postYouTubeCommand('addEventListener', ['onStateChange']);
        if (isPlayingRef.current) {
          postYouTubeCommand('playVideo');
        }
      }, 150);
    } catch {
      // ignore cross-origin postMessage errors
    }
    setIsBuffering(false);
  }, [postYouTubeCommand]);

  const reportTimeAndDuration = useCallback(
    (time?: number, dur?: number, playing?: boolean) => {
      lastRemoteTickAtRef.current = Date.now();
      if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
        setCurrentTime(time);
      }
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        setDuration(dur);
      }
      if (typeof playing === 'boolean') {
        setIsPlaying(playing);
        setIsBuffering(false);
      }
    },
    []
  );

  // Listen to YouTube IFrame API messages globally
  useEffect(() => {
    if (!currentTrack || currentTrack.platform !== 'youtube') return;

    const handleMessage = (event: MessageEvent) => {
      if (
        !event.origin.includes('youtube.com') &&
        !event.origin.includes('youtube-nocookie.com')
      ) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data || typeof data !== 'object') return;

        if (data.event === 'infoDelivery' && data.info) {
          const info = data.info;
          const timeVal = typeof info.currentTime === 'number' ? info.currentTime : undefined;
          const durVal = typeof info.duration === 'number' ? info.duration : undefined;
          const stateVal = typeof info.playerState === 'number' ? info.playerState : undefined;
          if (stateVal === 3) {
            setIsBuffering(true);
          }
          reportTimeAndDuration(
            timeVal,
            durVal,
            stateVal === 1 ? true : stateVal === 2 || stateVal === 0 ? false : undefined
          );
          return;
        }

        if (data.event === 'onStateChange') {
          const state = data.info;
          if (state === 1) {
            setIsPlaying(true);
            setIsBuffering(false);
          } else if (state === 2 || state === 0) {
            setIsPlaying(false);
            setIsBuffering(false);
            if (state === 0 && duration > 0) setCurrentTime(duration);
          } else if (state === 3) {
            setIsBuffering(true);
          }
        }
        if (data.event === 'onCurrentTime' && typeof data.info === 'number') {
          reportTimeAndDuration(data.info, undefined, undefined);
        }
        if (data.event === 'onDuration' && typeof data.info === 'number') {
          reportTimeAndDuration(undefined, data.info, undefined);
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [currentTrack, duration, reportTimeAndDuration]);

  // Wall-clock interpolation fallback for Bilibili / embeds / throttled WebViews
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    if (currentTrack.platform === 'audio') return;

    const timer = setInterval(() => {
      // If YouTube iframe delivered fresh remote timestamp within last 1.2s, skip local tick
      if (
        currentTrack.platform === 'youtube' &&
        Date.now() - lastRemoteTickAtRef.current < 1200
      ) {
        return;
      }
      setCurrentTime((prev) => {
        const next = prev + 0.25;
        if (duration > 0 && next >= duration) {
          return duration;
        }
        return next;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [isPlaying, currentTrack, duration]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    const nextPlaying = !isPlaying;

    if (currentTrack.platform === 'audio' && audioRef.current) {
      if (nextPlaying) {
        void audioRef.current.play().catch(() => {});
      } else {
        audioRef.current.pause();
      }
      setIsPlaying(nextPlaying);
      return;
    }

    if (currentTrack.platform === 'youtube') {
      postYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
      setIsPlaying(nextPlaying);
      return;
    }

    setIsPlaying(nextPlaying);
  }, [currentTrack, isPlaying, postYouTubeCommand]);

  const seekTo = useCallback(
    (seconds: number) => {
      if (!currentTrack) return;
      const clamped = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
      setCurrentTime(clamped);

      if (currentTrack.platform === 'audio' && audioRef.current) {
        audioRef.current.currentTime = clamped;
        return;
      }
      if (currentTrack.platform === 'youtube') {
        postYouTubeCommand('seekTo', [clamped, true]);
      }
    },
    [currentTrack, duration, postYouTubeCommand]
  );

  const playTrack = useCallback(
    (rawTrack: GlobalMusicTrack, trackOrigin?: PlaybackOrigin | null) => {
      const canonicalUrl = normalizeCanonicalVideoUrl(rawTrack.videoUrl, rawTrack.platform);
      const track: GlobalMusicTrack = {
        ...rawTrack,
        videoUrl: canonicalUrl || rawTrack.videoUrl,
      };
      const nextKey = buildTrackKey(track);

      if (trackOrigin) {
        setOrigin(trackOrigin);
      } else if (!origin) {
        setOrigin({
          route: `${location.pathname}${location.search}`,
          label: '原对话',
          type: 'other',
        });
      }

      if (activeTrackKeyRef.current === nextKey && currentTrack) {
        setMinimized(false);
        togglePlayPause();
        return;
      }

      activeTrackKeyRef.current = nextKey;
      lastRemoteTickAtRef.current = 0;

      const initialDuration =
        track.durationSeconds && track.durationSeconds > 0
          ? track.durationSeconds
          : parseDurationString(track.duration);

      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(initialDuration);
      setIsPlaying(true);
      setIsBuffering(true);
      setIsVideoOpen(false);
      setMinimized(false);

      void loadLyricsForTrack(track, nextKey);
    },
    [currentTrack, loadLyricsForTrack, location.pathname, location.search, origin, togglePlayPause]
  );

  const stopAndClose = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    activeTrackKeyRef.current = null;
    setCurrentTrack(null);
    setOrigin(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setIsLyricsOpen(false);
    setIsVideoOpen(false);
    setMinimized(false);
    setLyricsState(INITIAL_LYRICS_STATE);
  }, []);

  const retryLyrics = useCallback(() => {
    if (!currentTrack || !currentTrackKey) return;
    void loadLyricsForTrack(currentTrack, currentTrackKey);
  }, [currentTrack, currentTrackKey, loadLyricsForTrack]);

  const canReturnToOrigin = useMemo(() => {
    if (!origin?.route) return false;
    const currentFull = `${location.pathname}${location.search}`;
    return currentFull !== origin.route && location.pathname !== origin.route.split('?')[0];
  }, [location.pathname, location.search, origin]);

  const returnToOrigin = useCallback(() => {
    if (!origin?.route) return;
    setIsLyricsOpen(false);
    navigate(origin.route);
  }, [navigate, origin]);

  const activeLyricIndex = useMemo(() => {
    if (lyricsState.status !== 'synced' || lyricsState.lines.length === 0) return -1;
    const lines = lyricsState.lines;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (currentTime + 0.15 >= lines[i].time) {
        return i;
      }
    }
    return -1;
  }, [currentTime, lyricsState.lines, lyricsState.status]);

  const value = useMemo<MusicPlayerContextValue>(
    () => ({
      currentTrack,
      currentTrackKey,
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
      getTrackKey: buildTrackKey,
      playTrack,
      togglePlayPause,
      seekTo,
      stopAndClose,
      setLyricsOpen: setIsLyricsOpen,
      toggleLyricsOpen: () => setIsLyricsOpen((v) => !v),
      setVideoOpen: setIsVideoOpen,
      toggleVideoOpen: () => setIsVideoOpen((v) => !v),
      setMinimized,
      retryLyrics,
      returnToOrigin,
      notifyIframeLoaded,
      reportTimeAndDuration,
    }),
    [
      activeLyricIndex,
      canReturnToOrigin,
      currentTime,
      currentTrack,
      currentTrackKey,
      duration,
      isBuffering,
      isLyricsOpen,
      isMinimized,
      isPlaying,
      isVideoOpen,
      lyricsState,
      notifyIframeLoaded,
      origin,
      playTrack,
      reportTimeAndDuration,
      retryLyrics,
      returnToOrigin,
      seekTo,
      stopAndClose,
      togglePlayPause,
    ]
  );

  return <MusicPlayerContext.Provider value={value}>{children}</MusicPlayerContext.Provider>;
};

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used within MusicPlayerProvider');
  }
  return ctx;
}
