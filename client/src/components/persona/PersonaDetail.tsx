import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Wand2, Loader2, X } from 'lucide-react';
import { ReportModal } from '../common/ReportModal';
import { personaApi, roomApi, type Persona, type SpeechStyleConfig } from '../../services/api';
import toast from 'react-hot-toast';
import AvatarUpload from '../common/AvatarUpload';
import AvatarFrame from '../common/AvatarFrame';
import PersonaGuardianList from './PersonaGuardianList';
import PersonaRelationships from './PersonaRelationships';
import PersonaPosts from './PersonaPosts';
import PersonaEquipments from './PersonaEquipments';
import AIChat from '../chat/AIChat';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import { useI18n } from '../../i18n/I18nContext';
import { useAppData } from '../../contexts/AppDataContext';
import { useFriend } from '../../contexts/FriendContext';
import { type RelationshipDetails } from '../../services/friendApi';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import SmartBackButton from '../common/SmartBackButton';
import { useCropDraft } from '../../contexts/CropDraftContext';
import { useByokPrompt } from '../../contexts/ByokPromptContext';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { RoleIdentityBadges } from '../common/RoleBadge';

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const obj = url as { image?: string; name?: string };
    urlStr = obj.image || obj.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const PersonaDetail = () => {
  const { personaId } = useParams<{ personaId: string }>();
  const navigate = useNavigate();
  const [persona, setPersona] = useState<Persona | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'info' | 'guardians' | 'relationships' | 'posts'>('info');
  const [isCurrentUserPersona, setIsCurrentUserPersona] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showAvatarUpload, setShowAvatarUpload] = useState(false);
  const [showAIChat, setShowAIChat] = useState(false);
  const [showCardPreview, setShowCardPreview] = useState(false);
  const [showSwitchPanel, setShowSwitchPanel] = useState(false);
  const [availablePersonas, setAvailablePersonas] = useState<Persona[]>([]);
  const switchPanelRef = useRef<HTMLDivElement>(null);
  const { language } = useI18n();
  const { userInfo, currentPersona, switchPersona } = useAppData();
  const {
    friends,
    sendRequest,
    acceptRequest,
    cancelRequest,
    removeFriend,
    getRelationshipWithPersona,
  } = useFriend();
  const { peekCropResult, clearCropResult } = useCropDraft();
  const { openQuickByok } = useByokPrompt();
  const isMountedRef = useRef(true);
  const processedCropJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [isEditingBio, setIsEditingBio] = useState(false);
  const [editBio, setEditBio] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  const [isEditingStyle, setIsEditingStyle] = useState(false);
  const [editStyle, setEditStyle] = useState<SpeechStyleConfig>({});
  const [savingStyle, setSavingStyle] = useState(false);
  const [styleAiLoading, setStyleAiLoading] = useState(false);

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editSignature, setEditSignature] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [adoptingTemplate, setAdoptingTemplate] = useState(false);
  const [relationship, setRelationship] = useState<RelationshipDetails>({ status: 'none' });
  const [friendBusy, setFriendBusy] = useState(false);

  const loadPersona = async () => {
    try {
      setLoading(true);
      const data = await personaApi.getPersonaDetail(personaId!);
      setPersona(data);
      const isOwner = Boolean(userInfo && data.userId === userInfo._id);
      setIsCurrentUserPersona(isOwner);
    } catch {
      toast.error('角色不存在或已被删除');
      navigate('/persona');
    } finally {
      setLoading(false);
    }
  };

  const loadAvailablePersonas = async () => {
    try {
      const data = await personaApi.getMyPersonas();
      const list = Array.isArray(data) ? data : [];
      setAvailablePersonas(list.filter((p: Persona) => p.status === 'approved'));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (personaId) void loadPersona();
    void loadAvailablePersonas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personaId]);

  useEffect(() => {
    if (!personaId || isCurrentUserPersona) {
      setRelationship({ status: isCurrentUserPersona ? 'self' : 'none' });
      return;
    }
    let cancelled = false;
    void getRelationshipWithPersona(personaId)
      .then((rel) => {
        if (!cancelled) setRelationship(rel);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [personaId, isCurrentUserPersona, friends, getRelationshipWithPersona]);

  useEffect(() => {
    if (!personaId) return;
    const cropped = peekCropResult(`persona_detail:${personaId}`);
    if (!cropped) return;
    if (processedCropJobIdRef.current === cropped.jobId) return;
    processedCropJobIdRef.current = cropped.jobId;

    const applyCropped = async () => {
      try {
        const res = await uploadAvatarToCloudinary(cropped.blob || cropped.dataUrl, 'persona');
        await personaApi.update(personaId, { avatar: res.url });
        clearCropResult(`persona_detail:${personaId}`, cropped.jobId);
        if (isMountedRef.current) {
          setPersona((prev) => (prev ? { ...prev, avatar: res.url } : null));
        }
        toast.success('角色头像已更新');
      } catch {
        clearCropResult(`persona_detail:${personaId}`, cropped.jobId);
        toast.error('保存头像失败，请重试');
      }
    };
    void applyCropped();
  }, [personaId, peekCropResult, clearCropResult]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (switchPanelRef.current && !switchPanelRef.current.contains(e.target as Node)) {
        setShowSwitchPanel(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSaveSettings = async () => {
    if (!persona) return;
    setSavingSettings(true);
    try {
      const res = await personaApi.updateSettings(persona._id, {
        signature: editSignature,
      });
      if (res.success || res.persona) {
        setPersona((prev) =>
          prev ? { ...prev, signature: editSignature } : null
        );
        setShowSettingsModal(false);
        toast.success('个性签名更新成功');
      } else {
        toast.error(res.message || '更新失败');
      }
    } catch {
      toast.error('保存失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopyFriendCode = (code: string) => {
    if (!navigator.clipboard) {
      const textArea = document.createElement('textarea');
      textArea.value = code;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      toast.success('好友码已复制');
      return;
    }
    void navigator.clipboard.writeText(code);
    toast.success('好友码已复制到剪贴板');
  };

  const handleQuickSwitch = async (selectedPersona: Persona) => {
    try {
      await roomApi.setActivePersona(selectedPersona._id);
      await switchPersona(selectedPersona);
      localStorage.setItem('lastUsedPersonaId', selectedPersona._id);
      setShowSwitchPanel(false);
      toast.success(`已切换至 ${selectedPersona.displayName || selectedPersona.name}`);
      navigate(`/persona/${selectedPersona._id}`);
    } catch {
      toast.error('切换失败');
    }
  };

  const handleAvatarUpload = async (url: string) => {
    if (!persona) return;
    try {
      await personaApi.update(persona._id, { avatar: url });
      setPersona((prev) => (prev ? { ...prev, avatar: url } : null));
      toast.success('头像更新成功');
    } catch {
      toast.error('保存头像失败');
    }
  };

  const handleSaveBio = async () => {
    if (!persona) return;
    setSavingBio(true);
    try {
      await personaApi.update(persona._id, { description: editBio });
      setPersona((prev) => (prev ? { ...prev, description: editBio } : prev));
      setIsEditingBio(false);
      toast.success('简介已更新');
    } catch {
      toast.error('保存失败');
    } finally {
      setSavingBio(false);
    }
  };

  const handleAiAssistStyle = async () => {
    if (!persona) return;
    setStyleAiLoading(true);
    try {
      const res = await personaApi.generateAiFieldDraft({
        field: 'speechStyle',
        name: persona.displayName || persona.name,
        category: persona.category || 'public',
        aiOrigin: persona.aiOrigin || undefined,
        occupation: editStyle.occupation,
        background: persona.description,
        personality: editStyle.personality,
        speechStyle: editStyle,
      });
      if (res.speechStyle) {
        setEditStyle((prev) => ({ ...prev, ...res.speechStyle }));
        toast.success('已生成说话风格建议');
      }
    } catch (err: unknown) {
      if (err instanceof ByokRequiredError) {
        openQuickByok({
          reason: '使用 AI 说话风格辅助需要先配置您自己的 AI API Key（仅消耗个人额度）',
          onSuccess: handleAiAssistStyle,
        });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'AI 辅助失败');
    } finally {
      setStyleAiLoading(false);
    }
  };

  const handleSaveStyle = async () => {
    if (!persona) return;
    setSavingStyle(true);
    try {
      const res = await personaApi.updateSettings(persona._id, {
        speechStyleConfig: editStyle,
      });
      setPersona(res.persona);
      setIsEditingStyle(false);
      toast.success('说话风格已保存');
    } catch {
      toast.error('保存说话风格失败');
    } finally {
      setSavingStyle(false);
    }
  };

  const handleStartChat = () => {
    if (!persona) return;
    if (persona.category === 'ai' || !isCurrentUserPersona) {
      navigate(`/private-chat/${persona._id}`);
      return;
    }
    setShowAIChat(true);
  };

  const handleAdoptTemplate = async () => {
    if (!persona || adoptingTemplate) return;
    setAdoptingTemplate(true);
    try {
      const res = await personaApi.adoptTemplate(persona._id);
      const adopted = res.persona;
      await roomApi.setActivePersona(adopted._id).catch(() => {});
      await switchPersona(adopted);
      localStorage.setItem('lastUsedPersonaId', adopted._id);
      toast.success(
        adopted.instanceNumber
          ? `已领用 ${adopted.displayName || adopted.name} #${adopted.instanceNumber}`
          : `已领用 ${adopted.displayName || adopted.name}`
      );
      navigate(`/persona/${adopted._id}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '领用公开模板失败');
    } finally {
      setAdoptingTemplate(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="text-slate-400 dark:text-slate-500">加载中...</div>
      </div>
    );
  }

  if (!persona) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="text-slate-400 dark:text-slate-500">角色不存在</div>
      </div>
    );
  }

  const frameName = getFrameNameFromUrl(persona.equipped?.avatarFrame || persona.equipped?.avatarFrameUrl);
  const ocTagText = language === 'en-US' ? 'OC' : language === 'zh-TW' ? '原創' : '原创';
  const styleCfg = persona.speechStyleConfig || {};
  const hasStyleContent = Boolean(
    styleCfg.occupation ||
      styleCfg.personality ||
      styleCfg.speakingTone ||
      styleCfg.pacing ||
      styleCfg.sampleLine
  );

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-gradient-to-br from-slate-50 to-sky-50/40 dark:from-slate-900 dark:to-slate-800">
      <div className="bg-gradient-to-r from-sky-600 to-cyan-600 text-white">
        <div className="px-3 sm:px-4 py-3 flex items-center gap-2">
          <SmartBackButton
            fallback="/persona"
            variant="header-light"
            className="!rounded-full"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-base sm:text-lg font-semibold flex-1 min-w-0 truncate">角色主页</h1>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {isCurrentUserPersona && (
              <>
                <button
                  onClick={() => {
                    setEditDisplayName(persona.displayName || persona.name);
                    setEditSignature(persona.signature || '');
                    setShowSettingsModal(true);
                  }}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-white/20 rounded-full transition"
                  title="角色设置"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
                <button
                  onClick={() => setShowAvatarUpload(true)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-white/20 rounded-full transition"
                  title="更换头像"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              </>
            )}

            <button onClick={handleStartChat} className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-white/20 rounded-full transition" title="私聊 / 对话">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </button>

            <button onClick={() => setShowCardPreview(true)} className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-white/20 rounded-full transition" title="生成角色卡">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </button>

            {!isCurrentUserPersona && (
              <button
                onClick={() => setShowReportModal(true)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-rose-500/30 text-rose-200 hover:text-white rounded-full transition"
                title="举报该角色"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </button>
            )}
          </div>
        </div>

        <div className="mx-3 sm:mx-4 mb-6 p-4 sm:p-6 bg-white/10 rounded-2xl backdrop-blur-sm border border-white/20">
          <div className="flex items-center gap-3.5 sm:gap-5">
            <AvatarFrame
              avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
              frameName={frameName}
              size="lg"
              className="persona-detail sm:hidden shrink-0"
            />
            <AvatarFrame
              avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
              frameName={frameName}
              size="xl"
              className="persona-detail hidden sm:block shrink-0"
            />

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-2xl font-bold break-words">
                  {persona.displayName || persona.name}
                </h2>
                <RoleIdentityBadges
                  category={persona.category}
                  roleMode={persona.roleMode}
                  aiOrigin={persona.aiOrigin}
                  instanceNumber={persona.instanceNumber}
                  sameNameNumber={persona.sameNameNumber}
                  size="sm"
                  originalLabel={ocTagText}
                />

                {isCurrentUserPersona && (
                  <button
                    onClick={() => {
                      setEditDisplayName(persona.displayName || persona.name);
                      setEditSignature(persona.signature || '');
                      setShowSettingsModal(true);
                    }}
                    className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg transition flex items-center gap-1"
                    title="设置角色主页"
                  >
                    <span>设置</span>
                  </button>
                )}

                {isCurrentUserPersona && availablePersonas.length > 1 && (
                  <div className="relative" ref={switchPanelRef}>
                    <button
                      onClick={() => setShowSwitchPanel(!showSwitchPanel)}
                      className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg transition flex items-center gap-1"
                      title="切换角色"
                    >
                      <span>切换</span>
                    </button>

                    {showSwitchPanel && (
                      <PersonaSwitchPanel
                        personas={availablePersonas}
                        currentPersona={persona}
                        onSelect={handleQuickSwitch}
                        onClose={() => setShowSwitchPanel(false)}
                        position="bottom"
                        align="left"
                      />
                    )}
                  </div>
                )}
              </div>

              <p className="text-sm text-white/90 italic mt-1.5 line-clamp-1 opacity-90 font-medium">
                {persona.signature ? `“ ${persona.signature} ”` : '这家伙很懒，还没有设置个性签名...'}
              </p>

              <div className="flex flex-wrap gap-1.5 items-center mt-2.5">
                {persona.tags?.slice(0, 5).map((tag, i) => (
                  <span key={i} className="text-[11px] bg-white/20 px-2 py-0.5 rounded-lg">
                    #{tag}
                  </span>
                ))}

                {persona.friendCode && (
                  <button
                    type="button"
                    onClick={() => handleCopyFriendCode(persona.friendCode!)}
                    className="flex items-center gap-1 text-[11px] bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded-lg transition ml-1"
                    title="点击复制好友码"
                  >
                    <span>🆔 {persona.friendCode}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex px-4 pb-2 gap-1 overflow-x-auto">
          {[
            { key: 'info', label: '主页', icon: '🏠' },
            { key: 'guardians', label: '守护榜', badge: persona.totalGuardianAmount, icon: '🛡️' },
            { key: 'relationships', label: '亲密关系', badge: persona.relationships?.length, icon: '💕' },
            { key: 'posts', label: '动态', badge: persona.postsCount, icon: '📝' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as typeof activeTab)}
              className={`flex items-center gap-1 px-4 py-2 rounded-t-xl text-sm font-medium transition ${
                activeTab === tab.key ? 'bg-white text-sky-600 shadow-sm' : 'text-white hover:bg-white/10'
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.badge ? <span className="ml-1 text-xs">({tab.badge})</span> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 max-w-4xl mx-auto">
        {activeTab === 'info' && (
          <div className="space-y-4">
            <PersonaEquipments persona={persona} isOwner={isCurrentUserPersona} onUpdate={loadPersona} />

            {/* 关于我 / 背景设定 */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow p-5 border border-slate-100 dark:border-slate-700/60">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                  <span>📖</span> 背景设定
                </h3>
                {isCurrentUserPersona && !isEditingBio && (
                  <button
                    onClick={() => {
                      setEditBio(persona.description || '');
                      setIsEditingBio(true);
                    }}
                    className="text-sm text-sky-600 hover:text-sky-700 transition font-medium"
                  >
                    编辑简介
                  </button>
                )}
              </div>

              {isEditingBio ? (
                <div>
                  <textarea
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    rows={4}
                    className="w-full p-3 bg-slate-50 dark:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:text-white resize-none"
                    placeholder="介绍一下这个角色..."
                    maxLength={600}
                  />
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={handleSaveBio}
                      disabled={savingBio}
                      className="min-h-[40px] px-4 py-2 bg-gradient-to-r from-sky-500 to-cyan-600 text-white rounded-xl text-sm font-medium hover:from-sky-600 hover:to-cyan-700 transition disabled:opacity-50"
                    >
                      {savingBio ? '保存中...' : '保存'}
                    </button>
                    <button
                      onClick={() => setIsEditingBio(false)}
                      className="min-h-[40px] px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-sm hover:bg-slate-300 dark:hover:bg-slate-600 transition"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed text-sm">
                  {persona.description || '这个角色还没有填写背景设定...'}
                </p>
              )}
            </div>

            {/* 性格与说话风格配置卡片 */}
            {(hasStyleContent || isCurrentUserPersona) && (
              <div className="bg-white dark:bg-slate-800 rounded-2xl shadow p-5 border border-slate-100 dark:border-slate-700/60">
                <div className="flex justify-between items-center mb-3 gap-2">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <span>🎭</span> 性格与说话风格
                  </h3>
                  {isCurrentUserPersona && !isEditingStyle && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditStyle({
                          occupation: styleCfg.occupation || '',
                          personality: styleCfg.personality || '',
                          speakingTone: styleCfg.speakingTone || '',
                          pacing: styleCfg.pacing || '',
                          replyLength: styleCfg.replyLength || 'medium',
                          sampleLine: styleCfg.sampleLine || '',
                        });
                        setIsEditingStyle(true);
                      }}
                      className="text-sm text-sky-600 hover:text-sky-700 transition font-medium"
                    >
                      编辑风格
                    </button>
                  )}
                </div>

                {isEditingStyle ? (
                  <div className="space-y-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleAiAssistStyle()}
                        disabled={styleAiLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-700/60 hover:bg-sky-100 transition disabled:opacity-50"
                      >
                        {styleAiLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>{styleAiLoading ? '生成中...' : 'AI 辅助润色风格'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={editStyle.occupation || ''}
                        onChange={(e) => setEditStyle((p) => ({ ...p, occupation: e.target.value }))}
                        placeholder="职业 / 身份定位"
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700 text-base sm:text-xs dark:text-white"
                      />
                      <input
                        type="text"
                        value={editStyle.personality || ''}
                        onChange={(e) => setEditStyle((p) => ({ ...p, personality: e.target.value }))}
                        placeholder="性格特征"
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700 text-base sm:text-xs dark:text-white"
                      />
                      <input
                        type="text"
                        value={editStyle.speakingTone || ''}
                        onChange={(e) => setEditStyle((p) => ({ ...p, speakingTone: e.target.value }))}
                        placeholder="说话语气 / 称谓习惯"
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700 text-base sm:text-xs dark:text-white"
                      />
                      <input
                        type="text"
                        value={editStyle.pacing || ''}
                        onChange={(e) => setEditStyle((p) => ({ ...p, pacing: e.target.value }))}
                        placeholder="句式节奏 / 表达习惯"
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700 text-base sm:text-xs dark:text-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={editStyle.sampleLine || ''}
                      onChange={(e) => setEditStyle((p) => ({ ...p, sampleLine: e.target.value }))}
                      placeholder="口吻参考备注（可选）"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700 text-base sm:text-xs dark:text-white"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleSaveStyle}
                        disabled={savingStyle}
                        className="min-h-[40px] px-4 py-2 bg-gradient-to-r from-sky-500 to-cyan-600 text-white rounded-xl text-xs font-semibold hover:opacity-95 transition disabled:opacity-50"
                      >
                        {savingStyle ? '保存中...' : '保存风格'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingStyle(false)}
                        className="min-h-[40px] px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : hasStyleContent ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {styleCfg.occupation && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-700/40">
                        <div className="text-slate-400 mb-1">职业定位</div>
                        <div className="text-slate-700 dark:text-slate-200 font-medium">{styleCfg.occupation}</div>
                      </div>
                    )}
                    {styleCfg.personality && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-700/40">
                        <div className="text-slate-400 mb-1">性格特征</div>
                        <div className="text-slate-700 dark:text-slate-200 font-medium">{styleCfg.personality}</div>
                      </div>
                    )}
                    {styleCfg.speakingTone && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-700/40">
                        <div className="text-slate-400 mb-1">说话语气</div>
                        <div className="text-slate-700 dark:text-slate-200 font-medium">{styleCfg.speakingTone}</div>
                      </div>
                    )}
                    {styleCfg.pacing && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-700/40">
                        <div className="text-slate-400 mb-1">表达节奏</div>
                        <div className="text-slate-700 dark:text-slate-200 font-medium">{styleCfg.pacing}</div>
                      </div>
                    )}
                    {styleCfg.sampleLine && (
                      <div className="sm:col-span-2 p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/40">
                        <div className="text-sky-600 dark:text-sky-400 mb-1">口吻备注</div>
                        <div className="text-slate-700 dark:text-slate-200">{styleCfg.sampleLine}</div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">尚未配置说话风格，点击右上角可编辑或使用 AI 辅助生成。</p>
                )}
              </div>
            )}

            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow p-5 border border-slate-100 dark:border-slate-700/60">
              <h3 className="font-semibold text-slate-800 dark:text-slate-200 mb-3 flex items-center gap-2">
                <span>📊</span> 角色信息
              </h3>
              <div className="space-y-3 text-sm">
                {persona.friendCode && (
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400">好友码</span>
                    <span
                      onClick={() => handleCopyFriendCode(persona.friendCode!)}
                      className="text-slate-700 dark:text-slate-300 font-mono font-semibold bg-slate-100 dark:bg-slate-700/50 px-2 py-0.5 rounded-lg cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                      title="点击复制好友码"
                    >
                      {persona.friendCode}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400">个性签名</span>
                  <span className="text-slate-700 dark:text-slate-300 text-right max-w-[70%] truncate font-medium">
                    {persona.signature || '暂无个性签名'}
                  </span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400">创建时间</span>
                  <span className="text-slate-700 dark:text-slate-300">{new Date(persona.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-700">
                  <span className="text-slate-500 dark:text-slate-400">浏览次数</span>
                  <span className="text-slate-700 dark:text-slate-300">{persona.viewCount || 0}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 dark:text-slate-400">使用次数</span>
                  <span className="text-slate-700 dark:text-slate-300">{persona.usageCount || 0}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <motion.button
                onClick={() => setShowCardPreview(true)}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="min-h-[44px] bg-gradient-to-r from-sky-500 to-indigo-500 text-white py-3 rounded-xl font-medium shadow-md flex items-center justify-center gap-2"
              >
                生成角色卡
              </motion.button>

              <motion.button
                onClick={handleStartChat}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-600 text-white py-3 rounded-xl font-medium shadow-md flex items-center justify-center gap-2"
              >
                {persona.category === 'ai' || !isCurrentUserPersona ? '发起私聊' : 'AI 灵感对话'}
              </motion.button>

              {!isCurrentUserPersona && persona.category !== 'ai' && (
                <motion.button
                  type="button"
                  disabled={friendBusy}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={async () => {
                    if (friendBusy) return;
                    setFriendBusy(true);
                    try {
                      if (relationship.status === 'friend') {
                        await removeFriend(persona._id, relationship.matchedMyPersonaId);
                      } else if (relationship.status === 'received' && relationship.incomingRequestId) {
                        await acceptRequest(relationship.incomingRequestId);
                      } else if (relationship.status === 'sent' && relationship.outgoingRequestId) {
                        await cancelRequest(relationship.outgoingRequestId);
                      } else {
                        const myName =
                          currentPersona?.displayName || currentPersona?.name || '旅人';
                        await sendRequest(
                          persona._id,
                          `你好，我是 ${myName}，想和你成为好友`
                        );
                      }
                      const nextRel = await getRelationshipWithPersona(persona._id);
                      setRelationship(nextRel);
                    } finally {
                      setFriendBusy(false);
                    }
                  }}
                  className={`sm:col-span-2 min-h-[44px] py-3 rounded-xl font-semibold shadow-sm flex items-center justify-center gap-2 transition disabled:opacity-60 ${
                    relationship.status === 'friend'
                      ? 'bg-slate-100 dark:bg-slate-700/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 border border-slate-200 dark:border-slate-600'
                      : relationship.status === 'received'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white'
                      : relationship.status === 'sent'
                      ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40'
                      : 'bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/40 hover:bg-sky-100'
                  }`}
                >
                  {friendBusy
                    ? '处理中...'
                    : relationship.status === 'friend'
                    ? '已是好友 · 解除好友关系'
                    : relationship.status === 'received'
                    ? '同意对方的好友申请'
                    : relationship.status === 'sent'
                    ? '已发送好友申请（点击撤回）'
                    : '发送好友申请'}
                </motion.button>
              )}

              {!isCurrentUserPersona &&
                persona.category === 'public' &&
                persona.status === 'approved' && (
                  <motion.button
                    type="button"
                    onClick={handleAdoptTemplate}
                    disabled={adoptingTemplate}
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.99 }}
                    className="sm:col-span-2 min-h-[44px] bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-semibold shadow-md flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {adoptingTemplate ? '正在领号...' : '领用同款公开角色（自动分配 #序号）'}
                  </motion.button>
                )}
            </div>
          </div>
        )}

        {activeTab === 'guardians' && (
          <PersonaGuardianList
            personaId={persona._id}
            guardians={persona.guardians || []}
            totalAmount={persona.totalGuardianAmount || 0}
            isOwner={isCurrentUserPersona}
            onUpdate={loadPersona}
          />
        )}

        {activeTab === 'relationships' && (
          <PersonaRelationships
            personaId={persona._id}
            relationships={persona.relationships || []}
            isOwner={isCurrentUserPersona}
            onUpdate={loadPersona}
          />
        )}

        {activeTab === 'posts' && (
          <PersonaPosts personaId={persona._id} isOwner={isCurrentUserPersona} />
        )}
      </div>

      <AnimatePresence>
        {showAvatarUpload && (
          <AvatarUpload
            currentAvatar={persona.avatar}
            onUpload={handleAvatarUpload}
            onClose={() => setShowAvatarUpload(false)}
            title={`更换 ${persona.name} 的头像`}
            type="persona"
            personaId={persona._id}
            draftScope={`persona_detail:${persona._id}`}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCardPreview && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowCardPreview(false)}
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="bg-white dark:bg-slate-800 rounded-2xl overflow-hidden shadow-2xl max-w-xl w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b dark:border-slate-700">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">
                  角色卡 · {persona.displayName || persona.name}
                </h3>
                <button onClick={() => setShowCardPreview(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" aria-label="关闭">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 bg-gradient-to-br from-sky-50 via-white to-cyan-50 dark:from-slate-800 dark:to-slate-900 flex flex-col items-center text-center space-y-3">
                <AvatarFrame avatarUrl={persona.avatar || DEFAULT_AVATAR_URL} frameName={frameName} size="xl" />
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  <h4 className="text-xl font-bold text-slate-800 dark:text-white">
                    {persona.displayName || persona.name}
                  </h4>
                  <RoleIdentityBadges
                    category={persona.category}
                    roleMode={persona.roleMode}
                    aiOrigin={persona.aiOrigin}
                    instanceNumber={persona.instanceNumber}
                    sameNameNumber={persona.sameNameNumber}
                  />
                </div>
                {persona.signature && (
                  <p className="text-sm text-slate-500 dark:text-slate-400 italic">“ {persona.signature} ”</p>
                )}
                {persona.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md leading-relaxed">
                    {persona.description}
                  </p>
                )}
              </div>
              <div className="p-4 flex gap-2 border-t dark:border-slate-700">
                <button
                  onClick={() => setShowCardPreview(false)}
                  className="flex-1 min-h-[44px] py-2 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition text-slate-700 dark:text-slate-300"
                >
                  关闭
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAIChat && <AIChat persona={persona} onClose={() => setShowAIChat(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {showSettingsModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowSettingsModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white dark:bg-slate-800 rounded-2xl overflow-hidden shadow-2xl max-w-md w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b dark:border-slate-700">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-lg">
                  ⚙️ 角色主页设置
                </h3>
                <button onClick={() => setShowSettingsModal(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" aria-label="关闭">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-col items-center pb-4 border-b border-slate-100 dark:border-slate-700">
                  <AvatarFrame avatarUrl={persona.avatar || DEFAULT_AVATAR_URL} frameName={frameName} size="lg" />
                  <button
                    onClick={() => {
                      setShowSettingsModal(false);
                      setShowAvatarUpload(true);
                    }}
                    className="mt-3 text-xs text-sky-600 hover:text-sky-700 font-medium bg-sky-50 dark:bg-sky-900/20 px-3 py-1.5 rounded-lg transition"
                  >
                    更换头像 / 头像框
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">角色昵称（不可修改）</label>
                  <input
                    type="text"
                    value={editDisplayName}
                    disabled
                    className="w-full min-h-[42px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed select-none"
                    placeholder="角色昵称"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">个性签名</label>
                  <textarea
                    value={editSignature}
                    onChange={(e) => setEditSignature(e.target.value)}
                    rows={3}
                    className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-base sm:text-sm dark:text-white resize-none"
                    placeholder="设置个性签名..."
                    maxLength={100}
                  />
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-t dark:border-slate-700 flex gap-2">
                <button
                  onClick={() => setShowSettingsModal(false)}
                  className="flex-1 min-h-[44px] py-2 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition text-slate-700 dark:text-slate-300 text-sm font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings || !editDisplayName.trim()}
                  className="flex-1 min-h-[44px] py-2 bg-gradient-to-r from-sky-500 to-cyan-600 text-white rounded-xl text-center font-medium hover:shadow-lg transition disabled:opacity-50 text-sm"
                >
                  {savingSettings ? '保存中...' : '保存设置'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        targetType="persona"
        targetId={personaId!}
        targetName={persona?.displayName || persona?.name || '未知角色'}
      />
    </div>
  );
};

export default PersonaDetail;
