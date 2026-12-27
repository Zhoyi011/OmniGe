// client/src/components/common/LanguageSelector.tsx
import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../i18n/i18nContextShared';
import { type Language } from '../../i18n/translations';
import { Globe, Check, ChevronDown, ChevronUp } from 'lucide-react';

interface Props {
  variant?: 'floating' | 'inline';
  className?: string;
}

const LANGUAGE_OPTIONS: Array<{ code: Language; label: string; tag: string }> = [
  { code: 'zh-CN', label: '简体中文', tag: 'CN' },
  { code: 'zh-TW', label: '繁體中文', tag: 'TW' },
  { code: 'en-US', label: 'English', tag: 'EN' },
];

export const LanguageSelector: React.FC<Props> = ({ variant = 'inline', className = '' }) => {
  const { language, setLanguage, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const currentOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === language) || LANGUAGE_OPTIONS[0];

  if (variant === 'floating') {
    return (
      <div
        ref={dropdownRef}
        className={`fixed z-50 ${className}`}
        style={{
          bottom: 'max(16px, env(safe-area-inset-bottom, 16px))',
          right: 'max(16px, env(safe-area-inset-right, 16px))',
        }}
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label={t('settings.language', '界面语言')}
          className="group min-h-[40px] flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/85 dark:bg-slate-900/85 hover:bg-white dark:hover:bg-slate-900 backdrop-blur-2xl border border-sky-200/80 dark:border-slate-700/80 hover:border-sky-400/80 dark:hover:border-sky-500/70 text-slate-700 dark:text-slate-100 shadow-lg shadow-sky-500/10 dark:shadow-slate-950/40 active:scale-[0.98] transition-all duration-150 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70"
        >
          <Globe className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0 transition-transform duration-200 group-hover:rotate-12" />
          <span className="tracking-tight">{currentOption.label}</span>
          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
            {currentOption.tag}
          </span>
          <ChevronUp
            className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-sky-500 dark:text-sky-400' : ''
            }`}
          />
        </button>

        <AnimatePresence>
          {isOpen && (
            <motion.div
              role="listbox"
              aria-label={t('settings.language', '界面语言')}
              initial={{ opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="absolute bottom-12 right-0 w-44 p-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-200/80 dark:border-slate-700/80 shadow-2xl shadow-sky-500/15 dark:shadow-black/50 space-y-1 origin-bottom-right"
            >
              {LANGUAGE_OPTIONS.map((opt) => {
                const isSelected = language === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setLanguage(opt.code);
                      setIsOpen(false);
                    }}
                    className={`w-full min-h-[38px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                      isSelected
                        ? 'bg-gradient-to-r from-sky-500/15 to-cyan-500/15 dark:from-sky-500/20 dark:to-cyan-500/20 text-sky-700 dark:text-sky-300 font-semibold border border-sky-200/80 dark:border-sky-500/30'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-sky-50/80 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white border border-transparent font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="truncate">{opt.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] tabular-nums ${
                          isSelected
                            ? 'text-sky-600/80 dark:text-sky-300/80'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {opt.tag}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
                      )}
                    </span>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className={`relative inline-block ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={t('settings.language', '界面语言')}
        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 px-3.5 py-2 bg-slate-50/90 dark:bg-slate-800/85 hover:bg-white dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
          <span className="truncate">{currentOption.label}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-sky-500 dark:text-sky-400' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="listbox"
            aria-label={t('settings.language', '界面语言')}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 mt-1.5 w-full min-w-[152px] p-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-200/80 dark:border-slate-700/80 rounded-2xl shadow-xl shadow-sky-500/10 dark:shadow-black/40 z-50 space-y-1 origin-top-right"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const isSelected = language === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setLanguage(opt.code);
                    setIsOpen(false);
                  }}
                  className={`w-full min-h-[36px] flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                    isSelected
                      ? 'bg-sky-50 dark:bg-sky-900/35 text-sky-600 dark:text-sky-300 font-semibold border border-sky-200/70 dark:border-sky-500/30'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent font-medium'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {opt.tag}
                    </span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
                    )}
                  </span>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
