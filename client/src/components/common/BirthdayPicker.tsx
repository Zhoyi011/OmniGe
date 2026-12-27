// client/src/components/common/BirthdayPicker.tsx
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Check,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  formatLocalDateISO,
  parseLocalDateISO,
  getZodiacByDate,
  getLocalizedZodiacLabel,
  formatLocalizedDate,
} from '../../utils/zodiacHelpers';

export interface BirthdayPickerProps {
  value?: Date | string | null;
  onChange: (isoDate: string, dateObj: Date | null) => void;
  placeholder?: string;
  disabled?: boolean;
  minYear?: number;
  maxDate?: Date;
  className?: string;
  triggerVariant?: 'default' | 'translucent';
  showZodiacBadge?: boolean;
}

const DECADE_PRESETS = [1970, 1980, 1990, 2000, 2010];

export const BirthdayPicker: React.FC<BirthdayPickerProps> = ({
  value,
  onChange,
  placeholder,
  disabled = false,
  minYear = 1940,
  maxDate,
  className = '',
  triggerVariant = 'default',
  showZodiacBadge = true,
}) => {
  const { language, t } = useI18n();
  const maxAllowedDate = useMemo(() => {
    const base = maxDate || new Date();
    return new Date(base.getFullYear(), base.getMonth(), base.getDate(), 23, 59, 59);
  }, [maxDate]);
  const maxYear = maxAllowedDate.getFullYear();

  const parsedValue = useMemo(() => parseLocalDateISO(value), [value]);

  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [viewMode, setViewMode] = useState<'calendar' | 'year'>('calendar');

  // Draft date components while picker is open
  const defaultFocusDate = useMemo(() => {
    if (parsedValue) return parsedValue;
    return new Date(Math.min(2000, maxYear), 0, 1, 12, 0, 0);
  }, [parsedValue, maxYear]);

  const [draftYear, setDraftYear] = useState(defaultFocusDate.getFullYear());
  const [draftMonth, setDraftMonth] = useState(defaultFocusDate.getMonth());
  const [draftDay, setDraftDay] = useState(defaultFocusDate.getDate());
  const [decadeStart, setDecadeStart] = useState(
    Math.floor(defaultFocusDate.getFullYear() / 12) * 12
  );

  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0, width: 332 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const yearListRef = useRef<HTMLDivElement>(null);
  const monthListRef = useRef<HTMLDivElement>(null);
  const dayListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const checkViewport = () => setIsMobileViewport(window.innerWidth < 640);
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  const syncDraftFromValue = useCallback(() => {
    const base = parsedValue || new Date(Math.min(2000, maxYear), 0, 1, 12, 0, 0);
    setDraftYear(base.getFullYear());
    setDraftMonth(base.getMonth());
    setDraftDay(base.getDate());
    setDecadeStart(Math.max(minYear, Math.floor(base.getFullYear() / 12) * 12));
  }, [parsedValue, maxYear, minYear]);

  const daysInMonth = useMemo(() => new Date(draftYear, draftMonth + 1, 0).getDate(), [draftYear, draftMonth]);

  const safeDraftDay = Math.min(draftDay, daysInMonth);

  const draftDateObj = useMemo(() => {
    const candidate = new Date(draftYear, draftMonth, safeDraftDay, 12, 0, 0);
    if (candidate > maxAllowedDate) {
      return new Date(maxAllowedDate.getFullYear(), maxAllowedDate.getMonth(), maxAllowedDate.getDate(), 12, 0, 0);
    }
    return candidate;
  }, [draftYear, draftMonth, safeDraftDay, maxAllowedDate]);

  const draftZodiac = useMemo(() => getZodiacByDate(draftDateObj), [draftDateObj]);
  const committedZodiac = useMemo(() => getZodiacByDate(parsedValue), [parsedValue]);

  const computePopoverPosition = useCallback(() => {
    if (!triggerRef.current || isMobileViewport) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(344, window.innerWidth - 24);
    const estimatedHeight = 408;

    let top = rect.bottom + 8;
    if (top + estimatedHeight > window.innerHeight - 12 && rect.top - estimatedHeight - 8 > 12) {
      top = rect.top - estimatedHeight - 8;
    } else if (top + estimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - estimatedHeight - 12);
    }

    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }

    setPopoverPos({ top, left, width });
  }, [isMobileViewport]);

  const handleOpen = () => {
    if (disabled) return;
    syncDraftFromValue();
    setViewMode('calendar');
    setIsOpen(true);
    requestAnimationFrame(() => computePopoverPosition());
  };

  useEffect(() => {
    if (!isOpen || isMobileViewport) return;
    computePopoverPosition();
    const onScrollOrResize = () => computePopoverPosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isOpen, isMobileViewport, computePopoverPosition]);

  // Auto-scroll mobile wheel columns smoothly when sheet opens
  useEffect(() => {
    if (!isOpen || !isMobileViewport) return;
    const timer = setTimeout(() => {
      const centerSelected = (container: HTMLDivElement | null) => {
        if (!container) return;
        const active = container.querySelector('[data-active="true"]') as HTMLElement | null;
        if (active) {
          active.scrollIntoView({ block: 'center', behavior: 'auto' });
        }
      };
      centerSelected(yearListRef.current);
      centerSelected(monthListRef.current);
      centerSelected(dayListRef.current);
    }, 60);
    return () => clearTimeout(timer);
  }, [isOpen, isMobileViewport]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (isMobileViewport) return;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [isOpen, isMobileViewport]);

  const monthLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(language, { month: language === 'en-US' ? 'short' : 'long' });
    return Array.from({ length: 12 }, (_, idx) => formatter.format(new Date(2024, idx, 1)));
  }, [language]);

  const weekDayLabels = useMemo(() => {
    if (language === 'en-US') return ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    return ['日', '一', '二', '三', '四', '五', '六'];
  }, [language]);

  const yearsDescending = useMemo(() => {
    const arr: number[] = [];
    for (let y = maxYear; y >= minYear; y--) arr.push(y);
    return arr;
  }, [maxYear, minYear]);

  const decadeGridYears = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < 12; i++) {
      const y = decadeStart + i;
      if (y >= minYear && y <= maxYear) arr.push(y);
    }
    return arr;
  }, [decadeStart, minYear, maxYear]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(draftYear, draftMonth, 1).getDay();
    const cells: Array<{ day: number; inMonth: boolean }> = [];
    const prevMonthDays = new Date(draftYear, draftMonth, 0).getDate();
    for (let i = firstWeekday - 1; i >= 0; i--) {
      cells.push({ day: prevMonthDays - i, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, inMonth: true });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      cells.push({ day: d, inMonth: false });
    }
    return cells;
  }, [draftYear, draftMonth, daysInMonth]);

  const isDayDisabled = (day: number, inMonth: boolean) => {
    if (!inMonth) return true;
    const candidate = new Date(draftYear, draftMonth, day, 12, 0, 0);
    return candidate > maxAllowedDate;
  };

  const handleConfirm = () => {
    const finalIso = formatLocalDateISO(draftDateObj);
    onChange(finalIso, draftDateObj);
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange('', null);
    setIsOpen(false);
  };

  const jumpToYear = (year: number) => {
    const clamped = Math.max(minYear, Math.min(maxYear, year));
    setDraftYear(clamped);
    setDecadeStart(Math.max(minYear, Math.floor(clamped / 12) * 12));
    if (isMobileViewport) {
      setTimeout(() => {
        const active = yearListRef.current?.querySelector('[data-active="true"]') as HTMLElement | null;
        active?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 30);
    }
  };

  const triggerStyles =
    triggerVariant === 'translucent'
      ? 'bg-white/20 border-white/30 text-white hover:bg-white/25'
      : 'bg-slate-50/90 dark:bg-slate-800/85 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:border-sky-400 dark:hover:border-sky-500';

  const formattedTriggerText = parsedValue ? formatLocalizedDate(parsedValue, language) : '';

  return (
    <div className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={`w-full min-h-[44px] px-3.5 py-2 border rounded-xl flex items-center justify-between gap-2 text-sm transition outline-none focus:ring-2 focus:ring-sky-500/60 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${triggerStyles}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Calendar
            className={`w-4 h-4 shrink-0 ${
              triggerVariant === 'translucent' ? 'text-white/80' : 'text-sky-500 dark:text-sky-400'
            }`}
          />
          {formattedTriggerText ? (
            <span className="truncate font-medium tabular-nums">{formattedTriggerText}</span>
          ) : (
            <span
              className={`truncate ${
                triggerVariant === 'translucent' ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {placeholder || t('birthday.placeholder', '选择你的生日')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showZodiacBadge && committedZodiac && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gradient-to-r ${committedZodiac.color} text-white shadow-sm`}
            >
              <span>{committedZodiac.icon}</span>
              <span>{getLocalizedZodiacLabel(committedZodiac, language)}</span>
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''} ${
              triggerVariant === 'translucent' ? 'text-white/70' : 'text-slate-400'
            }`}
          />
        </div>
      </button>

      {isOpen &&
        !disabled &&
        createPortal(
          <AnimatePresence>
            {isMobileViewport ? (
              /* ========== 移动端自适应 Bottom Sheet（独立触控滚列 + 年代快跳） ========== */
              <div
                className="fixed inset-0 z-[10050] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm"
                onClick={() => setIsOpen(false)}
                role="dialog"
                aria-modal="true"
                aria-label={t('birthday.sheetTitle', '选择生日')}
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 28, stiffness: 300 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t border-sky-100 dark:border-slate-800 rounded-t-3xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
                  style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}
                >
                  {/* 顶部拖拽指示条 */}
                  <div className="pt-3 pb-1 flex justify-center">
                    <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                  </div>

                  {/* 标题与实时星座预览 */}
                  <div className="px-5 py-2.5 flex items-center justify-between border-b border-sky-100/80 dark:border-slate-800">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {t('birthday.sheetTitle', '选择出生日期')}
                      </h3>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs font-medium text-sky-600 dark:text-sky-400 tabular-nums">
                          {formatLocalizedDate(draftDateObj, language)}
                        </span>
                        {draftZodiac && (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-gradient-to-r ${draftZodiac.color} text-white`}
                          >
                            {draftZodiac.icon} {getLocalizedZodiacLabel(draftZodiac, language)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                      aria-label={t('common.close', '关闭')}
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* 年代快捷跳转栏 */}
                  <div className="px-4 py-2.5 bg-sky-50/60 dark:bg-slate-800/40 border-b border-sky-100/60 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0 mr-1">
                      {t('birthday.quickDecade', '年代')}:
                    </span>
                    {DECADE_PRESETS.filter((d) => d <= maxYear).map((decade) => {
                      const activeDecade = Math.floor(draftYear / 10) * 10 === decade;
                      return (
                        <button
                          key={decade}
                          type="button"
                          onClick={() => jumpToYear(decade + 5)}
                          className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer ${
                            activeDecade
                              ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {decade}s
                        </button>
                      );
                    })}
                  </div>

                  {/* 三列触控滚轮选择区（年 / 月 / 日） */}
                  <div className="px-4 py-3">
                    <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500 mb-1.5">
                      <span>{t('birthday.yearLabel', '年份')}</span>
                      <span>{t('birthday.monthLabel', '月份')}</span>
                      <span>{t('birthday.dayLabel', '日期')}</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 h-56">
                      {/* 年列 */}
                      <div
                        ref={yearListRef}
                        className="overflow-y-auto overscroll-contain rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-1.5 space-y-1"
                      >
                        {yearsDescending.map((y) => {
                          const active = y === draftYear;
                          return (
                            <button
                              key={y}
                              type="button"
                              data-active={active}
                              onClick={() => setDraftYear(y)}
                              className={`w-full min-h-[42px] rounded-xl text-sm font-semibold tabular-nums transition cursor-pointer ${
                                active
                                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-700/60'
                              }`}
                            >
                              {y}
                            </button>
                          );
                        })}
                      </div>

                      {/* 月列 */}
                      <div
                        ref={monthListRef}
                        className="overflow-y-auto overscroll-contain rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-1.5 space-y-1"
                      >
                        {monthLabels.map((label, idx) => {
                          const active = idx === draftMonth;
                          const futureMonth =
                            draftYear === maxYear && idx > maxAllowedDate.getMonth();
                          return (
                            <button
                              key={idx}
                              type="button"
                              disabled={futureMonth}
                              data-active={active}
                              onClick={() => setDraftMonth(idx)}
                              className={`w-full min-h-[42px] rounded-xl text-sm font-semibold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-700/60'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      {/* 日列 */}
                      <div
                        ref={dayListRef}
                        className="overflow-y-auto overscroll-contain rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-1.5 space-y-1"
                      >
                        {Array.from({ length: daysInMonth }, (_, idx) => idx + 1).map((d) => {
                          const active = d === Math.min(draftDay, daysInMonth);
                          const disabledDay = isDayDisabled(d, true);
                          return (
                            <button
                              key={d}
                              type="button"
                              disabled={disabledDay}
                              data-active={active}
                              onClick={() => setDraftDay(d)}
                              className={`w-full min-h-[42px] rounded-xl text-sm font-semibold tabular-nums transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-700/60'
                              }`}
                            >
                              {String(d).padStart(2, '0')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 底部操作栏 */}
                  <div className="px-5 pt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleClear}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
                    >
                      {t('birthday.clear', '清除')}
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirm}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-bold shadow-md shadow-sky-500/20 hover:brightness-105 active:scale-[0.98] transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>{t('birthday.confirm', '确认生日')}</span>
                    </button>
                  </div>
                </motion.div>
              </div>
            ) : (
              /* ========== 桌面端与平板智能防遮挡 Popover ========== */
              <motion.div
                ref={popoverRef}
                initial={{ opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -4 }}
                transition={{ duration: 0.16 }}
                role="dialog"
                aria-modal="false"
                aria-label={t('birthday.sheetTitle', '选择出生日期')}
                className="fixed z-[10050] bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-sky-200/80 dark:border-slate-700/70 overflow-hidden text-slate-800 dark:text-slate-100"
                style={{
                  top: `${popoverPos.top}px`,
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                }}
              >
                {/* 海盐渐变顶栏 */}
                <div className="bg-gradient-to-r from-sky-500 to-cyan-500 px-3.5 py-2.5 text-white flex items-center justify-between gap-2">
                  {viewMode === 'year' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setDecadeStart((prev) => Math.max(minYear, prev - 12))}
                        className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
                        aria-label={t('common.prev', '上一步')}
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('calendar')}
                        className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 transition tabular-nums cursor-pointer"
                      >
                        {decadeStart} – {Math.min(maxYear, decadeStart + 11)}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDecadeStart((prev) =>
                            Math.min(Math.max(minYear, maxYear - 11), prev + 12)
                          )
                        }
                        className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
                        aria-label={t('common.next', '下一步')}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (draftMonth === 0) {
                            if (draftYear > minYear) {
                              setDraftYear((y) => y - 1);
                              setDraftMonth(11);
                            }
                          } else {
                            setDraftMonth((m) => m - 1);
                          }
                        }}
                        className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
                        aria-label={t('birthday.prevMonth', '上个月')}
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDecadeStart(Math.max(minYear, Math.floor(draftYear / 12) * 12));
                            setViewMode('year');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-bold tabular-nums flex items-center gap-1 transition cursor-pointer"
                        >
                          <span>{draftYear}</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>

                        <select
                          value={draftMonth}
                          onChange={(e) => setDraftMonth(Number(e.target.value))}
                          className="bg-white/20 hover:bg-white/30 text-white text-xs font-bold px-2 py-1 rounded-lg outline-none cursor-pointer"
                        >
                          {monthLabels.map((label, idx) => (
                            <option key={idx} value={idx} className="text-slate-900 bg-white">
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (draftMonth === 11) {
                            if (draftYear < maxYear) {
                              setDraftYear((y) => y + 1);
                              setDraftMonth(0);
                            }
                          } else if (
                            !(draftYear === maxYear && draftMonth >= maxAllowedDate.getMonth())
                          ) {
                            setDraftMonth((m) => m + 1);
                          }
                        }}
                        className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
                        aria-label={t('birthday.nextMonth', '下个月')}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                {viewMode === 'year' ? (
                  <div className="p-3 space-y-3">
                    <div className="flex items-center justify-between gap-1 flex-wrap">
                      {DECADE_PRESETS.filter((d) => d <= maxYear).map((decade) => (
                        <button
                          key={decade}
                          type="button"
                          onClick={() => setDecadeStart(Math.max(minYear, decade))}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                            decadeStart <= decade + 9 && decadeStart + 11 >= decade
                              ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {decade}s
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {decadeGridYears.map((y) => (
                        <button
                          key={y}
                          type="button"
                          onClick={() => {
                            setDraftYear(y);
                            setViewMode('calendar');
                          }}
                          className={`py-2.5 rounded-xl text-xs font-bold tabular-nums transition cursor-pointer ${
                            y === draftYear
                              ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                              : 'hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {y}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3">
                    <div className="grid grid-cols-7 gap-1 mb-1">
                      {weekDayLabels.map((wd) => (
                        <div
                          key={wd}
                          className="text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500 py-1"
                        >
                          {wd}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {calendarCells.map((cell, idx) => {
                        const isSelected = cell.inMonth && cell.day === safeDraftDay;
                        const disabledCell = isDayDisabled(cell.day, cell.inMonth);
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={disabledCell}
                            onClick={() => {
                              if (!disabledCell) {
                                setDraftDay(cell.day);
                              }
                            }}
                            className={`h-9 rounded-xl text-xs font-semibold tabular-nums transition cursor-pointer ${
                              !cell.inMonth
                                ? 'text-slate-300 dark:text-slate-700 cursor-default'
                                : disabledCell
                                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                : isSelected
                                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {cell.day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 星座联动预览与底部动作 */}
                <div className="px-3.5 py-2.5 border-t border-sky-100/80 dark:border-slate-800 bg-sky-50/50 dark:bg-slate-800/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums truncate">
                      {formatLocalizedDate(draftDateObj, language)}
                    </span>
                    {draftZodiac && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gradient-to-r ${draftZodiac.color} text-white shrink-0`}
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{draftZodiac.icon}</span>
                        <span>{getLocalizedZodiacLabel(draftZodiac, language)}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleClear}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                    >
                      {t('birthday.clear', '清除')}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        {t('common.cancel', '取消')}
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirm}
                        className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-bold shadow-sm hover:brightness-105 transition cursor-pointer"
                      >
                        {t('common.confirm', '确认')}
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};

export default BirthdayPicker;
