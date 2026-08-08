// client/src/components/common/LanguageSelector.tsx
import React, { useState, useRef, useEffect } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { type Language } from '../../i18n/translations';
import { Globe, Check } from 'lucide-react';

interface Props {
  variant?: 'floating' | 'inline';
  className?: string;
}

export const LanguageSelector: React.FC<Props> = ({ variant = 'inline', className = '' }) => {
  const { language, setLanguage } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const options: Array<{ code: Language; label: string; flag: string }> = [
    { code: 'zh-CN', label: '简体中文', flag: '🇨🇳' },
    { code: 'zh-TW', label: '繁體中文', flag: '🇭🇰' },
    { code: 'en-US', label: 'English', flag: '🇺🇸' },
  ];

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentOption = options.find(o => o.code === language) || options[0];

  if (variant === 'floating') {
    return (
      <div className={`fixed bottom-4 right-4 z-50 ${className}`} ref={dropdownRef}>
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-2 px-3 py-2 bg-slate-900/80 dark:bg-slate-800/90 text-white backdrop-blur-md border border-white/20 rounded-full shadow-lg hover:bg-slate-800 active:scale-95 transition-all text-xs font-medium"
        >
          <Globe className="w-3.5 h-3.5 text-pink-400" />
          <span>{currentOption.flag} {currentOption.label}</span>
        </button>

        {isOpen && (
          <div className="absolute bottom-12 right-0 w-40 bg-slate-900/95 dark:bg-slate-900/95 border border-white/20 backdrop-blur-xl rounded-2xl shadow-2xl p-1.5 z-50 space-y-1 animate-in fade-in slide-in-from-bottom-2 duration-150">
            {options.map((opt) => (
              <button
                key={opt.code}
                onClick={() => {
                  setLanguage(opt.code);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all ${
                  language === opt.code
                    ? 'bg-pink-500/20 text-pink-300 font-bold border border-pink-500/30'
                    : 'text-gray-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span>{opt.flag}</span>
                  <span>{opt.label}</span>
                </span>
                {language === opt.code && <Check className="w-3.5 h-3.5 text-pink-400" />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`relative inline-block ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between gap-2 px-3 py-2 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-medium text-gray-700 dark:text-gray-200 hover:border-pink-500 transition-all w-full"
      >
        <span className="flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-pink-500" />
          <span>{currentOption.flag} {currentOption.label}</span>
        </span>
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1 w-full min-w-[140px] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl p-1 z-50 space-y-1">
          {options.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => {
                setLanguage(opt.code);
                setIsOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-all ${
                language === opt.code
                  ? 'bg-pink-50 dark:bg-pink-900/30 text-pink-600 dark:text-pink-400 font-bold'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-2">
                <span>{opt.flag}</span>
                <span>{opt.label}</span>
              </span>
              {language === opt.code && <Check className="w-3.5 h-3.5 text-pink-500" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
