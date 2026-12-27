// client/src/hooks/useMessageTranslation.ts
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { translateApi } from '../services/translateApi';
import { ByokRequiredError } from '../utils/aiProxyClient';
import { useByokPrompt } from '../contexts/byokPromptContextShared';
import { useI18n } from '../i18n/i18nContextShared';
import toast from 'react-hot-toast';

export interface LangOption {
  code: string;
  name: string;
  badge: string;
}

export const LANG_OPTIONS: LangOption[] = [
  { code: 'zh-CN', name: '简体中文', badge: '简' },
  { code: 'zh-TW', name: '繁體中文', badge: '繁' },
  { code: 'en', name: 'English', badge: 'EN' },
  { code: 'ja', name: '日本語', badge: 'JA' },
  { code: 'ko', name: '한국어', badge: 'KO' },
];

function normalizeStoredTargetLang(saved: string | null): string {
  if (!saved) return 'zh-CN';
  if (saved === 'zh') return 'zh-CN';
  return saved;
}

export interface PopoverPlacement {
  vertical: 'top' | 'bottom';
  horizontal: 'left' | 'right';
}

export interface TranslationController {
  musicData: Record<string, unknown> | null;
  isTranslatable: boolean;
  isTranslated: boolean;
  translatedContent: string;
  translationEngine: 'opencc' | 'byok-ai' | undefined;
  isLoading: boolean;
  errorMsg: string | null;
  targetLang: string;
  activeLangMeta: LangOption;
  showLangPicker: boolean;
  setShowLangPicker: React.Dispatch<React.SetStateAction<boolean>>;
  toggleLangPicker: (anchorEl?: HTMLElement | null) => void;
  pickerPlacement: PopoverPlacement;
  handleTranslate: (langCode?: string) => Promise<void>;
  restoreOriginal: () => void;
}

export interface UseMessageTranslationResult {
  containerRef: React.RefObject<HTMLDivElement | null>;
  controller: TranslationController;
}

interface UseMessageTranslationOptions {
  content: string;
  isAudio?: boolean;
  disabled?: boolean;
  isOwn?: boolean;
}

export function computeSafePopoverPlacement(
  anchorEl: HTMLElement | null | undefined,
  isOwn: boolean,
  minHorizontalSpace = 176,
  minTopSpace = 160
): PopoverPlacement {
  if (typeof window === 'undefined' || !anchorEl) {
    return { vertical: 'top', horizontal: isOwn ? 'right' : 'left' };
  }
  const rect = anchorEl.getBoundingClientRect();
  const vertical: 'top' | 'bottom' = rect.top >= minTopSpace ? 'top' : 'bottom';
  const spaceRight = window.innerWidth - rect.left;
  const spaceLeft = rect.right;

  let horizontal: 'left' | 'right';
  if (isOwn) {
    horizontal = spaceLeft >= minHorizontalSpace ? 'right' : 'left';
  } else {
    horizontal = spaceRight >= minHorizontalSpace ? 'left' : 'right';
  }
  return { vertical, horizontal };
}

