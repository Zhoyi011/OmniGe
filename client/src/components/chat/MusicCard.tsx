// client/src/components/chat/MusicCard.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Play,
  Pause,
  ListMusic,
  ExternalLink,
  Disc3,
  Sparkles,
  RotateCcw,
  ChevronUp,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  extractYouTubeVideoId,
  extractBilibiliBvid,
  musicApi,
  normalizeCanonicalVideoUrl,
  type LyricsResponse,
  type MusicPlatform,
} from '../../services/musicApi';
import { storedRecordToLyricsResponse } from '../../services/lyricsApi';
import {
  buildCanonicalTrackIdentity,
  subscribeLyricsUpdates,
} from '../../services/lyricsCacheService';
import { useMusicPlayer, buildTrackKey } from '../../contexts/MusicPlayerContext';
import { useChatOrigin, type PlaybackOrigin } from '../../contexts/ChatOriginContext';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { openLink } from '../../utils/openLink';

interface MusicCardProps {
  id?: string;
  title: string;
  artist: string;
  channelName?: string;
  publishDate?: string;
  coverUrl: string;
  videoUrl: string;
  platform?: MusicPlatform;
  isOwn?: boolean;
  duration?: string;
  durationSeconds?: number;
  origin?: PlaybackOrigin | null;
}

const PLATFORM_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  bilibili: 'Bilibili',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  netease: '网易云',
  qqmusic: 'QQ音乐',
  audio: '音频',
  external: '音乐链接',
};

function formatDurationBadge(duration?: string, durationSeconds?: number): string {
  if (duration && duration.trim()) return duration.trim();
  if (durationSeconds && Number.isFinite(durationSeconds) && durationSeconds > 0) {
    const total = Math.floor(durationSeconds);
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }
  return '';
}

