// client/src/components/common/AFKMusicShowcase.tsx
// 隐私保护模式下的沉浸式毛玻璃播歌纯展示界面（严格只读、零房间信息、仅读取已有缓存歌词）

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Disc3, ShieldCheck } from 'lucide-react';
import {
  buildCanonicalTrackIdentity,
  getCloudLyrics,
  getLocalLyrics,
  subscribeLyricsUpdates,
} from '../../services/lyricsCacheService';
import { storedRecordToLyricsResponse } from '../../services/lyricsApi';
import { doesLyricsRecordMatchTrack } from '../../utils/musicSearchHelpers';
import {
  AFK_LAYER_Z_INDEX,
  classifyAfkBackdropTone,
  computeAfkProgressPercent,
  computeAverageLuminanceFromPixels,
  findActiveAfkLyricIndex,
  formatAfkClock,
  getAfkGlassSurfaceTokens,
  hasDisplayableAfkLyrics,
  type AfkBackdropTone,
  type AfkCachedLyricsPayload,
  type AfkDisplayTrack,
} from '../../utils/afkHelpers';
import { useI18n } from '../../i18n/i18nContextShared';
import { AfkGlassLockButton } from './AfkGlassLockButton';

interface AFKMusicShowcaseProps {
  track: AfkDisplayTrack;
  currentTime: number;
  duration: number;
  afkDuration: number;
  afkPasswordEnabled: boolean;
  showUI: boolean;
  showPasswordField: boolean;
  password: string;
  error: boolean;
  lockIconRotate: boolean;
  onToggleUI: () => void;
  onPasswordChange: (value: string) => void;
  onOpenPasswordField: () => void;
  onClosePasswordField: () => void;
  onExitOrUnlock: () => void;
  formatDuration: (seconds: number) => string;
}