export function useMessageTranslation({
  content,
  isAudio = false,
  disabled = false,
  isOwn = false,
}: UseMessageTranslationOptions): UseMessageTranslationResult {
  const { t } = useI18n();
  const { openQuickByok } = useByokPrompt();

  const [isTranslated, setIsTranslated] = useState(false);
  const [translatedContent, setTranslatedContent] = useState('');
  const [translationEngine, setTranslationEngine] = useState<'opencc' | 'byok-ai' | undefined>(
    undefined
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetLang, setTargetLang] = useState<string>(() =>
    normalizeStoredTargetLang(
      typeof window !== 'undefined' ? localStorage.getItem('translateTargetLang') : null
    )
  );
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [pickerPlacement, setPickerPlacement] = useState<PopoverPlacement>({
    vertical: 'top',
    horizontal: isOwn ? 'right' : 'left',
  });

  const isMountedRef = useRef(true);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const parsedJsonType = useMemo<Record<string, unknown> | null>(() => {
    if (!content) return null;
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
    return null;
  }, [content]);

  const musicData = useMemo<Record<string, unknown> | null>(() => {
    if (parsedJsonType && parsedJsonType.type === 'music') {
      return parsedJsonType;
    }
    return null;
  }, [parsedJsonType]);

  const isImagePayload = Boolean(parsedJsonType && parsedJsonType.type === 'image');

  const isTranslatable = Boolean(
    !disabled && !musicData && !isImagePayload && !isAudio && content && content.trim()
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!showLangPicker) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowLangPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showLangPicker]);

  const handleTranslateRef = useRef<(langCode?: string) => Promise<void>>(async () => {});

  const handleTranslate = useCallback(
    async (langCode?: string) => {
      if (!isTranslatable) return;
      const selectedLang = normalizeStoredTargetLang(langCode || targetLang);

      if (isTranslated && (!langCode || selectedLang === targetLang)) {
        setIsTranslated(false);
        setShowLangPicker(false);
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      setShowLangPicker(false);

      try {
        const res = await translateApi.lang(content, selectedLang);
        if (!isMountedRef.current) return;

        if (res && res.result) {
          setTranslatedContent(res.result);
          setTranslationEngine(res.engine);
          setIsTranslated(true);
          setTargetLang(selectedLang);
          localStorage.setItem('translateTargetLang', selectedLang);
        } else {
          setErrorMsg(t('translate.emptyResult', '未能获取翻译结果'));
        }
      } catch (error) {
        if (!isMountedRef.current) return;
        if (error instanceof ByokRequiredError) {
          openQuickByok({
            reason: t(
              'translate.byokReason',
              '跨语种智能翻译（英/日/韩等）需要绑定您自己的个人 AI 密钥，简繁中文转换无需密钥。'
            ),
            onSuccess: () => {
              void handleTranslateRef.current(selectedLang);
            },
          });
          return;
        }
        const message =
          error instanceof Error && error.message
            ? error.message
            : t('translate.failed', '翻译请求失败');
        setErrorMsg(message);
        toast.error(message);
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [content, isTranslatable, isTranslated, openQuickByok, t, targetLang]
  );

  useEffect(() => {
    handleTranslateRef.current = handleTranslate;
  }, [handleTranslate]);

  const restoreOriginal = useCallback(() => {
    setIsTranslated(false);
    setShowLangPicker(false);
  }, []);

  const toggleLangPicker = useCallback(
    (anchorEl?: HTMLElement | null) => {
      setShowLangPicker((prev) => {
        const next = !prev;
        if (next) {
          setPickerPlacement(
            computeSafePopoverPlacement(anchorEl || containerRef.current, isOwn, 176, 200)
          );
        }
        return next;
      });
    },
    [isOwn]
  );

  const activeLangMeta = useMemo(
    () => LANG_OPTIONS.find((opt) => opt.code === targetLang) || LANG_OPTIONS[0],
    [targetLang]
  );

  const controller = useMemo<TranslationController>(
    () => ({
      musicData,
      isTranslatable,
      isTranslated,
      translatedContent,
      translationEngine,
      isLoading,
      errorMsg,
      targetLang,
      activeLangMeta,
      showLangPicker,
      setShowLangPicker,
      toggleLangPicker,
      pickerPlacement,
      handleTranslate,
      restoreOriginal,
    }),
    [
      musicData,
      isTranslatable,
      isTranslated,
      translatedContent,
      translationEngine,
      isLoading,
      errorMsg,
      targetLang,
      activeLangMeta,
      showLangPicker,
      toggleLangPicker,
      pickerPlacement,
      handleTranslate,
      restoreOriginal,
    ]
  );

  return {
    containerRef,
    controller,
  };
}
