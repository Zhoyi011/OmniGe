// client/src/components/chat/MusicSearchModal.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Music2,
  Link2,
  Search,
  X,
  Check,
  Send,
  Loader2,
  ExternalLink,
  AlertCircle,
  Disc3,
  Sparkles,
  ListMusic,
} from 'lucide-react';
import {
  musicApi,
  extractYouTubeVideoId,
  extractBilibiliBvid,
  type MusicItem,
} from '../../services/musicApi';
import { type NormalizedTrackMetadata } from '../../services/musicAiService';
import { linkPreviewApi, type LinkPreview } from '../../services/linkPreviewApi';
import { extractUrls, isMusicShareUrl, isValidUrl } from '../../utils/linkParser';

export type MusicResult = MusicItem;

interface MusicSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (music: MusicResult) => void;
  onSendLink?: (url: string, options?: { forcePlainLink?: boolean }) => void | Promise<void>;
  initialTab?: 'music' | 'link';
}

const MusicSearchModal: React.FC<MusicSearchModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  onSendLink,
  initialTab = 'music',
}) => {
  const [tabOverride, setTabOverride] = useState<'music' | 'link' | null>(null);
  const activeTab = tabOverride ?? initialTab;

  // Music search state
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<MusicResult[]>([]);
  const [aiMeta, setAiMeta] = useState<NormalizedTrackMetadata | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState<'youtube' | 'bilibili'>('youtube');

  // Link share state
  const [linkInput, setLinkInput] = useState('');
  const [normalizedLinkUrl, setNormalizedLinkUrl] = useState<string | null>(null);
  const [linkPreview, setLinkPreview] = useState<LinkPreview | null>(null);
  const [resolvedMediaLink, setResolvedMediaLink] = useState<MusicResult | null>(null);
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [isSendingLink, setIsSendingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const resetAndClose = () => {
    setTabOverride(null);
    setSearchQuery('');
    setResults([]);
    setAiMeta(null);
    setSearchError(null);
    setHasSearched(false);
    setSelectedId(null);
    setLinkInput('');
    setNormalizedLinkUrl(null);
    setLinkPreview(null);
    setResolvedMediaLink(null);
    setLinkError(null);
    onClose();
  };

  const searchMusic = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      toast.error('请输入歌曲名称、歌手或视频链接');
      return;
    }

    setIsLoading(true);
    setSearchError(null);
    setHasSearched(true);

    try {
      const { items, aiMeta: resolvedMeta } = await musicApi.searchMusicWithAi(
        trimmed,
        activePlatform
      );
      setAiMeta(resolvedMeta);
      setResults(items);
      if (items.length === 0) {
        setSearchError(
          `暂未检索到「${trimmed}」，可尝试切换平台或使用上方「贴链接」直接分享歌曲/视频链接。`
        );
      }
    } catch (error: unknown) {
      console.error('搜索失败:', error);
      setResults([]);
      setSearchError(
        (error instanceof Error ? error.message : '') ||
          '在线曲库搜索暂不可用，请切换到「贴链接」直接粘贴链接发送。'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectMusic = async (music: MusicResult) => {
    setSelectedId(music.id);
    const enriched = { ...music };

    try {
      if (music.platform === 'youtube' && !enriched.durationSeconds) {
        const videoInfo = await musicApi.getYouTubeInfo(music.id);
        if (videoInfo.channelName) enriched.channelName = videoInfo.channelName;
        if (videoInfo.publishDate) enriched.publishDate = videoInfo.publishDate;
        if (videoInfo.duration && videoInfo.duration > 0) {
          enriched.durationSeconds = videoInfo.duration;
          const mins = Math.floor(videoInfo.duration / 60);
          const secs = videoInfo.duration % 60;
          enriched.duration = `${mins}:${secs.toString().padStart(2, '0')}`;
        }
      } else if (music.platform === 'bilibili' && !enriched.durationSeconds) {
        const videoInfo = await musicApi.getBilibiliInfo(music.id);
        if (videoInfo.channelName) enriched.channelName = videoInfo.channelName;
        if (videoInfo.publishDate) enriched.publishDate = videoInfo.publishDate;
        if (videoInfo.duration && videoInfo.duration > 0) {
          enriched.durationSeconds = videoInfo.duration;
          const mins = Math.floor(videoInfo.duration / 60);
          const secs = videoInfo.duration % 60;
          enriched.duration = `${mins}:${secs.toString().padStart(2, '0')}`;
        }
        if (videoInfo.playCount) enriched.playCount = videoInfo.playCount;
        if (videoInfo.danmakuCount) enriched.danmakuCount = videoInfo.danmakuCount;
      }
    } catch (error) {
      console.warn('获取视频详情失败:', error);
    }

    onSelect(enriched);
    resetAndClose();
  };

  const analyzeUrlTarget = useCallback(async (rawInputText: string) => {
    const raw = rawInputText.trim();
    if (!raw) {
      setLinkError('请粘贴要分享的网址链接');
      return;
    }

    const candidates = extractUrls(raw);
    const targetUrl =
      candidates[0] || (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);

    if (!isValidUrl(targetUrl) || !/^https?:\/\//i.test(targetUrl)) {
      setLinkError('请输入有效的 http:// 或 https:// 网址');
      return;
    }

    setLinkError(null);
    setNormalizedLinkUrl(targetUrl);
    setIsFetchingPreview(true);
    setResolvedMediaLink(null);

    try {
      const isMediaPlatform = Boolean(
        isMusicShareUrl(targetUrl) ||
          extractYouTubeVideoId(targetUrl) ||
          extractBilibiliBvid(targetUrl)
      );

      if (isMediaPlatform) {
        const [mediaRes, previewRes] = await Promise.all([
          musicApi.resolveMediaUrl(targetUrl),
          linkPreviewApi.getSinglePreview(targetUrl).catch(() => null),
        ]);
        setResolvedMediaLink(mediaRes);
        setLinkPreview(previewRes);
      } else {
        const previewRes = await linkPreviewApi.getSinglePreview(targetUrl);
        setLinkPreview(previewRes);
        // If preview expanded a short URL into a media platform, resolve as media card too
        const expanded = previewRes?.expandedUrl || previewRes?.url;
        if (expanded && isMusicShareUrl(expanded)) {
          const mediaRes = await musicApi.resolveMediaUrl(expanded);
          setResolvedMediaLink(mediaRes);
        }
      }
    } catch (err: unknown) {
      setLinkError(
        (err instanceof Error ? err.message : '') || '解析链接预览失败，仍可直接发送链接'
      );
    } finally {
      setIsFetchingPreview(false);
    }
  }, []);

  // Auto-analyze when user pastes a valid URL in "贴链接"
  useEffect(() => {
    if (!isOpen || activeTab !== 'link') return;
    const trimmed = linkInput.trim();
    if (!/^https?:\/\/\S+\.\S+/i.test(trimmed)) return;
    if (trimmed === normalizedLinkUrl) return;

    const timer = setTimeout(() => {
      void analyzeUrlTarget(trimmed);
    }, 380);
    return () => clearTimeout(timer);
  }, [activeTab, analyzeUrlTarget, isOpen, linkInput, normalizedLinkUrl]);

  const handleAnalyzeLink = async () => {
    await analyzeUrlTarget(linkInput);
  };

  const handleSendPlainLink = async () => {
    const raw = linkInput.trim();
    const candidates = extractUrls(raw);
    const finalUrl =
      normalizedLinkUrl ||
      candidates[0] ||
      (/^https?:\/\//i.test(raw) ? raw : raw ? `https://${raw}` : '');

    if (!finalUrl || !isValidUrl(finalUrl) || !/^https?:\/\//i.test(finalUrl)) {
      toast.error('请输入有效的网页链接');
      return;
    }

    // If user pasted a music/video link and pressed primary send without waiting for preview, auto-resolve to MusicCard!
    if (isMusicShareUrl(finalUrl) && !resolvedMediaLink) {
      setIsSendingLink(true);
      try {
        const resolved = await musicApi.resolveMediaUrl(finalUrl);
        if (resolved) {
          await handleSelectMusic(resolved);
          return;
        }
      } finally {
        setIsSendingLink(false);
      }
    }

    if (!onSendLink) {
      toast.error('当前会话不支持直接发送链接');
      return;
    }

    setIsSendingLink(true);
    try {
      await onSendLink(finalUrl, { forcePlainLink: Boolean(resolvedMediaLink) });
      resetAndClose();
    } catch (err: unknown) {
      toast.error((err instanceof Error ? err.message : '') || '发送链接失败');
    } finally {
      setIsSendingLink(false);
    }
  };

  const switchToLinkWithQuery = () => {
    setTabOverride('link');
    if (searchQuery.trim() && /^https?:\/\//i.test(searchQuery.trim())) {
      setLinkInput(searchQuery.trim());
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          data-unified-ui="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={resetAndClose}
        >
          <motion.div
            initial={{ scale: 0.96, y: 12, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 12, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl w-full max-w-md overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header & Mode Switch */}
            <div className="px-4 py-3.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setTabOverride('music')}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'music'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Music2 className="w-3.5 h-3.5 shrink-0" />
                  <span>搜音乐</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTabOverride('link')}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'link'
                      ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>贴链接</span>
                </button>
              </div>

              <button
                type="button"
                onClick={resetAndClose}
                aria-label="关闭分享面板"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeTab === 'music' ? (
              <div>
                {/* Platform Switcher */}
                <div className="grid grid-cols-2 border-b border-slate-200/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlatform('youtube');
                      setResults([]);
                      setSearchError(null);
                      setHasSearched(false);
                    }}
                    className={`min-h-[42px] py-2.5 text-xs font-semibold transition-colors relative flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      activePlatform === 'youtube'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z" />
                      <path fill="white" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                    </svg>
                    <span>YouTube / 曲库</span>
                    {activePlatform === 'youtube' && (
                      <div className="absolute bottom-0 left-6 right-6 h-0.5 bg-rose-500 rounded-full" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlatform('bilibili');
                      setResults([]);
                      setSearchError(null);
                      setHasSearched(false);
                    }}
                    className={`min-h-[42px] py-2.5 text-xs font-semibold transition-colors relative flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      activePlatform === 'bilibili'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M18.223 3.086a1.5 1.5 0 0 1 2.12 2.12l-2.88 2.88h2.88a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-15a1.5 1.5 0 0 1-1.5-1.5v-8.5a1.5 1.5 0 0 1 1.5-1.5h2.88l-2.88-2.88a1.5 1.5 0 1 1 2.12-2.12L12 5.086l3.223-3.223a1.5 1.5 0 1 1 2.12 2.12L14.12 7.086h2.88l2.88-2.88z" />
                    </svg>
                    <span>Bilibili</span>
                    {activePlatform === 'bilibili' && (
                      <div className="absolute bottom-0 left-6 right-6 h-0.5 bg-sky-500 rounded-full" />
                    )}
                  </button>
                </div>

                {/* Search Input */}
                <div className="p-4 pb-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 relative min-w-0">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void searchMusic();
                          }
                        }}
                        placeholder={`搜索 ${activePlatform === 'youtube' ? 'YouTube / 曲库' : 'Bilibili'} 歌曲或粘贴链接...`}
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-xs outline-none focus:ring-2 focus:ring-sky-500"
                        autoFocus
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void searchMusic()}
                      disabled={isLoading}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
                    >
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>{isLoading ? '搜索中' : '搜索'}</span>
                    </button>
                  </div>

                  {aiMeta?.usedAi && (aiMeta.originalArtist || aiMeta.standardTitle) && (
                    <div className="flex items-center gap-1.5 px-2 text-[11px] text-sky-600 dark:text-sky-400">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        AI 识别：{[aiMeta.originalArtist, aiMeta.standardTitle].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Search Results */}
                <div className="max-h-72 overflow-y-auto px-4 py-2 space-y-2">
                  {isLoading && (
                    <div className="flex flex-col items-center justify-center py-8 gap-2 text-xs text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin text-sky-500" />
                      <span>正在智能识别歌曲并检索 {activePlatform === 'youtube' ? 'YouTube / 曲库' : 'Bilibili'}...</span>
                    </div>
                  )}

                  {!isLoading && searchError && (
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-center space-y-2.5">
                      <AlertCircle className="w-5 h-5 text-amber-500 mx-auto" />
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {searchError}
                      </p>
                      <button
                        type="button"
                        onClick={switchToLinkWithQuery}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-sky-500 text-white text-xs font-semibold hover:bg-sky-600 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        切换到「贴链接」分享
                      </button>
                    </div>
                  )}

                  {!isLoading && !hasSearched && results.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500 space-y-1">
                      <Disc3 className="w-7 h-7 mx-auto text-sky-400/80 mb-2" />
                      <p>输入歌名、歌词、歌手，或直接粘贴 YouTube / Bilibili / b23.tv 链接</p>
                      <p className="text-[11px]">支持 AI 自动补全原唱与标准歌名</p>
                    </div>
                  )}

                  {results.map((music) => (
                    <button
                      type="button"
                      key={`${music.platform}-${music.id}`}
                      onClick={() => void handleSelectMusic(music)}
                      className={`w-full text-left flex items-center gap-3 p-2.5 rounded-2xl border transition-all cursor-pointer ${
                        selectedId === music.id
                          ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-400'
                          : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200/70 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-sky-700'
                      }`}
                    >
                      <img
                        src={music.coverUrl || '/favicon.svg'}
                        alt={music.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {music.title}
                          </h4>
                          {music.hasSavedLyrics && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold shrink-0"
                              title={
                                music.lyricsStorageOrigin === 'cloud'
                                  ? '全站共享曲库已有歌词'
                                  : '本地缓存已有歌词'
                              }
                            >
                              <ListMusic className="w-2.5 h-2.5" />
                              <span>已有歌词</span>
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {music.artist}
                          {music.playCount ? ` · ${formatNumber(music.playCount)} 播放` : ''}
                        </p>
                      </div>
                      {music.duration && (
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                          {music.duration}
                        </span>
                      )}
                      <div className="w-8 h-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Check className="w-4 h-4" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    粘贴任意音乐 / 视频 / 网页链接
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={linkInput}
                      onChange={(e) => {
                        setLinkInput(e.target.value);
                        setLinkError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleAnalyzeLink();
                        }
                      }}
                      placeholder="https://youtu.be/... 或 https://b23.tv/..."
                      className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-xs outline-none focus:ring-2 focus:ring-sky-500"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeLink()}
                      disabled={isFetchingPreview}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
                    >
                      {isFetchingPreview ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5" />
                      )}
                      <span>{isFetchingPreview ? '解析中' : '识别'}</span>
                    </button>
                  </div>
                  {linkError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{linkError}</p>
                  )}
                </div>

                {/* Resolved Playable Music Preview */}
                {resolvedMediaLink && (
                  <div className="rounded-2xl border border-sky-200/80 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 p-3 flex items-center gap-3">
                    <img
                      src={resolvedMediaLink.coverUrl || '/favicon.svg'}
                      alt={resolvedMediaLink.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {resolvedMediaLink.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                        {resolvedMediaLink.artist}
                        {resolvedMediaLink.duration ? ` · ${resolvedMediaLink.duration}` : ''}
                      </p>
                    </div>
                  </div>
                )}

                {/* Fallback Generic Web Metadata Preview */}
                {!resolvedMediaLink && linkPreview && (
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/70 overflow-hidden">
                    {linkPreview.image && (
                      <div className="w-full h-32 bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <img
                          src={linkPreview.image}
                          alt={linkPreview.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-3.5 space-y-1.5">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        {linkPreview.favicon && (
                          <img
                            src={linkPreview.favicon}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-3.5 h-3.5 rounded-sm shrink-0"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        )}
                        <span className="truncate font-medium">
                          {linkPreview.siteName || linkPreview.domain}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                        {linkPreview.title}
                      </h4>
                      {linkPreview.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {linkPreview.description}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-col gap-2 pt-1">
                  {resolvedMediaLink && (
                    <button
                      type="button"
                      onClick={() => void handleSelectMusic(resolvedMediaLink)}
                      className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Music2 className="w-4 h-4 shrink-0" />
                      <span>作为瘦身音乐卡片发送</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleSendPlainLink()}
                    disabled={!linkInput.trim() || isSendingLink || (!onSendLink && !isMusicShareUrl(linkInput.trim()))}
                    className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      resolvedMediaLink
                        ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                        : 'bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white shadow-sm hover:opacity-95'
                    }`}
                  >
                    {isSendingLink ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Send className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {resolvedMediaLink
                        ? '仅以普通链接预览发送'
                        : isMusicShareUrl(linkInput.trim())
                        ? '自动识别并作为音乐卡片发送'
                        : '发送链接卡片'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="px-4 py-2.5 border-t border-slate-200/70 dark:border-slate-800 text-center text-[11px] text-slate-400 dark:text-slate-500">
              {activeTab === 'music'
                ? 'AI 自动识别原唱与标准歌名 · 全局悬浮播放与 LRCLIB 动态歌词'
                : '支持 YouTube / youtu.be / Bilibili / b23.tv / 网易云 / Spotify 等链接'}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

function formatNumber(num: number): string {
  if (num >= 10000) return `${(num / 10000).toFixed(1)}万`;
  return num.toString();
}

export default MusicSearchModal;