function recordToAfkLyrics(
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

export const AFKMusicShowcase: React.FC<AFKMusicShowcaseProps> = ({
  track,
  currentTime,
  duration,
  afkDuration,
  afkPasswordEnabled,
  showUI,
  showPasswordField,
  password,
  error,
  lockIconRotate,
  onToggleUI,
  onPasswordChange,
  onOpenPasswordField,
  onClosePasswordField,
  onExitOrUnlock,
  formatDuration,
}) => {
  const { t } = useI18n();
  const [loadedLyricsState, setLoadedLyricsState] = useState<{
    trackKey: string;
    lyrics: AfkCachedLyricsPayload | null;
  }>({ trackKey: '', lyrics: null });
  const [failedCoverUrl, setFailedCoverUrl] = useState<string>('');
  const [sampledToneState, setSampledToneState] = useState<{
    url: string;
    tone: AfkBackdropTone;
  }>({ url: '', tone: 'dark' });
  const lyricsViewportRef = useRef<HTMLDivElement | null>(null);

  const trackIdentity = useMemo(
    () => buildCanonicalTrackIdentity(track.identity),
    [track.identity]
  );

  const effectiveCoverUrl =
    track.coverUrl && failedCoverUrl !== track.coverUrl ? track.coverUrl : '';

  // 独立探针异步采样封面亮度，避免给可见 <img> 加 crossOrigin 导致无 CORS 封面裂图
  useEffect(() => {
    if (!effectiveCoverUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
      return undefined;
    }

    let cancelled = false;
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.referrerPolicy = 'no-referrer';

    probe.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(probe, 0, 0, 16, 16);
        const { data } = ctx.getImageData(0, 0, 16, 16);
        const avgLuminance = computeAverageLuminanceFromPixels(data);
        setSampledToneState({
          url: effectiveCoverUrl,
          tone: classifyAfkBackdropTone(avgLuminance),
        });
      } catch {
        // CORS 受污染或浏览器限制时静默回退默认深色毛玻璃
      }
    };

    probe.src = effectiveCoverUrl;

    return () => {
      cancelled = true;
    };
  }, [effectiveCoverUrl]);

  const backdropTone: AfkBackdropTone =
    effectiveCoverUrl && sampledToneState.url === effectiveCoverUrl
      ? sampledToneState.tone
      : 'dark';
  const glassTokens = getAfkGlassSurfaceTokens(backdropTone);

  // 仅读取已有缓存/共享已存歌词（内存 -> IndexedDB -> Supabase 已存歌词表），严禁触发 AI 或外网新检索
  useEffect(() => {
    if (hasDisplayableAfkLyrics(track.preloadedLyrics)) {
      return undefined;
    }

    let cancelled = false;
    const currentTrackKey = track.trackKey;

    const loadReadOnlyCachedLyrics = async () => {
      try {
        const localHit = await getLocalLyrics(trackIdentity, track.identity);
        if (cancelled) return;
        if (localHit) {
          const parsedLocal = recordToAfkLyrics(localHit);
          if (parsedLocal) {
            setLoadedLyricsState({ trackKey: currentTrackKey, lyrics: parsedLocal });
            return;
          }
        }

        const cloudHit = await getCloudLyrics(trackIdentity);
        if (cancelled) return;
        if (cloudHit) {
          const parsedCloud = recordToAfkLyrics(cloudHit);
          if (parsedCloud) {
            setLoadedLyricsState({ trackKey: currentTrackKey, lyrics: parsedCloud });
            return;
          }
        }
      } catch {
        // 缓存读取失败时静默保持无歌词居中展示
      }

      if (!cancelled) {
        setLoadedLyricsState({ trackKey: currentTrackKey, lyrics: null });
      }
    };

    void loadReadOnlyCachedLyrics();

    const unsubscribe = subscribeLyricsUpdates(({ trackKey: updatedKey, metaKey, record }) => {
      const keyMatched =
        updatedKey === trackIdentity.trackKey ||
        Boolean(metaKey && trackIdentity.candidateMetaKeys.includes(metaKey)) ||
        doesLyricsRecordMatchTrack(track.identity, record);
      if (!keyMatched) return;
      const parsed = recordToAfkLyrics(record);
      if (parsed && !cancelled) {
        setLoadedLyricsState({ trackKey: currentTrackKey, lyrics: parsed });
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [track.identity, track.preloadedLyrics, track.trackKey, trackIdentity]);

  const effectiveLyrics = hasDisplayableAfkLyrics(track.preloadedLyrics)
    ? track.preloadedLyrics
    : loadedLyricsState.trackKey === track.trackKey
      ? loadedLyricsState.lyrics
      : null;

  const isSyncedLyrics = Boolean(
    effectiveLyrics && effectiveLyrics.status === 'synced' && effectiveLyrics.lines.length > 0
  );
  const isStaticLyrics = Boolean(
    effectiveLyrics && effectiveLyrics.status === 'static' && effectiveLyrics.plainText.trim().length > 0
  );
  const hasLyrics = isSyncedLyrics || isStaticLyrics;

  const displayTitle =
    (effectiveLyrics?.normalizedTitle || track.title || t('afk.unknownTrack', '未知曲目')).trim();
  const displayArtist =
    (effectiveLyrics?.normalizedArtist || track.artist || t('afk.unknownArtist', '未知歌手')).trim();

  const effectiveDuration = duration > 0 ? duration : track.duration;
  const progressPercent = computeAfkProgressPercent(currentTime, effectiveDuration);

  const activeLyricIndex = useMemo(() => {
    if (!isSyncedLyrics || !effectiveLyrics) return -1;
    return findActiveAfkLyricIndex(effectiveLyrics.lines, currentTime);
  }, [currentTime, effectiveLyrics, isSyncedLyrics]);

  useEffect(() => {
    if (!isSyncedLyrics || activeLyricIndex < 0) return;
    const container = lyricsViewportRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-afk-lyric-index="${activeLyricIndex}"]`
    );
    if (!activeEl) return;
    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [activeLyricIndex, isSyncedLyrics]);

  const renderCoverArt = (sizeClass: string) => (
    <motion.div
      layout
      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      className={`relative ${sizeClass} aspect-square shrink-0 rounded-3xl overflow-hidden shadow-[0_28px_72px_rgba(0,0,0,0.52)] ring-1 ring-white/22 bg-slate-900/70`}
    >
      {effectiveCoverUrl ? (
        <img
          src={effectiveCoverUrl}
          alt={displayTitle}
          referrerPolicy="no-referrer"
          onError={() => setFailedCoverUrl(track.coverUrl)}
          className="w-full h-full object-cover select-none"
          draggable={false}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-900/80 via-slate-900 to-indigo-950/90">
          <Disc3 className="w-1/2 h-1/2 text-sky-200/70 animate-spin" />
        </div>
      )}
    </motion.div>
  );

  const renderTrackMetaAndProgress = (maxWidthClass: string) => (
    <div className={`w-full min-w-0 text-center ${maxWidthClass} mx-auto`}>
      <h2 className="text-xl sm:text-2xl lg:text-[28px] font-bold text-white tracking-tight truncate drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)]">
        {displayTitle}
      </h2>
      <p className="text-sm sm:text-base text-white/75 mt-1.5 truncate drop-shadow-[0_2px_10px_rgba(0,0,0,0.4)]">
        {displayArtist}
      </p>

      {/* 纯只读进度条：不可点击、不可拖拽 */}
      <div className="mt-5 w-full select-none pointer-events-none">
        <div
          role="progressbar"
          aria-label={t('afk.readonlyProgress', '当前播放进度（只读）')}
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(Math.min(currentTime, effectiveDuration || currentTime))}
          className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden backdrop-blur-sm"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-300 via-cyan-200 to-white transition-[width] duration-300 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs font-mono text-white/65 tabular-nums">
          <span>{formatAfkClock(currentTime)}</span>
          <span>{effectiveDuration > 0 ? formatAfkClock(effectiveDuration) : '--:--'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-slate-950 text-white select-none"
      data-afk-mode="music"
      data-afk-backdrop-tone={backdropTone}
    >
      {/* 氛围毛玻璃背景：当前曲目封面模糊放大 + 自适应半透明遮罩 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {effectiveCoverUrl ? (
          <img
            src={effectiveCoverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setFailedCoverUrl(track.coverUrl)}
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl saturate-150 opacity-68 transition-all duration-700"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-sky-950/90 to-indigo-950/85" />
        )}
        <div
          className={`absolute inset-0 bg-gradient-to-b backdrop-blur-2xl transition-colors duration-500 ${
            backdropTone === 'light'
              ? 'from-slate-950/72 via-slate-950/60 to-slate-950/84'
              : 'from-slate-950/62 via-slate-950/48 to-slate-950/76'
          }`}
        />
      </div>

      {/* 默认仅显示右上角统一毛玻璃锁头按钮；点击通过 Framer Motion 展开状态与退出面板 */}
      <div
        className="fixed top-[max(1rem,env(safe-area-inset-top,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] flex flex-col items-end gap-2.5 pointer-events-none"
        style={{ zIndex: AFK_LAYER_Z_INDEX.STATUS_CONTAINER }}
      >
        <div className="pointer-events-auto">
          <AfkGlassLockButton
            expanded={showUI}
            tone={backdropTone}
            size="md"
            errorShake={lockIconRotate}
            ariaLabel={
              showUI
                ? t('afk.collapseControls', '收起隐私控制面板')
                : t('afk.expandControls', '展开隐私控制面板')
            }
            onClick={onToggleUI}
          />
        </div>

        <AnimatePresence>
          {showUI && (
            <motion.div
              key="afk-music-control-panel"
              initial={{ opacity: 0, y: -10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              style={{ transformOrigin: 'top right' }}
              className={`pointer-events-auto w-[min(calc(100vw-2rem),296px)] rounded-3xl p-4 space-y-3.5 ${glassTokens.panel}`}
            >
              {/* 标识与离开计时 */}
              <div className="flex items-center justify-between gap-2.5">
                <div className="inline-flex items-center gap-2 min-w-0">
                  <ShieldCheck className={`w-4 h-4 shrink-0 ${glassTokens.accentText}`} />
                  <span className={`text-sm font-semibold truncate ${glassTokens.primaryText}`}>
                    {t('afk.privacyTitle', '隐私保护模式')}
                  </span>
                </div>
                <div className="inline-flex items-baseline gap-1 shrink-0 rounded-full bg-white/10 border border-white/15 px-2.5 py-1">
                  <span className={`text-[11px] ${glassTokens.mutedText}`}>
                    {t('afk.awayPrefix', '已离开')}
                  </span>
                  <span className={`text-xs font-bold tabular-nums ${glassTokens.accentText}`}>
                    {formatDuration(afkDuration)}
                  </span>
                </div>
              </div>

              {/* 退出或密码解锁（无任何播放控制按钮） */}
              <AnimatePresence mode="wait" initial={false}>
                {afkPasswordEnabled && showPasswordField ? (
                  <motion.form
                    key="afk-music-password"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      onExitOrUnlock();
                    }}
                    className="space-y-2.5"
                  >
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => onPasswordChange(e.target.value)}
                      placeholder={t('afk.enterPasswordPlaceholder', '输入解锁密码')}
                      aria-label={t('afk.enterPasswordPlaceholder', '输入解锁密码')}
                      autoFocus
                      className={`w-full min-h-[44px] px-3.5 rounded-2xl border text-base sm:text-sm focus:outline-none focus:ring-2 transition ${glassTokens.input}`}
                    />
                    {error && (
                      <p className="text-xs text-rose-300 text-center">
                        {t('afk.wrongPassword', '密码错误，请重试')}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onClosePasswordField}
                        className={`flex-1 min-h-[44px] rounded-2xl text-sm font-medium transition cursor-pointer ${glassTokens.chipButton}`}
                      >
                        {t('common.cancel', '取消')}
                      </button>
                      <button
                        type="submit"
                        className="flex-1 min-h-[44px] rounded-2xl bg-sky-500/80 hover:bg-sky-500/95 border border-sky-200/40 text-sm font-semibold text-white shadow-lg transition cursor-pointer"
                      >
                        {t('afk.unlock', '解锁')}
                      </button>
                    </div>
                  </motion.form>
                ) : (
                  <motion.div
                    key="afk-music-exit-btn"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                  >
                    {afkPasswordEnabled ? (
                      <button
                        type="button"
                        onClick={onOpenPasswordField}
                        className="w-full min-h-[44px] px-4 rounded-2xl bg-sky-500/25 hover:bg-sky-500/38 border border-sky-200/35 text-sm font-semibold text-white shadow-md transition cursor-pointer"
                      >
                        {t('afk.enterPasswordUnlock', '输入密码解锁')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onExitOrUnlock}
                        className={`w-full min-h-[44px] px-4 rounded-2xl text-sm font-semibold transition cursor-pointer ${glassTokens.chipButton}`}
                      >
                        {t('afk.exitMode', '退出挂机模式')}
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 仅在展开后显示 ESC 提示 */}
              <p className={`text-[11px] text-center ${glassTokens.mutedText}`}>
                {afkPasswordEnabled ? (
                  <>
                    {t('afk.escPasswordHintPrefix', '按 ')}
                    <kbd className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono ${glassTokens.kbd}`}>
                      ESC
                    </kbd>{' '}
                    {showPasswordField
                      ? t('afk.escPasswordHintSuffix', '切换解锁框')
                      : t('afk.escClosePanelSuffix', '关闭面板')}
                  </>
                ) : (
                  <>
                    {t('afk.escExitHintPrefix', '按 ')}
                    <kbd className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono ${glassTokens.kbd}`}>
                      ESC
                    </kbd>{' '}
                    {t('afk.escExitHintSuffix', '退出挂机模式')}
                  </>
                )}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 主体展示区：占满全屏安全区，默认无顶部/底部控件干扰 */}
      <div className="relative z-10 w-full h-full px-5 sm:px-8 lg:px-12 pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] overflow-hidden">
        <AnimatePresence mode="wait">
          {hasLyrics && effectiveLyrics ? (
            /* 有歌词：桌面端严格左右各半 50% / 50% 对称垂直居中 */
            <motion.div
              key={`afk-music-split-${track.trackKey}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="w-full h-full flex flex-col md:grid md:grid-cols-2 items-center justify-center gap-6 md:gap-0 min-h-0"
              data-afk-layout="split-50-50"
            >
              {/* 左半区（50%）：垂直居中对齐，封面位于视觉中心，下方整齐排列歌名、歌手与只读进度条 */}
              <div className="shrink-0 md:shrink w-full md:h-full flex flex-col items-center justify-center md:px-6 lg:px-12 md:pt-4 gap-5 sm:gap-6">
                {renderCoverArt('w-40 sm:w-52 md:w-64 lg:w-72 xl:w-80')}
                {renderTrackMetaAndProgress('max-w-[300px] sm:max-w-[340px] lg:max-w-[360px]')}
              </div>

              {/* 右半区（50%）：垂直居中对齐，歌词整体靠右半区中心排布并随进度高亮滚动 */}
              <div className="flex-1 md:flex-none min-h-0 w-full md:h-full flex items-center justify-center md:px-6 lg:px-12 overflow-hidden">
                <div
                  ref={lyricsViewportRef}
                  className="w-full max-w-xl h-full max-h-[42dvh] md:max-h-[68dvh] overflow-y-auto px-2 sm:px-4 py-12 md:py-28 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_bottom,transparent,black_16%,black_84%,transparent)]"
                >
                  {isSyncedLyrics ? (
                    <div className="flex flex-col items-center gap-4 sm:gap-5 text-center">
                      {effectiveLyrics.lines.map((line, index) => {
                        const isActive = index === activeLyricIndex;
                        const isPassed = activeLyricIndex >= 0 && index < activeLyricIndex;
                        return (
                          <p
                            key={`${line.time}-${index}`}
                            data-afk-lyric-index={index}
                            className={`max-w-full leading-relaxed transition-all duration-300 ease-out origin-center break-words ${
                              isActive
                                ? 'text-xl sm:text-2xl lg:text-[30px] font-bold text-white scale-[1.03] drop-shadow-[0_4px_18px_rgba(255,255,255,0.24)]'
                                : isPassed
                                  ? 'text-base sm:text-lg lg:text-xl font-medium text-white/42'
                                  : 'text-base sm:text-lg lg:text-xl font-medium text-white/58'
                            }`}
                          >
                            {line.text}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="whitespace-pre-line text-center text-base sm:text-lg leading-loose text-white/85 break-words">
                      {effectiveLyrics.plainText}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ) : (
            /* 无歌词：封面、歌名/歌手与只读进度条严格在屏幕正中展示 */
            <motion.div
              key={`afk-music-center-${track.trackKey}`}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="w-full h-full flex flex-col items-center justify-center gap-6 sm:gap-7"
              data-afk-layout="centered"
            >
              {renderCoverArt('w-52 sm:w-64 lg:w-72 xl:w-80')}
              {renderTrackMetaAndProgress('max-w-md')}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default AFKMusicShowcase;
