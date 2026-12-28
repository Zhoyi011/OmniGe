// client/src/components/persona/PersonaExpCard.tsx
import React, { useState } from 'react';
import { CalendarCheck2, CheckCircle2, Loader2, MessageSquareText, Sparkles, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import { statsApi } from '../../services/statsApi';
import { useUserStats } from '../../hooks/useUserStats';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  CHAT_MESSAGES_PER_EXP,
  DAILY_CHAT_EXP_LIMIT,
  DAILY_CHECKIN_EXP,
  formatExpErrorMessage,
  getPersonaExpProgress,
  type PersonaExpSettlementResult,
} from '../../utils/expHelpers';
import { ExpBar } from '../common/ExpBar';
import { LevelBadge } from '../common/LevelBadge';

interface PersonaExpCardProps {
  persona: Persona;
  isOwner: boolean;
  onExpUpdated?: (result: PersonaExpSettlementResult) => void;
}

export const PersonaExpCard: React.FC<PersonaExpCardProps> = ({
  persona,
  isOwner,
  onExpUpdated,
}) => {
  const { t } = useI18n();
  const { stats, loading, error, refetch } = useUserStats(persona._id);
  const [checkingIn, setCheckingIn] = useState(false);

  const fallbackProgress = getPersonaExpProgress(persona);
  const level = stats?.hasPersona ? stats.level : fallbackProgress.level;
  const exp = stats?.hasPersona ? stats.exp : fallbackProgress.exp;
  const expNeeded = stats?.hasPersona ? stats.expNeeded : fallbackProgress.expNeeded;
  const title = stats?.hasPersona ? stats.title : fallbackProgress.title;
  const isMaxLevel = level >= 100;

  const chatExpGained = stats?.chatExpGained ?? 0;
  const chatDailyLimit = stats?.chatDailyLimit ?? DAILY_CHAT_EXP_LIMIT;
  const chatMessageCount = stats?.chatMessageCount ?? 0;
  const chatMessagesUntilNextExp = stats?.chatMessagesUntilNextExp ?? CHAT_MESSAGES_PER_EXP;
  const checkedIn = Boolean(stats?.checkedIn);
  const schemaMissing = Boolean(stats?.schemaMissing);
  const chatCapReached = chatExpGained >= chatDailyLimit;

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
        <div className="space-y-3 pt-1">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 今日聊天经验 */}
            <div className="rounded-2xl bg-sky-50/75 dark:bg-slate-900/60 border border-sky-100/90 dark:border-slate-700/70 p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <MessageSquareText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  {t('exp.dailyChatTitle')}
                </span>
                <span className="text-xs font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {loading && !stats ? '--' : `${chatExpGained} / ${chatDailyLimit} XP`}
                </span>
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

            {/* 角色每日签到 */}
            <div className="rounded-2xl bg-cyan-50/65 dark:bg-slate-900/60 border border-cyan-100/90 dark:border-slate-700/70 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <CalendarCheck2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <span>{t('exp.dailyCheckinTitle')}</span>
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
                aria-label={checkedIn ? t('exp.checkedInBtn') : t('exp.checkinBtn', { exp: DAILY_CHECKIN_EXP })}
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
          </div>

          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t('exp.ruleFooter', {
              perExp: CHAT_MESSAGES_PER_EXP,
              chatLimit: chatDailyLimit,
              checkinExp: DAILY_CHECKIN_EXP,
            })}
          </p>
        </div>
      )}
    </section>
  );
};

export default PersonaExpCard;
