// client/src/components/common/NoApiKeyModal.tsx
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, Key, Eye, EyeOff, Sparkles, Check, ArrowRight, X } from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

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

  const handleQuickSave = async () => {
    if (!geminiKey.trim()) {
      toast.error('请输入有效 Gemini API Key 或前往设置配置');
      return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/user/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ geminiKey: geminiKey.trim() })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success('✨ Key 已快速加密保存！现在可以享受 AI 互动');
        setGeminiKey('');
        onClose();
        if (onSuccess) onSuccess();
      } else {
        toast.error(data.error || '保存失败');
      }
    } catch (e: any) {
      toast.error('保存失败: ' + (e.message || '网络连接超时'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-lg bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-sky-900/10 overflow-hidden text-slate-800"
        >
          {/* Background Glow */}
          <div className="absolute -top-24 -right-24 w-48 h-48 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Icon & Title */}
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-600">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                未检测到 AI 密钥 <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200 font-semibold">BYOK 模式</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Bring Your Own Key · 隐私严密保护</p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            为了确保您的个人数据绝对隐私及万物阁 AI 服务平稳运转，本系统强制采用 <strong className="text-amber-600 font-semibold">BYOK (自备密钥)</strong> 模式。请填写您的 Gemini API Key 或前往设置面板完善配置。
          </p>

          {/* Quick Input Section */}
          <div className="space-y-4 bg-slate-50/80 border border-slate-200/80 p-4 rounded-2xl mb-6">
            <label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5"><Key className="w-3.5 h-3.5 text-amber-500" /> 快速填入 Gemini API Key</span>
              <span className="text-[10px] text-slate-400 font-mono">AES-256 密文处理</span>
            </label>

            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="AIzaSy..."
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                className="w-full bg-white border border-slate-200 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 placeholder-slate-400 outline-none transition pr-10 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-tight">
              <span>🔒</span>
              <span>您的 API Key 将直接加密写入数据库，仅用于向官方接口发起调用，绝不出售或泄漏。</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <button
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
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="w-full sm:w-1/2 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition duration-200 flex items-center justify-center gap-2 border border-slate-200 cursor-pointer text-sm"
            >
              <Sparkles className="w-4 h-4 text-sky-500" /> 前往【设置 ➔ API 密钥】 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
