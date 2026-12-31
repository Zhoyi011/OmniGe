// client/src/components/persona/PersonaExpCard.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  Gift,
  History,
  Loader2,
  MessageSquareText,
  PenSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import { PERSONA_EXP_UPDATED_EVENT, statsApi } from '../../services/statsApi';
import { useUserStats } from '../../hooks/useUserStats';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  CHAT_MESSAGES_PER_EXP,
  DAILY_CHAT_EXP_LIMIT,
  DAILY_CHECKIN_EXP,
  DAILY_GIFT_EXP,
  DAILY_GIFT_EXP_LIMIT,
  DAILY_POST_EXP,
  DAILY_POST_EXP_LIMIT,
  DAILY_TOTAL_EXP_LIMIT,
  EXP_SOURCE_RULES,
  formatExpErrorMessage,
  formatExpLogTime,
  getPersonaExpProgress,
  isDailyAllChannelsCompleted,
  type ExpSource,
  type PersonaExpLogItem,
  type PersonaExpSettlementResult,
} from '../../utils/expHelpers';
import { ExpBar } from '../common/ExpBar';
import { LevelBadge } from '../common/LevelBadge';

interface PersonaExpCardProps {
  persona: Persona;
  isOwner: boolean;
  onExpUpdated?: (result: PersonaExpSettlementResult) => void;
}

interface RecentLogsState {
  personaId: string;
  items: PersonaExpLogItem[];
  loaded: boolean;
  loading: boolean;
  error: string | null;
  schemaMissing: boolean;
}

function getSourceIcon(source: ExpSource) {
  switch (source) {
    case 'chat_group':
    case 'chat_dm':
      return <MessageSquareText className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    case 'daily_checkin':
      return <CalendarCheck2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />;
    case 'post':
      return <PenSquare className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />;
    case 'gift':
      return <Gift className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />;
    default:
      return <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
  }
}

