import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { KeyRound, Globe, Cpu, X, Check, ShieldCheck, Loader2, PlayCircle, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { userApi } from '../../services/userApi';
import { useI18n } from '../../i18n/i18nContextShared';

interface QuickByokModalProps {
  isOpen: boolean;
  reason?: string;
  onClose: () => void;
  onSuccess?: () => void | Promise<void>;
}

export const QuickByokModal: React.FC<QuickByokModalProps> = ({
  isOpen,
  reason,
  onClose,
  onSuccess,
}) => {
  const { t } = useI18n();
  const initialCached = userApi.getCachedByokConfig();
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(() => initialCached?.baseUrl || '');
  const [model, setModel] = useState(() => initialCached?.model || '');
  const [showAdvanced, setShowAdvanced] = useState(() =>
    Boolean(initialCached?.baseUrl || initialCached?.model)
  );
  const [loadingExisting, setLoadingExisting] = useState(isOpen);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [hasExistingKey, setHasExistingKey] = useState(() => Boolean(initialCached?.hasKey));
  const [maskedKey, setMaskedKey] = useState(() => initialCached?.maskedKey || '');
  const [saving, setSaving] = useState(false);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setLoadingExisting(true);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    userApi
      .getByokConfig({ forceRefresh: true })
      .then((cfg) => {
        if (!active) return;
        setHasExistingKey(cfg.hasKey);
        setMaskedKey(cfg.maskedKey || '');
        setBaseUrl(cfg.baseUrl || '');
        setModel(cfg.model || '');
        if (cfg.baseUrl || cfg.model) setShowAdvanced(true);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleGoToSettingsTutorial = () => {
    onClose();
    window.dispatchEvent(
      new CustomEvent('omnige:navigate', {
        detail: { to: '/settings?tab=account&byokTutorial=1#byok-settings' },
      })
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = apiKey.trim();
    if (!cleanKey && !hasExistingKey) {
      toast.error('请先粘贴您的个人 API Key');
      return;
    }
    setSaving(true);
    try {
      await userApi.saveByokConfig({
        ...(cleanKey ? { apiKey: cleanKey } : {}),
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        provider: baseUrl.trim() ? 'openai_compatible' : 'gemini',
      });
      toast.success('个人 BYOK 配置已保存，正在继续执行...');
      setApiKey('');
      onClose();
      if (onSuccess) {
        await onSuccess();
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存密钥失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[10020] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t sm:border border-sky-100 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] pb-[env(safe-area-inset-bottom)] text-slate-800 dark:text-slate-100"
          >
            {/* 头部 */}
            <div className="px-5 py-4 border-b border-sky-100/80 dark:border-slate-800 bg-gradient-to-r from-sky-50/80 to-cyan-50/70 dark:from-slate-900 dark:to-slate-900 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                    配置个人 AI 密钥 (BYOK)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    触发 @AI 与 AI 辅助仅消耗触发者本人的 API 额度
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 transition shrink-0"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/50 space-y-2.5 text-xs text-sky-800 dark:text-sky-200">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {reason ||
                      '当前操作需要调用您个人的大模型密钥。密钥将安全加密保存在您的云端账户中，群内 @AI 对话不占用群主或创建者的额度。'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGoToSettingsTutorial}
                  className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-sky-200 dark:border-sky-700/70 text-sky-700 dark:text-sky-300 font-semibold hover:bg-sky-100/80 dark:hover:bg-sky-900/40 transition flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-1.5">
                    <PlayCircle className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>{t('byok.goToSettingsTutorial', '前往设置查看教程')}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
                </button>
              </div>

              {hasExistingKey && maskedKey && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span>云端已存密钥</span>
                  <span className="font-mono tabular-nums font-semibold">{maskedKey}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  个人 API Key {!hasExistingKey && <span className="text-rose-500">*</span>}
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    hasExistingKey
                      ? '留空沿用当前云端密钥，或粘贴新 Key 进行替换'
                      : '粘贴 Gemini Key (AIza...) 或 OpenAI 兼容 Key (sk-...)'
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-sky-200/80 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                  autoComplete="off"
                  required={!hasExistingKey}
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                {showAdvanced ? '收起高级接口配置（Base URL / 模型名）' : '+ 自定义 OpenAI 兼容端点与模型（选填）'}
              </button>

              {showAdvanced && (
                <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70">
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <Globe className="w-3.5 h-3.5 text-sky-500" />
                      <span>自定义 Base URL（选填，留空默认 Gemini 官方）</span>
                    </label>
                    <input
                      type="url"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="例如：https://api.openai.com/v1"
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      <Cpu className="w-3.5 h-3.5 text-sky-500" />
                      <span>指定模型名称（选填）</span>
                    </label>
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="例如：gemini-2.5-flash 或 gpt-4o-mini"
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  稍后再说
                </button>
                <button
                  type="submit"
                  disabled={saving || loadingExisting || (!apiKey.trim() && !hasExistingKey)}
                  className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs sm:text-sm font-bold shadow-md shadow-sky-500/20 disabled:opacity-50 flex items-center justify-center gap-1.5 transition"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>保存中...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>保存并继续</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default QuickByokModal;
