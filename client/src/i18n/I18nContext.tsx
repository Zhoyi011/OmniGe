// client/src/i18n/I18nContext.tsx
import React, { createContext, useContext, useState, useEffect } from 'react';
import { translations, type Language } from './translations';

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const STORAGE_KEY = 'omnige_lang';

function getInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'zh-CN';
  
  // 1. localStorage
  const saved = localStorage.getItem(STORAGE_KEY) as Language;
  if (saved && (saved === 'zh-CN' || saved === 'zh-TW' || saved === 'en-US')) {
    return saved;
  }

  // 2. navigator.language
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

  // 3. Fallback default
  return 'zh-CN';
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(getInitialLanguage);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem(STORAGE_KEY, lang);
  };

  useEffect(() => {
    // 同步设置 html lang tag
    document.documentElement.lang = language;
  }, [language]);

  const t = (key: string, fallback?: string): string => {
    const dict = translations[language] || translations['zh-CN'];
    if (dict && key in dict) {
      return (dict as Record<string, string>)[key];
    }
    // Fallback to zh-CN if missing in current lang
    const fallbackDict = translations['zh-CN'];
    if (fallbackDict && key in fallbackDict) {
      return (fallbackDict as Record<string, string>)[key];
    }
    return fallback || key;
  };

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = (): I18nContextType => {
  const context = useContext(I18nContext);
  if (!context) {
    // Provide safe fallback if used outside provider
    return {
      language: 'zh-CN',
      setLanguage: () => {},
      t: (key: string, fallback?: string) => fallback || key
    };
  }
  return context;
};
