import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ReportModal } from '../common/ReportModal';
import { auth } from '../../firebase/config';
import { personaApi, type Persona } from '../../services/api';
import { roomApi } from '../../services/api';
import toast from 'react-hot-toast';
import AvatarUpload from '../common/AvatarUpload';
import AvatarFrame from '../common/AvatarFrame';
import PersonaGuardianList from './PersonaGuardianList';
import PersonaRelationships from './PersonaRelationships';
import PersonaPosts from './PersonaPosts';
import PersonaEquipments from './PersonaEquipments';
import AIChat from '../chat/AIChat';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import { CoupleNestModal } from '../wedding/CoupleNestModal';
import { ProposalModal } from '../wedding/ProposalModal';
import { weddingApi } from '../../services/weddingApi';
import { useI18n } from '../../i18n/I18nContext';

const API_BASE = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_BASE || '/api';

// 辅助函数：从 URL 中提取头像框文件名
const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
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
  const { t, language } = useI18n();
  
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [editBio, setEditBio] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  // 角色设置相关状态
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCoupleNestModal, setShowCoupleNestModal] = useState(false);
  const [showProposalModal, setShowProposalModal] = useState(false);
  const [hasBoundCp, setHasBoundCp] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editSignature, setEditSignature] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const handleSaveSettings = async () => {
    if (!persona) return;
    setSavingSettings(true);
    try {
      const res = await personaApi.updateSettings(persona._id, {
        displayName: editDisplayName,
        signature: editSignature
      });
      if (res.success || (res as any).persona) {
        setPersona(prev => prev ? { 
          ...prev, 
          displayName: editDisplayName, 
          signature: editSignature 
        } : null);
        setShowSettingsModal(false);
        toast.success('角色设置更新成功');
      } else {
        toast.error(res.message || '更新失败');
      }
    } catch (error) {
      console.error('更新角色设置失败:', error);
      toast.error('保存失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopyFriendCode = (code: string) => {
    if (!navigator.clipboard) {
      // 备用方案
      const textArea = document.createElement("textarea");
      textArea.value = code;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
      toast.success('好友码已复制');
      return;
    }
    navigator.clipboard.writeText(code);
    toast.success('好友码已复制到剪贴板');
  };

  useEffect(() => {
    if (personaId) loadPersona();
    loadAvailablePersonas();
  }, [personaId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (switchPanelRef.current && !switchPanelRef.current.contains(e.target as Node)) {
        setShowSwitchPanel(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadPersona = async () => {
    try {
      setLoading(true);
      const data = await personaApi.getPersonaDetail(personaId!);
      setPersona(data);
      
      let currentUserId = '';
      const token = localStorage.getItem('token');
      if (token) {
        const userRes = await fetch(`${API_BASE}/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (userRes.ok) {
          const currentUser = await userRes.json();
          currentUserId = currentUser?._id || '';
          const isOwner = currentUser && data.userId === currentUser._id;
          setIsCurrentUserPersona(isOwner);
        } else {
          setIsCurrentUserPersona(false);
        }
      } else {
        setIsCurrentUserPersona(false);
      }

      // 校验当前角色/用户是否具有已绑定的 CP 关系 (coupleSpace)
      let bound = Boolean(
        (data as any).coupleSpace ||
        (data as any).cpInfo ||
        (data as any).partnerPersonaId ||
        (data as any).spouse
      );
      try {
        const wData = await weddingApi.getWeddingDetail('latest');
        if (wData && (wData.status === 'completed' || wData.status === 'in_progress')) {
          if (wData.groomPersonaId?._id === data._id || 
              wData.bridePersonaId?._id === data._id || 
              wData.groomUserId === currentUserId || 
              wData.brideUserId === currentUserId) {
            bound = true;
          }
        }
      } catch (err) {
        // ignore
      }
      setHasBoundCp(bound);
    } catch (error) {
      toast.error('角色不存在或已被删除');
      navigate('/persona');
    } finally {
      setLoading(false);
    }
  };

  const loadAvailablePersonas = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/persona/my`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAvailablePersonas(data.filter((p: Persona) => p.status === 'approved'));
      }
    } catch (error) {
      console.error('加载角色列表失败:', error);
    }
  };

  const handleQuickSwitch = async (selectedPersona: Persona) => {
    try {
      await roomApi.setActivePersona(selectedPersona._id);
      localStorage.setItem('lastUsedPersonaId', selectedPersona._id);
      toast.success(`已切换至 ${selectedPersona.displayName || selectedPersona.name}`);
      navigate(`/persona/${selectedPersona._id}`);
      window.location.reload();
    } catch (error) {
      toast.error('切换失败');
    }
  };

  const handleAvatarUpload = async (url: string) => {
    setPersona(prev => prev ? { ...prev, avatar: url } : null);
    toast.success('头像更新成功');
  };

  const handleSaveBio = async () => {
    if (!persona) return;
    setSavingBio(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/persona/${persona._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ description: editBio })
      });
      
      if (response.ok) {
        setPersona(prev => prev ? { ...prev, description: editBio } : prev);
        setIsEditingBio(false);
        toast.success('简介已更新');
      } else {
        toast.error('保存失败');
      }
    } catch (error) {
      console.error('保存简介失败:', error);
      toast.error('保存失败');
    } finally {
      setSavingBio(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-gray-400 dark:text-gray-500">加载中...</div>
      </div>
    );
  }

  if (!persona) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-gray-400 dark:text-gray-500">角色不存在</div>
      </div>
    );
  }

  // 获取头像框文件名
  const frameName = getFrameNameFromUrl(persona.equipped?.avatarFrame || persona.equipped?.avatarFrameUrl);

  const ocTagText = language === 'en-US' ? 'OC' : language === 'zh-TW' ? '原創' : '原创';

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
      {/* 头部渐变区 */}
      <div className="bg-gradient-to-r from-blue-600 to-cyan-600 text-white">
        <div className="px-4 py-3 flex items-center">
          <button onClick={() => navigate(-1)} className="mr-3 p-1.5 hover:bg-white/20 rounded-full transition">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-semibold flex-1">角色主页</h1>
          
          <div className="flex items-center gap-1">
            {isCurrentUserPersona && (
              <>
                <button 
                  onClick={() => {
                    setEditDisplayName(persona.displayName || persona.name);
                    setEditSignature(persona.signature || '');
                    setShowSettingsModal(true);
                  }} 
                  className="p-1.5 hover:bg-white/20 rounded-full transition" 
                  title="角色设置"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
                <button 
                  onClick={() => setShowAvatarUpload(true)} 
                  className="p-1.5 hover:bg-white/20 rounded-full transition" 
                  title="更换头像"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              </>
            )}
            
            <button onClick={() => setShowAIChat(true)} className="p-1.5 hover:bg-white/20 rounded-full transition" title="AI 对话">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </button>
            
            <button onClick={() => setShowCardPreview(true)} className="p-1.5 hover:bg-white/20 rounded-full transition" title="生成角色卡">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </button>
            
            {!isCurrentUserPersona && (
              <button 
                onClick={() => setShowReportModal(true)} 
                className="p-1.5 hover:bg-red-500/30 text-red-200 hover:text-white rounded-full transition" 
                title="举报该角色"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* 头像区域 - 使用新版 AvatarFrame */}
        <div className="mx-4 mb-6 p-6 bg-white/10 rounded-2xl backdrop-blur-sm border border-white/20">
          <div className="flex items-center gap-5">
            <AvatarFrame
              avatarUrl={persona.avatar || `https://ui-avatars.com/api/?name=${persona.name}&background=3b82f6&color=fff&size=128`}
              frameName={frameName}
              size="xl"
              className="persona-detail"
            />
            
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2 shrink-0">
                  <span>{persona.displayName || persona.name}</span>
                  {persona.roleMode === 'oc' && (
                    <span className="text-xs bg-gradient-to-r from-orange-500 to-amber-500 text-white font-extrabold px-2 py-0.5 rounded-full shadow-sm flex items-center gap-1 border border-orange-200/40">
                      <span>✨</span>
                      <span>{ocTagText}</span>
                    </span>
                  )}
                </h2>
                {persona.sameNameNumber && <span className="text-xs bg-white/20 px-2 py-0.5 rounded-full shrink-0">同名 #{persona.sameNameNumber}</span>}
                
                {/* 参照需求：情侣小窝与求婚按钮校验 */}
                {isCurrentUserPersona ? (
                  hasBoundCp && (
                    <button
                      onClick={() => setShowCoupleNestModal(true)}
                      className="ml-auto text-xs bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:opacity-90 text-white font-extrabold px-3 py-1.5 rounded-full transition-all shadow-md shadow-pink-500/20 flex items-center gap-1 active:scale-95 border border-pink-200/40 whitespace-nowrap shrink-0 cursor-pointer"
                      id="couple-nest-profile-btn"
                    >
                      <span>💕</span>
                      <span>{t('wedding.coupleNestTitle', '情侣小窝')}</span>
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => {
                      if (hasBoundCp) {
                        setShowCoupleNestModal(true);
                      } else {
                        setShowProposalModal(true);
                      }
                    }}
                    className="ml-auto text-xs bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:opacity-90 text-white font-extrabold px-3 py-1.5 rounded-full transition-all shadow-md shadow-pink-500/20 flex items-center gap-1 active:scale-95 border border-pink-200/40 whitespace-nowrap shrink-0 cursor-pointer"
                    id="couple-nest-profile-btn"
                  >
                    <span>{hasBoundCp ? '💕' : '💍'}</span>
                    <span>{hasBoundCp ? t('wedding.coupleNestTitle', '情侣小窝') : t('wedding.proposalTitle', '向对方求婚')}</span>
                  </button>
                )}
                
                {isCurrentUserPersona && (
                  <button
                    onClick={() => {
                      setEditDisplayName(persona.displayName || persona.name);
                      setEditSignature(persona.signature || '');
                      setShowSettingsModal(true);
                    }}
                    className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded-full transition flex items-center gap-1"
                    title="设置角色主页"
                  >
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    <span>设置</span>
                  </button>
                )}

                {isCurrentUserPersona && availablePersonas.length > 1 && (
                  <div className="relative" ref={switchPanelRef}>
                    <button
                      onClick={() => setShowSwitchPanel(!showSwitchPanel)}
                      className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded-full transition flex items-center gap-1"
                      title="切换角色 (Tab)"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                      </svg>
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

              {/* Signature quote banner */}
              <p className="text-sm text-white/90 italic mt-1.5 line-clamp-1 opacity-90 font-medium">
                {persona.signature ? `“ ${persona.signature} ”` : '这家伙很懒，还没有设置个性签名...'}
              </p>

              <div className="flex flex-wrap gap-1 items-center mt-2.5">
                {persona.tags?.slice(0, 5).map((tag, i) => (
                  <span key={i} className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full">#{tag}</span>
                ))}
                
                {persona.friendCode && (
                  <div 
                    onClick={() => handleCopyFriendCode(persona.friendCode!)}
                    className="flex items-center gap-1 text-[10px] bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded-full cursor-pointer select-none transition ml-1"
                    title="点击复制好友码"
                  >
                    <span>🆔 {persona.friendCode}</span>
                    <svg className="w-2.5 h-2.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                    </svg>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Tab 导航 */}
        <div className="flex px-4 pb-2 gap-1 overflow-x-auto">
          {[
            { key: 'info', label: '主页', icon: '🏠' },
            { key: 'guardians', label: '守护榜', badge: persona.totalGuardianAmount, icon: '🛡️' },
            { key: 'relationships', label: '亲密关系', badge: persona.relationships?.length, icon: '💕' },
            { key: 'posts', label: '动态', badge: persona.postsCount, icon: '📝' },
          ].map(tab => (
            <button key={tab.key} onClick={() => setActiveTab(tab.key as any)}
              className={`flex items-center gap-1 px-4 py-2 rounded-t-lg text-sm font-medium transition ${
                activeTab === tab.key ? 'bg-white text-blue-600 shadow-sm' : 'text-white hover:bg-white/10'
              }`}>
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.badge ? <span className="ml-1 text-xs">({tab.badge})</span> : null}
            </button>
          ))}
        </div>
      </div>

      {/* 内容区 */}
      <div className="p-4">
        {activeTab === 'info' && (
          <div className="space-y-4">
            <PersonaEquipments persona={persona} isOwner={isCurrentUserPersona} onUpdate={loadPersona} />
            
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                  <span>📖</span> 关于我
                </h3>
                {isCurrentUserPersona && !isEditingBio && (
                  <button
                    onClick={() => {
                      setEditBio(persona.description || '');
                      setIsEditingBio(true);
                    }}
                    className="text-sm text-blue-500 hover:text-blue-600 transition"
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
                    className="w-full p-3 bg-gray-100 dark:bg-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white resize-none"
                    placeholder="介绍一下这个角色..."
                    maxLength={500}
                  />
                  <div className="flex gap-2 mt-3">
                    <button
                      onClick={handleSaveBio}
                      disabled={savingBio}
                      className="px-4 py-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white rounded-lg text-sm font-medium hover:from-blue-600 hover:to-cyan-700 transition disabled:opacity-50"
                    >
                      {savingBio ? '保存中...' : '保存'}
                    </button>
                    <button
                      onClick={() => setIsEditingBio(false)}
                      className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg text-sm hover:bg-gray-300 dark:hover:bg-gray-600 transition"
                    >
                      取消
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 mt-2">最多500个字符</p>
                </div>
              ) : (
                <p className="text-gray-600 dark:text-gray-400 whitespace-pre-wrap leading-relaxed">
                  {persona.description || '这个角色还没有介绍...'}
                </p>
              )}
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
              <h3 className="font-semibold text-gray-800 dark:text-gray-200 mb-3 flex items-center gap-2">
                <span>📊</span> 角色信息
              </h3>
              <div className="space-y-3 text-sm">
                {persona.friendCode && (
                  <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">好友码</span>
                    <span 
                      onClick={() => handleCopyFriendCode(persona.friendCode!)}
                      className="text-gray-700 dark:text-gray-300 font-mono font-semibold bg-gray-100 dark:bg-gray-700/50 px-2 py-0.5 rounded cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center gap-1 transition"
                      title="点击复制好友码"
                    >
                      {persona.friendCode}
                      <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                      </svg>
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">个性签名</span>
                  <span className="text-gray-700 dark:text-gray-300 text-right max-w-[70%] truncate font-medium" title={persona.signature || '暂无签名'}>
                    {persona.signature || '暂无个性签名'}
                  </span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">创建时间</span>
                  <span className="text-gray-700 dark:text-gray-300">{new Date(persona.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">最后活跃时间</span>
                  <span className="text-gray-700 dark:text-gray-300">
                    {persona.lastUsedAt ? new Date(persona.lastUsedAt).toLocaleString() : new Date(persona.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">浏览次数</span>
                  <span className="text-gray-700 dark:text-gray-300">{persona.viewCount || 0}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">获得点赞</span>
                  <span className="text-gray-700 dark:text-gray-300">{persona.likeCount || 0}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">使用次数</span>
                  <span className="text-gray-700 dark:text-gray-300">{persona.usageCount || 0}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <motion.button
                onClick={() => setShowCardPreview(true)}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="bg-gradient-to-r from-purple-500 to-pink-600 text-white py-3 rounded-xl font-medium shadow-md flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                生成角色卡
              </motion.button>
              
              <motion.button
                onClick={() => setShowAIChat(true)}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white py-3 rounded-xl font-medium shadow-md flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                AI 对话
              </motion.button>
            </div>
          </div>
        )}

        {activeTab === 'guardians' && (
          <PersonaGuardianList personaId={persona._id} guardians={persona.guardians || []} totalAmount={persona.totalGuardianAmount || 0} isOwner={isCurrentUserPersona} onUpdate={loadPersona} />
        )}

        {activeTab === 'relationships' && (
          <PersonaRelationships personaId={persona._id} relationships={persona.relationships || []} isOwner={isCurrentUserPersona} onUpdate={loadPersona} />
        )}

        {activeTab === 'posts' && (
          <PersonaPosts personaId={persona._id} isOwner={isCurrentUserPersona} />
        )}
      </div>

      {/* 头像上传弹窗 */}
      <AnimatePresence>
        {showAvatarUpload && (
          <AvatarUpload
            currentAvatar={persona.avatar}
            onUpload={handleAvatarUpload}
            onClose={() => setShowAvatarUpload(false)}
            title={`更换 ${persona.name} 的头像`}
            type="persona"
            personaId={persona._id}
          />
        )}
      </AnimatePresence>

      {/* 角色卡预览弹窗 */}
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
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.8 }}
              className="bg-white dark:bg-gray-800 rounded-2xl overflow-hidden shadow-2xl max-w-xl w-full"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b dark:border-gray-700">
                <h3 className="font-semibold text-gray-800 dark:text-gray-200">角色卡 · {persona.displayName || persona.name}</h3>
                <button onClick={() => setShowCardPreview(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">✕</button>
              </div>
              <div className="p-0">
                <img 
                  src={`${API_BASE}/api/persona/${persona._id}/card`}
                  alt="角色卡"
                  className="w-full"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${persona.name}&background=3b82f6&color=fff&size=600`;
                  }}
                />
              </div>
              <div className="p-4 flex gap-2">
                <button onClick={() => setShowCardPreview(false)} className="flex-1 py-2 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition text-gray-700 dark:text-gray-300">关闭</button>
                <a 
                  href={`${API_BASE}/api/persona/${persona._id}/card`}
                  download={`${persona.name}_角色卡.png`}
                  className="flex-1 py-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white rounded-xl text-center font-medium hover:shadow-lg transition"
                >
                  下载角色卡
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI 对话弹窗 */}
      <AnimatePresence>
        {showAIChat && (
          <AIChat persona={persona} onClose={() => setShowAIChat(false)} />
        )}
      </AnimatePresence>

      {/* 角色主页设置弹窗 */}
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
              className="bg-white dark:bg-gray-800 rounded-2xl overflow-hidden shadow-2xl max-w-md w-full"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b dark:border-gray-700">
                <h3 className="font-semibold text-gray-800 dark:text-gray-200 text-lg flex items-center gap-2">
                  <span>⚙️</span> 角色主页设置
                </h3>
                <button onClick={() => setShowSettingsModal(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">✕</button>
              </div>

              <div className="p-5 space-y-4">
                {/* 头像与头像框设置入口 */}
                <div className="flex flex-col items-center pb-4 border-b border-gray-100 dark:border-gray-700">
                  <AvatarFrame
                    avatarUrl={persona.avatar || `https://ui-avatars.com/api/?name=${persona.name}&background=3b82f6&color=fff&size=128`}
                    frameName={frameName}
                    size="lg"
                  />
                  <button
                    onClick={() => {
                      setShowSettingsModal(false);
                      setShowAvatarUpload(true);
                    }}
                    className="mt-3 text-xs text-blue-500 hover:text-blue-600 font-medium flex items-center gap-1 bg-blue-50 dark:bg-blue-900/20 px-3 py-1.5 rounded-full transition"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    <span>更换头像 / 更换头像框</span>
                  </button>
                </div>

                {/* 角色昵称 */}
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">角色昵称</label>
                  <input
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2 bg-gray-50 dark:bg-gray-750 border border-gray-200 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                    placeholder="输入角色昵称"
                    maxLength={30}
                  />
                </div>

                {/* 个性签名 */}
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">个性签名</label>
                  <textarea
                    value={editSignature}
                    onChange={(e) => setEditSignature(e.target.value)}
                    rows={3}
                    className="w-full px-3.5 py-2 bg-gray-50 dark:bg-gray-750 border border-gray-200 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white resize-none"
                    placeholder="设置独特的个性签名吧..."
                    maxLength={100}
                  />
                  <div className="flex justify-between items-center mt-1 text-[10px] text-gray-400">
                    <span>显示在角色主页与好友搜索列表中</span>
                    <span>{editSignature.length}/100</span>
                  </div>
                </div>

                {/* 系统数据展示 */}
                <div className="bg-gray-50 dark:bg-gray-900/30 rounded-xl p-3 space-y-1.5 text-xs text-gray-500 dark:text-gray-400 border border-gray-100 dark:border-gray-800">
                  <div className="flex justify-between">
                    <span>🆔 我的好友码</span>
                    <span className="font-mono font-bold text-gray-700 dark:text-gray-300">{persona.friendCode || '暂无'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>📅 角色创建时间</span>
                    <span className="text-gray-700 dark:text-gray-300">{new Date(persona.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>⏱️ 最近活跃时间</span>
                    <span className="text-gray-700 dark:text-gray-300">
                      {persona.lastUsedAt ? new Date(persona.lastUsedAt).toLocaleString() : new Date(persona.createdAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-gray-50 dark:bg-gray-900/80 border-t dark:border-gray-700 flex gap-2">
                <button
                  onClick={() => setShowSettingsModal(false)}
                  className="flex-1 py-2 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition text-gray-700 dark:text-gray-300 text-sm font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings || !editDisplayName.trim()}
                  className="flex-1 py-2 bg-gradient-to-r from-blue-500 to-cyan-600 text-white rounded-xl text-center font-medium hover:shadow-lg transition disabled:opacity-50 text-sm"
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

      <CoupleNestModal
        isOpen={showCoupleNestModal}
        onClose={() => setShowCoupleNestModal(false)}
      />

      <ProposalModal
        isOpen={showProposalModal}
        onClose={() => setShowProposalModal(false)}
        targetPersona={persona ? { _id: persona._id, name: persona.name, displayName: persona.displayName, avatar: persona.avatar } : null}
        onSuccess={() => {
          setShowCoupleNestModal(true);
        }}
      />
    </div>
  );
};

export default PersonaDetail;