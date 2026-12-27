// client/src/i18n/i18nContextShared.ts
import { createContext, useContext } from 'react';
import { type Language } from './translations';

export type TranslationParams = Record<string, string | number>;

export interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (
    key: string,
    fallbackOrParams?: string | TranslationParams,
    extraParams?: TranslationParams
  ) => string;
}

export function interpolateI18nTemplate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`
  );
}

export const I18nContext = createContext<I18nContextType | undefined>(undefined);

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
        return interpolateI18nTemplate(fallback || key, params);
      },
    };
  }
  return context;
};
