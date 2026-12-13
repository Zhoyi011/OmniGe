// client/src/components/chat/MusicCard.tsx
import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Play, Pause, ListMusic, ExternalLink, Disc3 } from 'lucide-react';
import {
  extractYouTubeVideoId,
  extractBilibiliBvid,
  normalizeCanonicalVideoUrl,
  type MusicPlatform,
} from '../../services/musicApi';
import { useMusicPlayer, buildTrackKey } from '../../contexts/MusicPlayerContext';
import { useChatOrigin, type PlaybackOrigin } from '../../contexts/ChatOriginContext';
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
    currentTime,
    duration: globalDuration,
    isLyricsOpen,
    playTrack,
    setLyricsOpen,
  } = useMusicPlayer();
  const contextOrigin = useChatOrigin();
  const [imgFailed, setImgFailed] = useState(false);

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

  const thisTrackKey = useMemo(() => buildTrackKey(trackPayload), [trackPayload]);
  const isCurrentTrack = currentTrackKey === thisTrackKey;
  const isThisPlaying = isCurrentTrack && isPlaying;

  const activeOrigin = explicitOrigin ?? contextOrigin;

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    playTrack(trackPayload, activeOrigin);
  };

  const handleOpenLyrics = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCurrentTrack) {
      setLyricsOpen(!isLyricsOpen);
    } else {
      playTrack(trackPayload, activeOrigin);
      setLyricsOpen(true);
    }
  };

  const handleOpenExternal = (e: React.MouseEvent) => {
    e.stopPropagation();
    openLink(canonicalUrl || videoUrl);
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

  return (
    <motion.div
      initial={{ scale: 0.97, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      onClick={handleTogglePlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          playTrack(trackPayload, activeOrigin);
        }
      }}
      className={`group relative w-[256px] sm:w-[296px] max-w-full rounded-2xl overflow-hidden border transition-all cursor-pointer select-none ${
        isOwn
          ? 'bg-gradient-to-r from-sky-500 to-cyan-500 border-white/20 text-white shadow-md shadow-sky-900/10'
          : 'bg-white dark:bg-slate-800/95 border-slate-200/80 dark:border-slate-700/80 text-slate-900 dark:text-white shadow-sm hover:shadow-md'
      }`}
    >
      <div className="px-2.5 py-2 flex items-center gap-2.5">
        {/* Compact 52x52 Artwork */}
        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-900/15 dark:bg-slate-700/60">
          {coverUrl && !imgFailed ? (
            <img
              src={coverUrl}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className={`w-full h-full flex items-center justify-center ${
                isOwn
                  ? 'bg-white/15 text-white'
                  : 'bg-gradient-to-br from-sky-500 to-cyan-500 text-white'
              }`}
            >
              <Disc3 className={`w-6 h-6 ${isThisPlaying ? 'animate-spin' : ''}`} />
            </div>
          )}

          {/* Subtle center play state badge */}
          <div
            className={`absolute inset-0 flex items-center justify-center transition-opacity ${
              isThisPlaying
                ? 'bg-black/35 opacity-100'
                : 'bg-black/30 opacity-0 group-hover:opacity-100'
            }`}
          >
            {isThisPlaying ? (
              <Pause className="w-4 h-4 text-white drop-shadow" />
            ) : (
              <Play className="w-4 h-4 text-white ml-0.5 drop-shadow" />
            )}
          </div>
        </div>

        {/* Concise Metadata (Zero pill clutter, middot-separated) */}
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
              isOwn ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {displayAuthor} · {platformLabel}
            {durationBadge ? ` · ${durationBadge}` : ''}
          </p>
        </div>

        {/* Compact Action Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition active:scale-95 cursor-pointer ${
              isOwn
                ? isThisPlaying
                  ? 'bg-white text-sky-600 shadow-sm'
                  : 'bg-white/20 hover:bg-white/30 text-white'
                : isThisPlaying
                ? 'bg-sky-500 text-white shadow-sm'
                : 'bg-sky-50 dark:bg-slate-700 hover:bg-sky-100 dark:hover:bg-slate-600 text-sky-600 dark:text-sky-400'
            }`}
            title={isThisPlaying ? '暂停' : '在全局播放器播放'}
            aria-label={isThisPlaying ? '暂停' : '播放'}
          >
            {isThisPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenLyrics}
            className={`min-w-[32px] min-h-[36px] rounded-xl flex items-center justify-center transition cursor-pointer ${
              isOwn
                ? 'text-white/80 hover:text-white hover:bg-white/15'
                : 'text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-700/70'
            }`}
            title="打开歌词抽屉"
            aria-label="歌词"
          >
            <ListMusic className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleOpenExternal}
            className={`min-w-[28px] min-h-[36px] rounded-xl flex items-center justify-center transition cursor-pointer ${
              isOwn
                ? 'text-white/75 hover:text-white hover:bg-white/15'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70'
            }`}
            title="在原平台打开"
            aria-label="在原平台打开"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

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
