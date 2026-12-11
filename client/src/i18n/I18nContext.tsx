// client/src/i18n/I18nContext.tsx
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { translations, type Language } from './translations';
import { convertSimplifiedToTraditionalSync } from '../services/translateApi';

export type TranslationParams = Record<string, string | number>;

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (
    key: string,
    fallbackOrParams?: string | TranslationParams,
    extraParams?: TranslationParams
  ) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const STORAGE_KEY = 'omnige_lang';

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`
  );
}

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
        return interpolate(currentDict[key], params);
      }

      const zhCnDict = translations['zh-CN'];
      if (zhCnDict && key in zhCnDict) {
        const base = zhCnDict[key];
        const converted =
          language === 'zh-TW' ? convertSimplifiedToTraditionalSync(base) : base;
        return interpolate(converted, params);
      }

      const rawFallback = fallback || key;
      const convertedFallback =
        language === 'zh-TW' ? convertSimplifiedToTraditionalSync(rawFallback) : rawFallback;
      return interpolate(convertedFallback, params);
    },
    [language]
  );

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = (): I18nContextType => {
  const context = useContext(I18nContext);
  if (!context) {
    return {
      language: 'zh-CN',
      setLanguage: () => {},
      t: (key: string, fallbackOrParams?: string | TranslationParams, extraParams?: TranslationParams) => {
        const fallback = typeof fallbackOrParams === 'string' ? fallbackOrParams : undefined;
        const params =
          typeof fallbackOrParams === 'object' && fallbackOrParams !== null
            ? fallbackOrParams
            : extraParams;
        return interpolate(fallback || key, params);
      },
    };
  }
  return context;
};
