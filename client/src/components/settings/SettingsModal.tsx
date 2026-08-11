// client/src/components/settings/SettingsModal.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Key, Sliders, Shield, Eye, EyeOff, Check, RefreshCw, X,
  Trash2, Volume2, VolumeX, Type, Languages, Moon, Sun, AlertTriangle, Sparkles
} from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUserUpdated?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onUserUpdated
}) => {
  const [activeTab, setActiveTab] = useState<'apikeys' | 'preferences' | 'account'>('apikeys');
  
  // Tab 1: API Keys & Model Config
  const [geminiKey, setGeminiKey] = useState('');
  const [deepseekKey, setDeepseekKey] = useState('');
  const [preferredModel, setPreferredModel] = useState('gemini-1.5-flash');
  const [showGemini, setShowGemini] = useState(false);
  const [showDeepseek, setShowDeepseek] = useState(false);
  const [testingGemini, setTestingGemini] = useState(false);
  const [testingDeepseek, setTestingDeepseek] = useState(false);

  // Tab 2: Preferences
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [fontSize, setFontSize] = useState('14px');
  const [defaultTranslate, setDefaultTranslate] = useState<'off' | 'simplified' | 'traditional'>('off');
  const [theme, setTheme] = useState('dark');

  // Tab 3: Account & Security
  const [userInfo, setUserInfo] = useState<any>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);

  // Load User Info & Settings on open
  useEffect(() => {
    if (isOpen) {
      loadUserSettings();
    }
  }, [isOpen]);

  const loadUserSettings = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      if (!token) return;

      const res = await fetch(`${API_BASE}/user/me`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUserInfo(data);
        setDisplayName(data.displayName || data.username || '');
        setAvatar(data.avatar || '');
        setSoundEnabled(data.soundEnabled !== false);
        setFontSize(data.fontSize || '14px');
        setDefaultTranslate(data.defaultTranslate || 'off');
        setTheme(data.theme || 'dark');

        if (data.apiKeys) {
          setGeminiKey(data.apiKeys.geminiKey || '');
          setDeepseekKey(data.apiKeys.deepseekKey || '');
          setPreferredModel(data.apiKeys.preferredModel || 'gemini-1.5-flash');
        }
      }
    } catch (e) {
      console.error('加载设置失败:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/user/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          displayName,
          avatar,
          theme,
          fontSize,
          soundEnabled,
          defaultTranslate,
          geminiKey,
          deepseekKey,
          preferredModel
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '✨ 设置与 API Key 保存成功！');
        if (onUserUpdated) onUserUpdated();
        onClose();
      } else {
        toast.error(data.error || '保存设置失败');
      }
    } catch (e: any) {
      toast.error('保存设置网络异常: ' + (e.message || ''));
    } finally {
      setSaving(false);
    }
  };

  const handleTestKey = async (provider: 'gemini' | 'deepseek') => {
    const isGemini = provider === 'gemini';
    if (isGemini) setTestingGemini(true);
    else setTestingDeepseek(true);

    try {
      const token = localStorage.getItem('token');
      const keyToTest = isGemini ? geminiKey : deepseekKey;

      const res = await fetch(`${API_BASE}/user/test-key`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          provider,
          apiKey: keyToTest
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `${provider} Key 连通测试通过！`);
      } else {
        toast.error(data.error || 'Key 连通测试未通过');
      }
    } catch (e: any) {
      toast.error('测试失败: ' + (e.message || '网络连接超时'));
    } finally {
      if (isGemini) setTestingGemini(false);
      else setTestingDeepseek(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword && deleteConfirmText !== '确认注销' && deleteConfirmText !== 'DELETE') {
      toast.error('请输入“确认注销”或正确填写原密码');
      return;
    }

    setDeleting(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/user/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          password: deletePassword,
          confirmText: deleteConfirmText
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success('账户已注销，即将清理缓存并返回首页');
        localStorage.clear();
        sessionStorage.clear();
        setTimeout(() => {
          window.location.href = '/login';
        }, 1500);
      } else {
        toast.error(data.error || '注销账户失败');
      }
    } catch (e: any) {
      toast.error('物理注销失败: ' + (e.message || ''));
    } finally {
      setDeleting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[9990] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-2xl bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl shadow-2xl shadow-sky-900/10 flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
        >
          {/* Top Header */}
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-sky-500/10 border border-sky-500/20 rounded-xl text-sky-600">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">系统与全局设置 Panel</h2>
                <p className="text-xs text-slate-500">BYOK 密钥隐私加密 · 个性化定制 · 账号管理</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 3-Tab Glass Header Nav */}
          <div className="px-6 pt-3 bg-slate-50/40 border-b border-slate-100 flex items-center gap-2">
            <button
              onClick={() => setActiveTab('apikeys')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'apikeys'
                  ? 'bg-white text-sky-600 border-sky-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Key className="w-4 h-4 text-amber-500" /> API 密钥与模型配置
            </button>

            <button
              onClick={() => setActiveTab('preferences')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'preferences'
                  ? 'bg-white text-sky-600 border-sky-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Sliders className="w-4 h-4 text-sky-500" /> 偏好与个性化
            </button>

            <button
              onClick={() => setActiveTab('account')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'account'
                  ? 'bg-white text-rose-600 border-rose-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Shield className="w-4 h-4 text-rose-500" /> 账号与安全
            </button>
          </div>

          {/* Modal Main Body */}
          <div className="p-6 overflow-y-auto flex-1 space-y-6">
            {loading ? (
              <div className="py-12 text-center text-slate-400 animate-pulse text-sm">
                加载设置中...
              </div>
            ) : (
              <>
                {/* Tab 1: API Keys & Model Config */}
                {activeTab === 'apikeys' && (
                  <div className="space-y-6">
                    {/* Privacy Banner */}
                    <div className="p-4 bg-sky-50 border border-sky-200 rounded-2xl flex items-start gap-3">
                      <div className="p-2 bg-sky-100 rounded-xl text-sky-600 flex-shrink-0 mt-0.5">
                        <Shield className="w-5 h-5" />
                      </div>
                      <div className="text-xs text-sky-900 leading-relaxed space-y-1">
                        <div>
                          <strong className="text-sky-950 font-semibold inline">🔒 AES-256 密文加密隐私保障：</strong>
                          您的 API Key 将通过对称加密算法安全保存在数据库中，仅用于为您发起 AI 角色对话请求。绝对禁止泄漏或挪作他用。
                        </div>
                        <a 
                          href="https://aistudio.google.com/app/apikey" 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-xs text-sky-600 hover:text-sky-800 underline font-semibold flex items-center gap-1 pt-1"
                        >
                          💡 1分钟免费获取 Google Gemini API Key 教程与官方申请入口 ➔
                        </a>
                      </div>
                    </div>

                    {/* Gemini Key */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                          <Key className="w-4 h-4 text-amber-500" /> Google Gemini API Key
                        </label>
                        <button
                          type="button"
                          onClick={() => handleTestKey('gemini')}
                          disabled={testingGemini}
                          className="text-xs text-sky-600 hover:text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-3 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer font-medium"
                        >
                          <RefreshCw className={`w-3 h-3 ${testingGemini ? 'animate-spin' : ''}`} /> ⚡ 连通性测试
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showGemini ? 'text' : 'password'}
                          placeholder="sk-..."
                          value={geminiKey}
                          onChange={(e) => setGeminiKey(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm font-mono text-slate-800 placeholder-slate-400 outline-none transition pr-10"
                        />
                        <button
                          type="button"
                          onClick={() => setShowGemini(!showGemini)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showGemini ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* DeepSeek Key */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                          <Key className="w-4 h-4 text-sky-500" /> DeepSeek API Key
                        </label>
                        <button
                          type="button"
                          onClick={() => handleTestKey('deepseek')}
                          disabled={testingDeepseek}
                          className="text-xs text-sky-600 hover:text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-3 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer font-medium"
                        >
                          <RefreshCw className={`w-3 h-3 ${testingDeepseek ? 'animate-spin' : ''}`} /> ⚡ 连通性测试
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showDeepseek ? 'text' : 'password'}
                          placeholder="sk-..."
                          value={deepseekKey}
                          onChange={(e) => setDeepseekKey(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm font-mono text-slate-800 placeholder-slate-400 outline-none transition pr-10"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDeepseek(!showDeepseek)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showDeepseek ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* Preferred Model */}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-sky-500" /> 默认首选 AI 引擎 / 模型
                      </label>
                      <select
                        value={preferredModel}
                        onChange={(e) => setPreferredModel(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm text-slate-800 outline-none transition"
                      >
                        <option value="gemini-1.5-flash">Google Gemini 1.5 Flash (推荐 · 极速流利)</option>
                        <option value="gemini-2.0-flash">Google Gemini 2.0 Flash (最新高灵性)</option>
                        <option value="deepseek-chat">DeepSeek V3 Chat (通用大模型)</option>
                        <option value="deepseek-reasoner">DeepSeek R1 Reasoner (深度推理)</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Tab 2: Preferences */}
                {activeTab === 'preferences' && (
                  <div className="space-y-6">
                    {/* Display Name */}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-700">显示昵称 (DisplayName)</label>
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm text-slate-800 outline-none transition"
                      />
                    </div>

                    {/* Font Size */}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                        <Type className="w-4 h-4 text-sky-500" /> 对话框字号大小
                      </label>
                      <div className="grid grid-cols-4 gap-2">
                        {['12px', '14px', '16px', '18px'].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setFontSize(sz)}
                            className={`py-2 px-3 text-xs font-semibold rounded-xl border transition cursor-pointer ${
                              fontSize === sz
                                ? 'bg-sky-50 border-sky-500 text-sky-600'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-800'
                            }`}
                          >
                            {sz} {sz === '14px' ? '(默认)' : ''}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sound Enabled */}
                    <div className="flex items-center justify-between p-4 bg-slate-50/80 border border-slate-200 rounded-2xl">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-sky-50 text-sky-600 rounded-xl">
                          {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-800">系统提示音效</div>
                          <div className="text-[11px] text-slate-500">开启或关闭打卡、赠礼与消息提醒提示音</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSoundEnabled(!soundEnabled)}
                        className={`w-12 h-6 rounded-full transition duration-200 relative cursor-pointer ${
                          soundEnabled ? 'bg-sky-500' : 'bg-slate-300'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-full bg-white absolute top-0.5 transition duration-200 ${
                          soundEnabled ? 'right-0.5' : 'left-0.5'
                        }`} />
                      </button>
                    </div>

                    {/* Translation */}
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                        <Languages className="w-4 h-4 text-sky-500" /> 默认多语言转换
                      </label>
                      <select
                        value={defaultTranslate}
                        onChange={(e: any) => setDefaultTranslate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm text-slate-800 outline-none transition"
                      >
                        <option value="off">关闭 (原汁原味展示)</option>
                        <option value="simplified">自动转换为简体中文 (zh-CN)</option>
                        <option value="traditional">自动转换为繁体中文 (zh-TW)</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Tab 3: Account & Security */}
                {activeTab === 'account' && (
                  <div className="space-y-6">
                    {/* Account Stats Info */}
                    <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-2xl space-y-3">
                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">当前登录账号凭证</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-slate-400 block">用户名 (Username)</span>
                          <span className="text-slate-800 font-mono font-medium">{userInfo?.username || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">关联邮箱 (Email)</span>
                          <span className="text-slate-800 font-mono font-medium">{userInfo?.email || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">系统身份 (Role)</span>
                          <span className="text-amber-600 font-bold uppercase">{userInfo?.role || 'user'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">拥有钻石 (Diamonds)</span>
                          <span className="text-sky-600 font-bold">💎 {userInfo?.coins || 0}</span>
                        </div>
                      </div>
                    </div>

                    {/* Danger Zone: Physical Account Delete */}
                    <div className="p-5 bg-rose-50 border border-rose-200 rounded-2xl space-y-3">
                      <div className="flex items-center gap-2 text-rose-600 font-bold text-sm">
                        <AlertTriangle className="w-5 h-5" /> 危险区域：物理注销账户
                      </div>
                      <p className="text-xs text-rose-700/80 leading-relaxed">
                        注销账户将直接从 MongoDB 中物理删除您的所有关联记录，包含角色、聊天历史、信箱邮件及钻石，不可逆转且无法恢复。
                      </p>

                      {!showDeleteConfirm ? (
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(true)}
                          className="px-4 py-2 bg-rose-100 hover:bg-rose-200 text-rose-700 border border-rose-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" /> 申请注销账户
                        </button>
                      ) : (
                        <div className="mt-3 space-y-3 p-4 bg-white border border-rose-200 rounded-xl">
                          <label className="text-xs font-semibold text-rose-800 block">
                            请输入“确认注销”或填入您的密码以二次确认：
                          </label>
                          <input
                            type="text"
                            placeholder="输入 确认注销 或 DELETE"
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            className="w-full bg-slate-50 border border-rose-300 rounded-lg px-3 py-2 text-xs text-rose-900 outline-none"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleDeleteAccount}
                              disabled={deleting}
                              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs transition cursor-pointer"
                            >
                              {deleting ? '正在注销...' : '确认彻底擦除'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowDeleteConfirm(false)}
                              className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs hover:bg-slate-200 cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer Save Controls */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
            >
              取消
            </button>
            <button
              onClick={handleSaveAll}
              disabled={saving}
              className="px-6 py-2 bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold rounded-xl transition duration-200 flex items-center gap-2 shadow-lg shadow-sky-500/20 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" /> {saving ? '保存中...' : '保存更改'}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
