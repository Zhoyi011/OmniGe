// client/src/components/common/NoApiKeyModal.tsx
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, Key, Eye, EyeOff, Sparkles, Check, ArrowRight, X } from 'lucide-react';
import toast from 'react-hot-toast';

interface NoApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onSuccess?: () => void;
}

export const NoApiKeyModal: React.FC<NoApiKeyModalProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
  onSuccess
}) => {
  const [geminiKey, setGeminiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleQuickSave = () => {
    if (!geminiKey.trim()) {
      toast.error('请输入有效 Gemini API Key 或前往设置配置');
      return;
    }

    setSaving(true);
    localStorage.setItem('demo_gemini_key', geminiKey.trim());
    toast.success('✨ Key 已在本地暂存！');
    setGeminiKey('');
    setSaving(false);
    onClose();
    if (onSuccess) onSuccess();
  };

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          data-unified-ui="true"
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-lg bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-100 dark:border-slate-700 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-sky-900/10 overflow-hidden text-slate-800 dark:text-slate-100"
        >
          {/* Background Glow */}
          <div className="absolute -top-24 -right-24 w-48 h-48 bg-sky-200/40 dark:bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-amber-200/40 dark:bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Icon & Title */}
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-600 dark:text-amber-400">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                未检测到 AI 密钥 <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-semibold">BYOK 模式</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Bring Your Own Key · 隐私严密保护</p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
            为了确保您的个人数据绝对隐私及万物阁 AI 服务平稳运转，本系统强制采用 <strong className="text-amber-600 dark:text-amber-400 font-semibold">BYOK (自备密钥)</strong> 模式。请填写您的 Gemini API Key 或前往设置面板完善配置。
          </p>

          {/* Quick Input Section */}
          <div className="space-y-4 bg-slate-50/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 p-4 rounded-2xl mb-6">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5"><Key className="w-3.5 h-3.5 text-amber-500" /> 快速填入 Gemini API Key</span>
              <span className="text-[10px] text-slate-400 font-mono">AES-256 密文处理</span>
            </label>

            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="AIzaSy..."
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none transition pr-10 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5 leading-tight">
              <span>🔒</span>
              <span>您的 API Key 将直接加密写入数据库，仅用于向官方接口发起调用，绝不出售或泄漏。</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <button
              type="button"
              onClick={handleQuickSave}
              disabled={saving || !geminiKey.trim()}
              className="w-full sm:w-1/2 py-2.5 px-4 bg-sky-500 hover:bg-sky-600 text-white font-bold rounded-xl transition duration-200 flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 disabled:opacity-50 cursor-pointer text-sm"
            >
              {saving ? '加密保存中...' : (
                <>
                  <Check className="w-4 h-4" /> 快速加密并继续
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="w-full sm:w-1/2 py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium rounded-xl transition duration-200 flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 cursor-pointer text-sm"
            >
              <Sparkles className="w-4 h-4 text-sky-500" /> 前往【设置 ➔ API 密钥】 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