export const PersonaExpCard: React.FC<PersonaExpCardProps> = ({
  persona,
  isOwner,
  onExpUpdated,
}) => {
  const { t } = useI18n();
  const { stats, loading, error, refetch } = useUserStats(persona._id, { enabled: isOwner });
  const [checkingIn, setCheckingIn] = useState(false);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [logsState, setLogsState] = useState<RecentLogsState>(() => ({
    personaId: persona._id,
    items: [],
    loaded: false,
    loading: false,
    error: null,
    schemaMissing: false,
  }));

  const isExpandedRef = useRef(false);
  const currentPersonaIdRef = useRef(persona._id);

  useEffect(() => {
    isExpandedRef.current = logsExpanded;
  }, [logsExpanded]);

  useEffect(() => {
    currentPersonaIdRef.current = persona._id;
  }, [persona._id]);

  const fallbackProgress = getPersonaExpProgress(persona);
  const level = isOwner && stats?.hasPersona ? stats.level : fallbackProgress.level;
  const exp = isOwner && stats?.hasPersona ? stats.exp : fallbackProgress.exp;
  const expNeeded = isOwner && stats?.hasPersona ? stats.expNeeded : fallbackProgress.expNeeded;
  const title = isOwner && stats?.hasPersona ? stats.title : fallbackProgress.title;
  const isMaxLevel = level >= 100;

  const chatExpGained = stats?.chatExpGained ?? 0;
  const chatDailyLimit = stats?.chatDailyLimit ?? DAILY_CHAT_EXP_LIMIT;
  const chatMessageCount = stats?.chatMessageCount ?? 0;
  const chatMessagesUntilNextExp = stats?.chatMessagesUntilNextExp ?? CHAT_MESSAGES_PER_EXP;
  const checkedIn = Boolean(stats?.checkedIn);
  const checkinExpGained = stats?.checkinExpGained ?? (checkedIn ? DAILY_CHECKIN_EXP : 0);
  const postCount = stats?.postCount ?? 0;
  const postExpGained = stats?.postExpGained ?? 0;
  const postDailyLimit = stats?.postDailyLimit ?? DAILY_POST_EXP_LIMIT;
  const giftCount = stats?.giftCount ?? 0;
  const giftExpGained = stats?.giftExpGained ?? 0;
  const giftDailyLimit = stats?.giftDailyLimit ?? DAILY_GIFT_EXP_LIMIT;
  const dailyExpGained =
    stats?.dailyExpGained ??
    chatExpGained + checkinExpGained + postExpGained + giftExpGained;
  const dailyTotalLimit = stats?.dailyTotalLimit ?? DAILY_TOTAL_EXP_LIMIT;
  const schemaMissing = Boolean(stats?.schemaMissing);

  const chatCapReached = chatExpGained >= chatDailyLimit;
  const postCapReached = postExpGained >= postDailyLimit;
  const giftCapReached = giftExpGained >= giftDailyLimit;
  const allChannelsCompleted = stats ? isDailyAllChannelsCompleted(stats) : false;

  const activeLogsState =
    logsState.personaId === persona._id
      ? logsState
      : {
          personaId: persona._id,
          items: [],
          loaded: false,
          loading: false,
          error: null,
          schemaMissing: false,
        };

  const fetchRecentLogs = useCallback(async (targetPersonaId: string) => {
    if (!targetPersonaId) return;
    setLogsState((prev) => ({
      personaId: targetPersonaId,
      items: prev.personaId === targetPersonaId ? prev.items : [],
      loaded: prev.personaId === targetPersonaId ? prev.loaded : false,
      loading: true,
      error: null,
      schemaMissing: false,
    }));
    try {
      const res = await statsApi.getPersonaExpLogs(targetPersonaId, 15);
      if (currentPersonaIdRef.current !== targetPersonaId) return;
      setLogsState({
        personaId: targetPersonaId,
        items: res.logs,
        loaded: true,
        loading: false,
        error: null,
        schemaMissing: res.schemaMissing,
      });
    } catch (err) {
      if (currentPersonaIdRef.current !== targetPersonaId) return;
      setLogsState((prev) => ({
        personaId: targetPersonaId,
        items: prev.personaId === targetPersonaId ? prev.items : [],
        loaded: false,
        loading: false,
        error: formatExpErrorMessage(err, t('exp.recentLogsError')),
        schemaMissing: false,
      }));
    }
  }, [t]);

  useEffect(() => {
    if (!isOwner) return undefined;
    const handleExpUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<Partial<PersonaExpSettlementResult> & { personaId?: string }>
      ).detail;
      if (!detail?.personaId || detail.personaId !== persona._id) return;
      if (isExpandedRef.current && Number(detail.expDelta ?? 0) > 0) {
        void fetchRecentLogs(persona._id);
      }
    };
    window.addEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    return () => {
      window.removeEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    };
  }, [fetchRecentLogs, isOwner, persona._id]);

  const handleToggleLogs = () => {
    if (!isOwner) return;
    const nextExpanded = !logsExpanded;
    setLogsExpanded(nextExpanded);
    if (nextExpanded && (!activeLogsState.loaded || activeLogsState.error)) {
      void fetchRecentLogs(persona._id);
    }
  };

  const handleCheckin = async () => {
    if (!isOwner || checkingIn || checkedIn) return;
    setCheckingIn(true);
    try {
      const result = await statsApi.claimPersonaDailyCheckin(persona._id);
      if (result.alreadyCheckedIn && result.expDelta === 0) {
        toast(t('exp.alreadyCheckedInToast'));
      } else if (result.leveledUp) {
        toast.success(
          t('exp.checkinLevelUpToast', {
            level: result.level,
            title: result.title,
            exp: result.expDelta || DAILY_CHECKIN_EXP,
          })
        );
      } else {
        toast.success(
          t('exp.checkinSuccessToast', {
            exp: result.expDelta || DAILY_CHECKIN_EXP,
          })
        );
      }
      onExpUpdated?.(result);
    } catch (err) {
      toast.error(formatExpErrorMessage(err, t('exp.checkinFailed')));
    } finally {
      setCheckingIn(false);
    }
  };

  const totalPercent = Math.max(
    0,
    Math.min(100, dailyTotalLimit > 0 ? (dailyExpGained / dailyTotalLimit) * 100 : 0)
  );
  const chatPercent = Math.max(
    0,
    Math.min(100, chatDailyLimit > 0 ? (chatExpGained / chatDailyLimit) * 100 : 0)
  );
  const checkinPercent = checkedIn ? 100 : 0;
  const postPercent = Math.max(
    0,
    Math.min(100, postDailyLimit > 0 ? (postExpGained / postDailyLimit) * 100 : 0)
  );
  const giftPercent = Math.max(
    0,
    Math.min(100, giftDailyLimit > 0 ? (giftExpGained / giftDailyLimit) * 100 : 0)
  );

  return (
    <section
      aria-label={t('exp.cardTitle')}
      className="bg-white/90 dark:bg-slate-800/90 backdrop-blur-xl rounded-2xl shadow-sm p-4 sm:p-5 border border-sky-100/80 dark:border-slate-700/70 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-slate-800 dark:text-slate-100 truncate">
              {t('exp.cardTitle')}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {t('exp.cardSubtitle')}
            </p>
          </div>
        </div>

        <LevelBadge level={level} title={title} showTitle size="md" />
      </div>

      <ExpBar
        exp={exp}
        expNeeded={expNeeded}
        level={level}
        isMaxLevel={isMaxLevel}
        height="md"
        ariaLabel={t('exp.progressAria', { level })}
      />

      {isOwner && (
        <div className="space-y-3.5 pt-1">
          {schemaMissing && (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 p-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{t('exp.schemaMissingHint')}</span>
            </div>
          )}

          {error && !schemaMissing && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 p-3 text-xs text-rose-700 dark:text-rose-200">
              <span className="truncate">{error}</span>
              <button
                type="button"
                onClick={() => void refetch()}
                className="shrink-0 font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
              >
                {t('common.retry')}
              </button>
            </div>
          )}

          {/* 今日总进度概览 */}
          <div className="rounded-2xl bg-slate-50/85 dark:bg-slate-900/65 border border-sky-100/80 dark:border-slate-700/70 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t('exp.dailyTotalLabel')}
              </span>
              <div className="flex items-center gap-2">
                {allChannelsCompleted && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    {t('exp.allCapsReached')}
                  </span>
                )}
                <span className="text-xs font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {loading && !stats ? '--' : `${dailyExpGained} / ${dailyTotalLimit} XP`}
                </span>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label={t('exp.dailyTotalLabel')}
              aria-valuemin={0}
              aria-valuemax={dailyTotalLimit}
              aria-valuenow={Math.min(dailyExpGained, dailyTotalLimit)}
              className="w-full h-1.5 bg-sky-100/90 dark:bg-slate-800 rounded-full overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  allChannelsCompleted
                    ? 'bg-gradient-to-r from-emerald-400 to-teal-500'
                    : 'bg-gradient-to-r from-sky-400 to-cyan-500'
                }`}
                style={{ width: `${totalPercent}%` }}
              />
            </div>
          </div>

          {/* 今日各启用渠道进度网格 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. 今日聊天经验 */}
            <div className="rounded-2xl bg-sky-50/75 dark:bg-slate-900/60 border border-sky-100/90 dark:border-slate-700/70 p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 min-w-0">
                  <MessageSquareText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="truncate">{t('exp.dailyChatTitle')}</span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {chatCapReached && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      {t('exp.capReachedBadge')}
                    </span>
                  )}
                  <span className="text-xs font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                    {loading && !stats ? '--' : `${chatExpGained} / ${chatDailyLimit} XP`}
                  </span>
                </div>
              </div>
              <div className="w-full h-1.5 bg-sky-100/90 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-500 transition-all duration-300"
                  style={{ width: `${chatPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {chatCapReached
                  ? t('exp.dailyChatCapReached', { count: chatMessageCount })
                  : t('exp.dailyChatHint', {
                      remaining: chatMessagesUntilNextExp,
                      perExp: CHAT_MESSAGES_PER_EXP,
                      count: chatMessageCount,
                    })}
              </p>
            </div>

            {/* 2. 角色每日签到 */}
            <div className="rounded-2xl bg-cyan-50/65 dark:bg-slate-900/60 border border-cyan-100/90 dark:border-slate-700/70 p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <CalendarCheck2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                    <span className="truncate">{t('exp.dailyCheckinTitle')}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {checkedIn
                      ? t('exp.checkedInTodayDesc', { exp: DAILY_CHECKIN_EXP })
                      : t('exp.checkinRewardDesc', { exp: DAILY_CHECKIN_EXP })}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCheckin()}
                  disabled={checkingIn || checkedIn || (loading && !stats) || schemaMissing}
                  aria-label={
                    checkedIn
                      ? t('exp.checkedInBtn')
                      : t('exp.checkinBtn', { exp: DAILY_CHECKIN_EXP })
                  }
                  className={`shrink-0 min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    checkedIn
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 cursor-default'
                      : schemaMissing
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed'
                      : 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white shadow-sm disabled:opacity-60'
                  }`}
                >
                  {checkingIn ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t('exp.checkingIn')}</span>
                    </>
                  ) : checkedIn ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t('exp.checkedInBtn')}</span>
                    </>
                  ) : (
                    <span>{t('exp.checkinBtn', { exp: DAILY_CHECKIN_EXP })}</span>
                  )}
                </button>
              </div>
              <div className="w-full h-1.5 bg-cyan-100/90 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-500 transition-all duration-300"
                  style={{ width: `${checkinPercent}%` }}
                />
              </div>
            </div>

            {/* 3. 今日发布动态 */}
            <div className="rounded-2xl bg-indigo-50/55 dark:bg-slate-900/60 border border-indigo-100/85 dark:border-slate-700/70 p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 min-w-0">
                  <PenSquare className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">{t('exp.sourcePost')}</span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {postCapReached && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      {t('exp.capReachedBadge')}
                    </span>
                  )}
                  <span className="text-xs font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-300">
                    {loading && !stats ? '--' : `${postExpGained} / ${postDailyLimit} XP`}
                  </span>
                </div>
              </div>
              <div className="w-full h-1.5 bg-indigo-100/85 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-sky-500 transition-all duration-300"
                  style={{ width: `${postPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {postCapReached
                  ? t('exp.dailyPostCapReached', { count: postCount })
                  : t('exp.dailyPostDesc', { perPost: DAILY_POST_EXP, count: postCount })}
              </p>
            </div>

            {/* 4. 今日礼物互动 */}
            <div className="rounded-2xl bg-amber-50/55 dark:bg-slate-900/60 border border-amber-100/85 dark:border-slate-700/70 p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 min-w-0">
                  <Gift className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                  <span className="truncate">{t('exp.sourceGift')}</span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {giftCapReached && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      {t('exp.capReachedBadge')}
                    </span>
                  )}
                  <span className="text-xs font-mono font-bold tabular-nums text-amber-600 dark:text-amber-300">
                    {loading && !stats ? '--' : `${giftExpGained} / ${giftDailyLimit} XP`}
                  </span>
                </div>
              </div>
              <div className="w-full h-1.5 bg-amber-100/85 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all duration-300"
                  style={{ width: `${giftPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {giftCapReached
                  ? t('exp.dailyGiftCapReached', { count: giftCount })
                  : t('exp.dailyGiftDesc', { perGift: DAILY_GIFT_EXP, count: giftCount })}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
            {t('exp.ruleFooter', {
              perExp: CHAT_MESSAGES_PER_EXP,
              chatLimit: chatDailyLimit,
              checkinExp: DAILY_CHECKIN_EXP,
              postExp: DAILY_POST_EXP,
              postLimit: postDailyLimit,
              giftExp: DAILY_GIFT_EXP,
              giftLimit: giftDailyLimit,
            })}
          </p>

          {/* 近期经验流水（可折叠，仅角色本人可见） */}
          <div className="border-t border-sky-100/80 dark:border-slate-700/70 pt-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleToggleLogs}
                aria-expanded={logsExpanded}
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 hover:bg-sky-50/80 dark:hover:bg-slate-700/60 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <History className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="truncate">{t('exp.recentLogsToggle')}</span>
                  {activeLogsState.loaded && activeLogsState.items.length > 0 && (
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      ({activeLogsState.items.length})
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                    logsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {logsExpanded && (
                <button
                  type="button"
                  onClick={() => void fetchRecentLogs(persona._id)}
                  disabled={activeLogsState.loading}
                  aria-label={t('common.refresh')}
                  title={t('common.refresh')}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-50/90 dark:bg-slate-900/60 hover:bg-sky-50/80 dark:hover:bg-slate-700/60 border border-slate-200/70 dark:border-slate-700/70 text-slate-500 dark:text-slate-300 flex items-center justify-center transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${activeLogsState.loading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {logsExpanded && (
              <div className="mt-2.5 rounded-2xl bg-slate-50/75 dark:bg-slate-900/55 border border-slate-200/60 dark:border-slate-700/60 p-3">
                {activeLogsState.loading ? (
                  <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                    <span>{t('exp.recentLogsLoading')}</span>
                  </div>
                ) : activeLogsState.error ? (
                  <div className="py-3 flex items-center justify-between gap-2 text-xs text-rose-600 dark:text-rose-300">
                    <span className="truncate">{activeLogsState.error}</span>
                    <button
                      type="button"
                      onClick={() => void fetchRecentLogs(persona._id)}
                      className="shrink-0 font-semibold hover:underline cursor-pointer"
                    >
                      {t('common.retry')}
                    </button>
                  </div>
                ) : activeLogsState.schemaMissing ? (
                  <p className="py-3 text-center text-xs text-amber-700 dark:text-amber-300">
                    {t('exp.schemaMissingHint')}
                  </p>
                ) : activeLogsState.items.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t('exp.recentLogsEmpty')}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200/60 dark:divide-slate-700/60 max-h-64 overflow-y-auto pr-1">
                    {activeLogsState.items.map((log) => {
                      const labelKey = EXP_SOURCE_RULES[log.source]?.labelKey || 'exp.cardTitle';
                      const leveledUp = log.levelAfter > log.levelBefore;
                      return (
                        <li
                          key={log.id}
                          className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center shrink-0">
                              {getSourceIcon(log.source)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                                  {t(labelKey)}
                                </span>
                                {leveledUp && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300">
                                    {t('exp.logLevelUpBadge', {
                                      before: log.levelBefore,
                                      after: log.levelAfter,
                                    })}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums mt-0.5">
                                {formatExpLogTime(log.createdAt, {
                                  todayLabel: t('exp.todayAt'),
                                  yesterdayLabel: t('exp.yesterdayAt'),
                                })}
                              </p>
                            </div>
                          </div>

                          <span className="shrink-0 text-xs font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{log.expDelta} XP
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default PersonaExpCard;
