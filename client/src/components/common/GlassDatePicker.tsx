// client/src/components/common/GlassDatePicker.tsx
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X, Clock } from 'lucide-react';
import { useI18n } from '../../i18n/i18nContextShared';

interface GlassDatePickerProps {
  selected: Date | null;
  onChange: (date: Date | null) => void;
  placeholderText?: string;
  showTimeSelect?: boolean;
  className?: string;
  disabled?: boolean;
  minDate?: Date;
  maxDate?: Date;
}

const GlassDatePicker: React.FC<GlassDatePickerProps> = ({
  selected,
  onChange,
  placeholderText,
  showTimeSelect = false,
  className = '',
  disabled = false,
  minDate,
  maxDate,
}) => {
  const { language, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [viewDate, setViewDate] = useState(selected || new Date());
  const [tempSelectedDate, setTempSelectedDate] = useState<Date | null>(selected);
  const [tempTime, setTempTime] = useState<string>(() => {
    if (selected) {
      return `${selected.getHours().toString().padStart(2, '0')}:${selected
        .getMinutes()
        .toString()
        .padStart(2, '0')}`;
    }
    return '12:00';
  });
  const [position, setPosition] = useState({ top: 0, left: 0, width: 320 });
  const [showYearPicker, setShowYearPicker] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const checkViewport = () => setIsMobileViewport(window.innerWidth < 640);
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();
    const days: Array<{ day: number; isCurrentMonth: boolean }> = [];
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      days.push({ day: daysInPrevMonth - i, isCurrentMonth: false });
    }
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({ day: i, isCurrentMonth: true });
    }
    const totalCells = Math.ceil(days.length / 7) * 7;
    const remainingCells = totalCells - days.length;
    for (let i = 1; i <= remainingCells; i++) {
      days.push({ day: i, isCurrentMonth: false });
    }
    return days;
  }, [year, month]);

  const weekDays = useMemo(
    () => (language === 'en-US' ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] : ['日', '一', '二', '三', '四', '五', '六']),
    [language]
  );

  const monthNames = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(language, { month: language === 'en-US' ? 'short' : 'long' });
    return Array.from({ length: 12 }, (_, idx) => formatter.format(new Date(2024, idx, 1)));
  }, [language]);

  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const arr: number[] = [];
    for (let y = currentYear + 10; y >= currentYear - 85; y--) {
      arr.push(y);
    }
    return arr;
  }, [currentYear]);

  const updatePosition = useCallback(() => {
    if (!containerRef.current || isMobileViewport) return;
    const rect = containerRef.current.getBoundingClientRect();
    const pickerWidth = Math.min(324, window.innerWidth - 20);
    const pickerHeight = showYearPicker ? 360 : showTimeSelect ? 430 : 380;

    let top = rect.bottom + 6;
    if (top + pickerHeight > window.innerHeight - 10 && rect.top - pickerHeight - 6 > 10) {
      top = rect.top - pickerHeight - 6;
    } else if (top + pickerHeight > window.innerHeight - 10) {
      top = Math.max(10, window.innerHeight - pickerHeight - 10);
    }

    let left = rect.left + rect.width / 2 - pickerWidth / 2;
    left = Math.max(10, Math.min(left, window.innerWidth - pickerWidth - 10));
    setPosition({ top, left, width: pickerWidth });
  }, [isMobileViewport, showTimeSelect, showYearPicker]);

  const openPicker = () => {
    if (disabled) return;
    setShowYearPicker(false);
    setTempSelectedDate(selected);
    if (selected) {
      setViewDate(selected);
      setTempTime(
        `${selected.getHours().toString().padStart(2, '0')}:${selected
          .getMinutes()
          .toString()
          .padStart(2, '0')}`
      );
    }
    setIsOpen(true);
    requestAnimationFrame(() => updatePosition());
  };

  useEffect(() => {
    if (!isOpen || isMobileViewport) return;
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, isMobileViewport, showYearPicker, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (isMobileViewport) return;
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node) &&
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setShowYearPicker(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setShowYearPicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, isMobileViewport]);

  const isToday = (day: number, isCurrentMonth: boolean) => {
    if (!isCurrentMonth) return false;
    const today = new Date();
    return today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;
  };

  const isTempSelected = (day: number, isCurrentMonth: boolean) => {
    if (!isCurrentMonth || !tempSelectedDate) return false;
    return (
      tempSelectedDate.getFullYear() === year &&
      tempSelectedDate.getMonth() === month &&
      tempSelectedDate.getDate() === day
    );
  };

  const isDisabledDate = (day: number, isCurrentMonth: boolean) => {
    if (!isCurrentMonth) return true;
    const date = new Date(year, month, day);
    if (minDate && date < new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate())) return true;
    if (maxDate && date > new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate())) return true;
    return false;
  };

  const selectDate = (day: number, isCurrentMonth: boolean) => {
    if (!isCurrentMonth || isDisabledDate(day, isCurrentMonth)) return;
    const newDate = new Date(year, month, day);
    const [hours, minutes] = tempTime.split(':');
    newDate.setHours(parseInt(hours || '12', 10), parseInt(minutes || '0', 10), 0, 0);
    setTempSelectedDate(newDate);

    if (!showTimeSelect && !isMobileViewport) {
      onChange(newDate);
      setIsOpen(false);
      setShowYearPicker(false);
    }
  };

  const confirmSelection = () => {
    const baseDate = tempSelectedDate || new Date(year, month, 1);
    const [hours, minutes] = tempTime.split(':');
    const finalDate = new Date(baseDate);
    finalDate.setHours(parseInt(hours || '12', 10), parseInt(minutes || '0', 10), 0, 0);
    onChange(finalDate);
    setIsOpen(false);
    setShowYearPicker(false);
  };

  const clearSelection = () => {
    onChange(null);
    setIsOpen(false);
    setShowYearPicker(false);
  };

  const formatDisplayDate = () => {
    if (!selected) return '';
    const dateStr = `${selected.getFullYear()}-${String(selected.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(selected.getDate()).padStart(2, '0')}`;
    if (showTimeSelect) {
      return `${dateStr} ${String(selected.getHours()).padStart(2, '0')}:${String(
        selected.getMinutes()
      ).padStart(2, '0')}`;
    }
    return dateStr;
  };

  const renderBody = () => (
    <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-sky-200/80 dark:border-slate-700/70 overflow-hidden text-slate-800 dark:text-slate-100">
      {showYearPicker ? (
        <>
          <div className="bg-gradient-to-r from-sky-500 to-cyan-500 px-3.5 py-2.5 flex items-center justify-between text-white">
            <button
              type="button"
              onClick={() => setShowYearPicker(false)}
              className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-bold text-sm">{t('birthday.yearLabel', '选择年份')}</span>
            <div className="w-8" />
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-3 max-h-64 overflow-y-auto">
            {years.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => {
                  setViewDate(new Date(y, month, 1));
                  setShowYearPicker(false);
                }}
                className={`py-2 rounded-xl text-sm font-semibold tabular-nums transition cursor-pointer ${
                  y === year
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                    : 'hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="bg-gradient-to-r from-sky-500 to-cyan-500 px-3.5 py-2.5 flex items-center justify-between text-white">
            <button
              type="button"
              onClick={() => setViewDate(new Date(year, month - 1, 1))}
              className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowYearPicker(true)}
                className="font-bold text-sm px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 transition tabular-nums cursor-pointer"
              >
                {year} ▼
              </button>
              <select
                value={month}
                onChange={(e) => setViewDate(new Date(year, parseInt(e.target.value, 10), 1))}
                className="bg-white/20 text-white font-bold text-sm px-2 py-1 rounded-lg cursor-pointer hover:bg-white/30 transition outline-none"
              >
                {monthNames.map((m, idx) => (
                  <option key={idx} value={idx} className="text-slate-900 bg-white">
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setViewDate(new Date(year, month + 1, 1))}
              className="w-8 h-8 rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 px-2.5 pt-3">
            {weekDays.map((day) => (
              <div
                key={day}
                className="text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500 py-1"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 px-2.5 pb-2.5">
            {calendarDays.map(({ day, isCurrentMonth }, index) => {
              const today = isToday(day, isCurrentMonth);
              const tempSel = isTempSelected(day, isCurrentMonth);
              const dis = isDisabledDate(day, isCurrentMonth);

              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => selectDate(day, isCurrentMonth)}
                  disabled={dis}
                  className={`relative h-9 rounded-xl text-xs font-semibold tabular-nums transition cursor-pointer ${
                    !isCurrentMonth ? 'text-slate-300 dark:text-slate-700 cursor-default' : ''
                  } ${dis && isCurrentMonth ? 'opacity-35 cursor-not-allowed' : ''} ${
                    tempSel
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                      : today
                      ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-600 dark:text-sky-300'
                      : !dis && isCurrentMonth
                      ? 'hover:bg-sky-50 dark:hover:bg-slate-800'
                      : ''
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {showTimeSelect && (
            <div className="border-t border-slate-100 dark:border-slate-800 px-3.5 py-2.5 flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-500 shrink-0" />
              <input
                type="time"
                value={tempTime}
                onChange={(e) => setTempTime(e.target.value)}
                step="60"
                className="flex-1 px-2.5 py-1.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 focus:ring-2 focus:ring-sky-500 outline-none tabular-nums"
              />
            </div>
          )}

          <div className="border-t border-slate-100 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2 bg-sky-50/40 dark:bg-slate-800/40">
            <button
              type="button"
              onClick={clearSelection}
              className="px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-rose-500 rounded-lg transition cursor-pointer"
            >
              {t('birthday.clear', '清除')}
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel', '取消')}
              </button>
              <button
                type="button"
                onClick={confirmSelection}
                className="px-3.5 py-1.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-bold rounded-xl shadow-sm hover:brightness-105 transition cursor-pointer"
              >
                {t('common.confirm', '确认')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={`w-full min-h-[42px] px-3.5 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 focus:ring-2 focus:ring-sky-500 outline-none transition cursor-pointer flex items-center justify-between gap-2 text-left text-sm disabled:opacity-50 ${className}`}
      >
        <span className={`truncate tabular-nums ${selected ? 'text-slate-800 dark:text-slate-100 font-medium' : 'text-slate-400'}`}>
          {formatDisplayDate() || placeholderText || t('birthday.placeholder', '选择日期')}
        </span>
        <Calendar className="w-4 h-4 text-sky-500 shrink-0" />
      </button>

      {isOpen &&
        !disabled &&
        createPortal(
          isMobileViewport ? (
            <div
              className="fixed inset-0 z-[10050] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm"
              onClick={() => setIsOpen(false)}
            >
              <div
                ref={pickerRef}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-t-3xl overflow-hidden bg-white dark:bg-slate-900 shadow-2xl"
                style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
              >
                <div className="pt-2.5 pb-1 flex items-center justify-between px-4">
                  <div className="w-8" />
                  <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {renderBody()}
              </div>
            </div>
          ) : (
            <div
              ref={pickerRef}
              className="fixed z-[10050]"
              style={{
                top: `${position.top}px`,
                left: `${position.left}px`,
                width: `${position.width}px`,
              }}
            >
              {renderBody()}
            </div>
          ),
          document.body
        )}
    </div>
  );
};

export default GlassDatePicker;