const MusicCard: React.FC<MusicCardProps> = ({
  id,
  title,
  artist,
  channelName,
  publishDate,
  coverUrl,
  videoUrl,
  platform = 'youtube',
  isOwn = false,
  duration,
  durationSeconds,
  origin: explicitOrigin,
}) => {
  const {
    currentTrackKey,
    isPlaying,
    isBuffering,
    playbackError,
    currentTime,
    duration: globalDuration,
    activeLyricIndex,
    playTrack,
    seekTo,
  } = useMusicPlayer();
  const contextOrigin = useChatOrigin();
  const { openQuickByok } = useByokPrompt();

  const [imgFailed, setImgFailed] = useState(false);
  const [lyricsExpanded, setLyricsExpanded] = useState(false);
  const [aiSearching, setAiSearching] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const [cacheLookupState, setCacheLookupState] = useState<{
    key: string;
    res: LyricsResponse | null;
  }>({ key: '', res: null });

  const lyricsScrollRef = useRef<HTMLDivElement>(null);
  const aiLookupRetryRef = useRef<(forceRefresh: boolean) => void>(() => {});
  const aiSearchLockRef = useRef(false);

  const canonicalUrl = useMemo(
    () => normalizeCanonicalVideoUrl(videoUrl, platform),
    [videoUrl, platform]
  );

  const resolvedId = useMemo(() => {
    if (id) return id;
    if (platform === 'youtube') return extractYouTubeVideoId(videoUrl) || undefined;
    if (platform === 'bilibili') return extractBilibiliBvid(videoUrl) || undefined;
    return undefined;
  }, [id, platform, videoUrl]);

  const isInvalidMedia = useMemo(() => {
    if (!videoUrl || !videoUrl.trim()) return true;
    if (platform === 'youtube' && !extractYouTubeVideoId(videoUrl)) return true;
    if (
      platform === 'bilibili' &&
      !extractBilibiliBvid(videoUrl) &&
      !/b23\.tv/i.test(videoUrl) &&
      !/bilibili\.com\/video\//i.test(videoUrl)
    ) {
      return true;
    }
    return false;
  }, [platform, videoUrl]);

  const trackPayload = useMemo(
    () => ({
      id: resolvedId,
      title: title || '未命名曲目',
      artist: artist || channelName || PLATFORM_LABELS[platform] || '音乐分享',
      channelName,
      publishDate,
      coverUrl: coverUrl || '',
      videoUrl: canonicalUrl || videoUrl,
      platform,
      duration,
      durationSeconds,
    }),
    [
      artist,
      canonicalUrl,
      channelName,
      coverUrl,
      duration,
      durationSeconds,
      platform,
      publishDate,
      resolvedId,
      title,
      videoUrl,
    ]
  );

  const trackIdentity = useMemo(
    () => buildCanonicalTrackIdentity(trackPayload),
    [trackPayload]
  );

  const checkingCache = !isInvalidMedia && cacheLookupState.key !== trackIdentity.trackKey;
  const cachedLyrics =
    cacheLookupState.key === trackIdentity.trackKey ? cacheLookupState.res : null;

  const thisTrackKey = useMemo(() => buildTrackKey(trackPayload), [trackPayload]);
  const isCurrentTrack = currentTrackKey === thisTrackKey;
  const isThisPlaying = isCurrentTrack && isPlaying;
  const isThisBuffering = isCurrentTrack && isPlaying && isBuffering;
  const isThisError = isCurrentTrack && Boolean(playbackError);
  const activeOrigin = explicitOrigin ?? contextOrigin;

  // 自动读取本地 IndexedDB / 共享云端存储中的已保存歌词（绝不自动触发 AI）
  useEffect(() => {
    if (isInvalidMedia) {
      return;
    }

    let cancelled = false;
    const lookupKey = trackIdentity.trackKey;

    void musicApi
      .lookupCachedLyrics(trackPayload)
      .then((res) => {
        if (cancelled) return;
        setCacheLookupState({ key: lookupKey, res: res.success ? res : null });
        setLyricsError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setCacheLookupState({ key: lookupKey, res: null });
      });

    return () => {
      cancelled = true;
    };
  }, [isInvalidMedia, trackIdentity.trackKey, trackPayload]);

  // 跨卡片与播放器实时同步：任一处 AI 查找保存后，同歌曲所有卡片立即更新
  useEffect(() => {
    if (isInvalidMedia) return;
    const lookupKey = trackIdentity.trackKey;
    return subscribeLyricsUpdates(({ trackKey, metaKey, record }) => {
      const matches =
        trackKey === lookupKey ||
        (Boolean(metaKey) && Boolean(trackIdentity.metaKey) && metaKey === trackIdentity.metaKey);
      if (!matches) return;
      const hydrated = storedRecordToLyricsResponse(record);
      if (hydrated.success) {
        setCacheLookupState({ key: lookupKey, res: hydrated });
        setLyricsError(null);
      }
    });
  }, [isInvalidMedia, trackIdentity.metaKey, trackIdentity.trackKey]);

  // 当前播放卡片展开内联滚动歌词时自动高亮居中
  useEffect(() => {
    if (!lyricsExpanded || !isCurrentTrack || !cachedLyrics?.isSynced || activeLyricIndex < 0) {
      return;
    }
    const container = lyricsScrollRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-card-lyric-index="${activeLyricIndex}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex, cachedLyrics?.isSynced, isCurrentTrack, lyricsExpanded]);

  const hasSavedLyrics = Boolean(
    cachedLyrics?.success &&
      ((cachedLyrics.lines && cachedLyrics.lines.length > 0) ||
        (cachedLyrics.plain && cachedLyrics.plain.trim()))
  );

  const runAiLyricsLookup = useCallback(
    async (forceRefresh: boolean) => {
      if (aiSearching || aiSearchLockRef.current) return;
      aiSearchLockRef.current = true;
      setAiSearching(true);
      setLyricsError(null);
      setLyricsExpanded(true);

      try {
        const res = await musicApi.findAndSaveLyricsWithAi(trackPayload, {
          forceRefresh,
          previousMatchedTitle: cachedLyrics?.matchedTrackName,
          previousMatchedArtist: cachedLyrics?.matchedArtistName,
          previousSource: cachedLyrics?.source,
        });

        if (res.success) {
          setCacheLookupState({ key: trackIdentity.trackKey, res });
          setLyricsError(null);
          toast.success(
            res.savedCloud
              ? '歌词已保存至全站共享曲库与本地缓存'
              : '歌词已保存至本地缓存，后续直接复用'
          );
        } else {
          const msg = res.error || '暂未检索到该歌曲的准确歌词，请稍后再试或点击重新查找';
          setLyricsError(msg);
          toast.error(msg);
        }
      } catch (err) {
        if (err instanceof ByokRequiredError) {
          aiSearchLockRef.current = false;
          setAiSearching(false);
          openQuickByok({
            reason:
              '使用 AI 查找并保存歌词前，请先绑定您自己的 API 密钥（查出后将保存至全站共享曲库与本地缓存，后续不再重复消耗额度）。',
            onSuccess: () => {
              aiLookupRetryRef.current(forceRefresh);
            },
          });
          return;
        }
        const msg =
          err instanceof Error && err.message ? err.message : 'AI 查找歌词失败，请稍后重试';
        setLyricsError(msg);
        toast.error(msg);
      } finally {
        aiSearchLockRef.current = false;
        setAiSearching(false);
      }
    },
    [
      aiSearching,
      cachedLyrics,
      openQuickByok,
      trackIdentity.trackKey,
      trackPayload,
    ]
  );

  useEffect(() => {
    aiLookupRetryRef.current = (forceRefresh: boolean) => {
      void runAiLyricsLookup(forceRefresh);
    };
  }, [runAiLyricsLookup]);

  const stopGesturePropagation = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const blurActiveTextInput = () => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
    ) {
      active.blur();
    }
  };

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    blurActiveTextInput();
    playTrack(trackPayload, activeOrigin);
  };

  const handleToggleLyricsPanel = (e: React.MouseEvent) => {
    e.stopPropagation();
    blurActiveTextInput();
    setLyricsExpanded((prev) => !prev);
  };

  const handleAiFindClick = (e: React.MouseEvent, forceRefresh: boolean) => {
    e.stopPropagation();
    void runAiLyricsLookup(forceRefresh);
  };

  const handleOpenExternal = (e: React.MouseEvent) => {
    e.stopPropagation();
    openLink(canonicalUrl || videoUrl);
  };

  const handleCardLyricLineClick = (e: React.MouseEvent, time: number) => {
    e.stopPropagation();
    if (isCurrentTrack) {
      seekTo(time);
    } else {
      blurActiveTextInput();
      playTrack(trackPayload, activeOrigin);
    }
  };

  if (isInvalidMedia) {
    return (
      <div
        className={`w-[252px] sm:w-[292px] max-w-full rounded-2xl px-3 py-2.5 text-xs border ${
          isOwn
            ? 'bg-sky-600/20 border-white/20 text-white/80'
            : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200/70 dark:border-slate-700 text-slate-500 dark:text-slate-400'
        }`}
      >
        无效的音视频链接
      </div>
    );
  }

  const displayAuthor =
    channelName && channelName !== '未知频道' ? channelName : artist || '未知歌手';
  const durationBadge = formatDurationBadge(duration, durationSeconds);
  const platformLabel = PLATFORM_LABELS[platform] || '音乐';
  const progressPct =
    isCurrentTrack && globalDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / globalDuration) * 100))
      : 0;

  const syncedLines = cachedLyrics?.lines || [];
  const hasSyncedLines = syncedLines.length > 0;
  const plainLyricsText = (cachedLyrics?.plain || '').trim();

  return (
    <motion.div
      initial={{ scale: 0.97, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className={`group relative w-[264px] sm:w-[304px] md:w-[324px] max-w-full rounded-2xl overflow-hidden border transition-all select-none ${
        isOwn
          ? 'bg-gradient-to-r from-sky-500 to-cyan-500 border-white/20 text-white shadow-md shadow-sky-900/10'
          : 'bg-white dark:bg-slate-800/95 border-slate-200/80 dark:border-slate-700/80 text-slate-900 dark:text-white shadow-sm hover:shadow-md'
      }`}
    >
      {/* Top Track Header */}
      <div className="px-2.5 py-2 flex items-center gap-2.5">
        {/* Clickable Artwork + Title Area to toggle playback */}
        <button
          type="button"
          data-no-drag="true"
          onPointerDown={stopGesturePropagation}
          onMouseDown={stopGesturePropagation}
          onTouchStart={stopGesturePropagation}
          onClick={handleTogglePlay}
          className="flex-1 min-w-0 flex items-center gap-2.5 cursor-pointer text-left"
          aria-label={isThisPlaying ? `暂停 ${title}` : `播放 ${title}`}
        >
          <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-900/15 dark:bg-slate-700/60">
            {coverUrl && !imgFailed ? (
              <img
                src={coverUrl}
                alt={title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover pointer-events-none"
              />
            ) : (
              <div
                className={`w-full h-full flex items-center justify-center ${
                  isOwn
                    ? 'bg-white/15 text-white'
                    : 'bg-gradient-to-br from-sky-500 to-cyan-500 text-white'
                }`}
              >
                <Disc3 className={`w-6 h-6 ${isThisPlaying && !isThisBuffering ? 'animate-spin' : ''}`} />
              </div>
            )}

            <div
              className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                isThisPlaying || isThisBuffering
                  ? 'bg-black/35 opacity-100'
                  : 'bg-black/30 opacity-0 group-hover:opacity-100'
              }`}
            >
              {isThisBuffering ? (
                <Loader2 className="w-4 h-4 text-white animate-spin drop-shadow" />
              ) : isThisPlaying ? (
                <Pause className="w-4 h-4 text-white drop-shadow" />
              ) : (
                <Play className="w-4 h-4 text-white ml-0.5 drop-shadow" />
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <h4
              className={`text-xs font-semibold truncate leading-snug ${
                isOwn ? 'text-white' : 'text-slate-900 dark:text-white'
              }`}
            >
              {title}
            </h4>
            <p
              className={`text-[11px] truncate mt-0.5 tabular-nums ${
                isThisError
                  ? isOwn
                    ? 'text-rose-100 font-medium'
                    : 'text-rose-500 dark:text-rose-400 font-medium'
                  : isOwn
                  ? 'text-sky-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isThisError
                ? playbackError
                : `${displayAuthor} · ${platformLabel}${durationBadge ? ` · ${durationBadge}` : ''}`}
            </p>
          </div>
        </button>

        {/* Play + External Actions */}
        <div
          data-no-drag="true"
          className="flex items-center gap-0.5 shrink-0"
          onPointerDown={stopGesturePropagation}
          onMouseDown={stopGesturePropagation}
          onTouchStart={stopGesturePropagation}
        >
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition active:scale-95 cursor-pointer ${
              isOwn
                ? isThisError
                  ? 'bg-rose-500 text-white shadow-sm'
                  : isThisPlaying
                  ? 'bg-white text-sky-600 shadow-sm'
                  : 'bg-white/20 hover:bg-white/30 text-white'
                : isThisError
                ? 'bg-rose-500 text-white shadow-sm'
                : isThisPlaying
                ? 'bg-sky-500 text-white shadow-sm'
                : 'bg-sky-50 dark:bg-slate-700 hover:bg-sky-100 dark:hover:bg-slate-600 text-sky-600 dark:text-sky-400'
            }`}
            title={isThisPlaying ? '暂停' : isThisError ? '重试播放' : '在全局播放器播放'}
            aria-label={isThisPlaying ? '暂停' : '播放'}
          >
            {isThisBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isThisPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenExternal}
            className={`min-w-[30px] min-h-[36px] rounded-xl flex items-center justify-center transition cursor-pointer ${
              isOwn
                ? 'text-white/80 hover:text-white hover:bg-white/15'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70'
            }`}
            title="在原平台打开"
            aria-label="在原平台打开"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Lyrics Action Strip */}
      <div
        data-no-drag="true"
        onPointerDown={stopGesturePropagation}
        onMouseDown={stopGesturePropagation}
        onTouchStart={stopGesturePropagation}
        className={`px-2.5 py-1.5 border-t flex items-center justify-between gap-2 ${
          isOwn
            ? 'border-white/15 bg-black/10'
            : 'border-slate-200/70 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-900/40'
        }`}
      >
        <button
          type="button"
          onClick={handleToggleLyricsPanel}
          className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
            isOwn
              ? lyricsExpanded
                ? 'bg-white/25 text-white'
                : 'text-white/90 hover:bg-white/15'
              : lyricsExpanded
              ? 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60'
          }`}
          title={lyricsExpanded ? '收起歌词' : hasSavedLyrics ? '查看已保存歌词' : '查看歌词'}
        >
          {lyricsExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ListMusic className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>歌词</span>
          {hasSavedLyrics && (
            <span
              className={`text-[10px] ${
                isOwn ? 'text-sky-100/90' : 'text-slate-400 dark:text-slate-400'
              }`}
            >
              · {cachedLyrics?.storageOrigin === 'cloud' ? '共享已存' : '已存'}
            </span>
          )}
        </button>

        {checkingCache ? (
          <span
            className={`text-[10px] inline-flex items-center gap-1 px-1.5 ${
              isOwn ? 'text-sky-100/80' : 'text-slate-400'
            }`}
          >
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>读取中</span>
          </span>
        ) : hasSavedLyrics ? (
          <button
            type="button"
            disabled={aiSearching}
            onClick={(e) => handleAiFindClick(e, true)}
            className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-60 ${
              isOwn
                ? 'text-white/85 hover:text-white hover:bg-white/15'
                : 'text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-200/60 dark:hover:bg-slate-700/60'
            }`}
            title="歌词不准确？点击重新让 AI 查找并覆盖保存"
          >
            {aiSearching ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>{aiSearching ? '重找中...' : '重新让 AI 找'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={aiSearching}
            onClick={(e) => handleAiFindClick(e, false)}
            className={`min-h-[30px] px-2 rounded-lg text-[10.5px] sm:text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-60 max-w-full truncate ${
              isOwn
                ? 'bg-white/20 hover:bg-white/30 text-white'
                : 'bg-sky-500 hover:bg-sky-600 text-white shadow-sm'
            }`}
            title="让 AI 查找并保存（全站共享），后续全站直接复用"
          >
            {aiSearching ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : (
              <Sparkles className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">{aiSearching ? 'AI 查找中...' : '让 AI 查找并保存（全站共享）'}</span>
          </button>
        )}
      </div>

      {/* Expandable Inline Lyrics Drawer */}
      {lyricsExpanded && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`border-t ${
            isOwn
              ? 'border-white/15 bg-sky-950/30 text-white/95'
              : 'border-slate-200/70 dark:border-slate-700/70 bg-slate-50/90 dark:bg-slate-900/75 text-slate-700 dark:text-slate-200'
          }`}
        >
          {/* Optional metadata subtitle when normalized by AI */}
          {(cachedLyrics?.normalizedTitle || cachedLyrics?.normalizedArtist) && hasSavedLyrics && (
            <div
              className={`px-3 pt-2 pb-1 flex items-center justify-between gap-2 text-[10px] ${
                isOwn ? 'text-sky-100/80' : 'text-slate-400 dark:text-slate-400'
              }`}
            >
              <span className="truncate">
                {[cachedLyrics.normalizedTitle, cachedLyrics.normalizedArtist]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="shrink-0">
                {cachedLyrics.storageOrigin === 'cloud' ? '全站共享复用' : '本地缓存复用'}
              </span>
            </div>
          )}

          <div
            ref={lyricsScrollRef}
            className="max-h-[196px] sm:max-h-[220px] overflow-y-auto overscroll-contain px-3 py-2.5 select-text"
          >
            {aiSearching ? (
              <div className="py-5 flex flex-col items-center justify-center gap-2 text-xs">
                <Loader2
                  className={`w-4 h-4 animate-spin ${isOwn ? 'text-white' : 'text-sky-500'}`}
                />
                <span className={isOwn ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'}>
                  正在让 AI 查找歌词并保存...
                </span>
              </div>
            ) : hasSyncedLines ? (
              <div className="space-y-1">
                {syncedLines.map((line, index) => {
                  const active = isCurrentTrack && index === activeLyricIndex;
                  return (
                    <button
                      key={`${line.time}-${index}`}
                      type="button"
                      data-card-lyric-index={index}
                      onClick={(e) => handleCardLyricLineClick(e, line.time)}
                      className={`w-full text-left px-2 py-1 rounded-lg text-xs leading-relaxed transition cursor-pointer ${
                        active
                          ? isOwn
                            ? 'bg-white/25 text-white font-semibold'
                            : 'bg-sky-100/90 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold'
                          : isOwn
                          ? 'text-white/85 hover:bg-white/10'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      {line.text || '♪'}
                    </button>
                  );
                })}
              </div>
            ) : plainLyricsText ? (
              <div
                className={`text-xs whitespace-pre-line leading-6 ${
                  isOwn ? 'text-white/95' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {plainLyricsText}
              </div>
            ) : (
              <div className="py-4 text-center space-y-2.5">
                <div
                  className={`inline-flex items-center gap-1.5 text-xs ${
                    isOwn ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{lyricsError || '本地与全站共享曲库暂无该歌歌词，查一次即可全站复用'}</span>
                </div>
                <div>
                  <button
                    type="button"
                    disabled={aiSearching}
                    onClick={(e) => handleAiFindClick(e, Boolean(lyricsError))}
                    className={`min-h-[34px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                      isOwn
                        ? 'bg-white text-sky-600 hover:bg-sky-50 shadow-sm'
                        : 'bg-sky-500 hover:bg-sky-600 text-white shadow-sm'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{lyricsError ? '重新让 AI 找' : '让 AI 查找并保存（全站共享）'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {lyricsError && hasSavedLyrics && (
            <div
              className={`px-3 py-1.5 border-t text-[11px] flex items-center gap-1.5 ${
                isOwn
                  ? 'border-white/15 bg-rose-950/30 text-rose-100'
                  : 'border-rose-200/70 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lyricsError}</span>
            </div>
          )}
        </div>
      )}

      {/* Bottom micro progress hairline when this track is active */}
      {isCurrentTrack && (
        <div
          className={`h-0.5 w-full ${
            isOwn ? 'bg-white/25' : 'bg-slate-200/80 dark:bg-slate-700'
          }`}
        >
          <div
            className={`h-full transition-[width] duration-200 ${
              isOwn ? 'bg-white' : 'bg-sky-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </motion.div>
  );
};

export default MusicCard;
