// client/src/i18n/I18nContext.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { translations, type Language } from './translations';
import { convertSimplifiedToTraditionalSync } from '../services/translateApi';
import {
  I18nContext,
  interpolateI18nTemplate,
  type TranslationParams,
} from './i18nContextShared';

export type { TranslationParams };

const STORAGE_KEY = 'omnige_lang';

function getInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'zh-CN';

  const saved = localStorage.getItem(STORAGE_KEY) as Language;
  if (saved && (saved === 'zh-CN' || saved === 'zh-TW' || saved === 'en-US')) {
    return saved;
  }

  const navLang = navigator.language || '';
  if (navLang.startsWith('zh-TW') || navLang.startsWith('zh-HK') || navLang.startsWith('zh-MO')) {
    return 'zh-TW';
  }
  if (navLang.startsWith('zh')) {
    return 'zh-CN';
  }
  if (navLang.startsWith('en')) {
    return 'en-US';
  }

  return 'zh-CN';
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(getInitialLanguage);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem(STORAGE_KEY, lang);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback(
    (
      key: string,
      fallbackOrParams?: string | TranslationParams,
      extraParams?: TranslationParams
    ): string => {
      const fallback = typeof fallbackOrParams === 'string' ? fallbackOrParams : undefined;
      const params =
        typeof fallbackOrParams === 'object' && fallbackOrParams !== null
          ? fallbackOrParams
          : extraParams;

      const currentDict = translations[language];
      if (currentDict && key in currentDict) {
        return interpolateI18nTemplate(currentDict[key], params);
      }

      const zhCnDict = translations['zh-CN'];
      if (zhCnDict && key in zhCnDict) {
        const base = zhCnDict[key];
        const converted =
          language === 'zh-TW' ? convertSimplifiedToTraditionalSync(base) : base;
        return interpolateI18nTemplate(converted, params);
      }

      const rawFallback = fallback || key;
      const convertedFallback =
        language === 'zh-TW' ? convertSimplifiedToTraditionalSync(rawFallback) : rawFallback;
      return interpolateI18nTemplate(convertedFallback, params);
    },
    [language]
  );

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
};
