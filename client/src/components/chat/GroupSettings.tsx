// client/src/components/chat/GroupSettings.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useResponsive } from '../../hooks/useResponsive';
import { useGroupPermission, type GroupMember } from '../../hooks/useGroupPermission';
import { roomApi, uploadApi, type Room } from '../../services/api';
import { mapDbRoom } from '../../services/mappers';
import { supabase } from '../../lib/supabase';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import { dispatchRoomJoinDecisionFcmPush } from '../../services/fcmPushDispatch';
import { type AIPersona } from '../../types/ai';
import { Bot, Plus, Trash2, X, Check, Clock, Camera, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import SmartBackButton from '../common/SmartBackButton';
import AISettings, { AI_SETTINGS_DRAFT_KEY, AI_SETTINGS_CROP_SCOPE } from './AISettings';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import { RoleIdentityBadges, AiRoleBadge, OriginalRoleBadge, PublicNumberBadge } from '../common/RoleBadge';
import BannedWordsPanel from './BannedWordsPanel';
import GroupSensitiveMediaPanel from './GroupSensitiveMediaPanel';
import { mediaCacheService } from '../../services/mediaCacheService';

// 动画变体（修复类型）
const pageVariants = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3 } },
  exit: { opacity: 0, y: -20, transition: { duration: 0.2 } }
};

const cardVariants = {
  hidden: { opacity: 0, y: 30, scale: 0.98 },
  visible: { 
    opacity: 1, 
    y: 0, 
    scale: 1, 
    transition: { duration: 0.4, type: 'spring' as const, stiffness: 100 } 
  },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.2 } }
};

const modalVariants = {
  hidden: { opacity: 0, scale: 0.9, y: 20 },
  visible: { 
    opacity: 1, 
    scale: 1, 
    y: 0, 
    transition: { type: 'spring' as const, damping: 25, stiffness: 300 } 
  },
  exit: { opacity: 0, scale: 0.95, y: 20, transition: { duration: 0.2 } }
};

const GROUP_SETTINGS_DRAFT_PREFIX = 'group_settings_form:';
const GROUP_SETTINGS_CROP_PREFIX = 'group_avatar_crop:';

const GroupSettings = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile } = useResponsive();
  const { isLoading, isOwner, isAdmin, refresh, members, currentPersonaId } = useGroupPermission(roomId);
  const {
    saveDraft,
    getDraft,
    hasCropResult,
    clearDraft,
    startCropJob,
    peekCropResult,
    clearCropResult,
  } = useCropDraft();
  const draftKey = `${GROUP_SETTINGS_DRAFT_PREFIX}${roomId || 'default'}`;
  const cropScope = `${GROUP_SETTINGS_CROP_PREFIX}${roomId || 'default'}`;

  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [activeTab, setActiveTab] = useState<'basic' | 'announcement' | 'members' | 'titles' | 'ai' | 'moderation'>(() => {
    const draft = getDraft<{ isOpen?: boolean; mode?: string }>(AI_SETTINGS_DRAFT_KEY);
    return (draft?.isOpen && draft?.mode === 'create') || hasCropResult(AI_SETTINGS_CROP_SCOPE)
      ? 'ai'
      : 'basic';
  });
  const [selectedMember, setSelectedMember] = useState<GroupMember | null>(null);
  const [showTitleModal, setShowTitleModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [roomAiMembers, setRoomAiMembers] = useState<RoomAiMember[]>([]);
  const [pendingAiMembers, setPendingAiMembers] = useState<RoomAiMember[]>([]);
  const [availableAIs, setAvailableAIs] = useState<AIPersona[]>([]);
  const [aiActionBusyId, setAiActionBusyId] = useState<string | null>(null);
  const [showCreateAiModal, setShowCreateAiModal] = useState<boolean>(() => {
    const draft = getDraft<{ isOpen?: boolean; mode?: string }>(AI_SETTINGS_DRAFT_KEY);
    return Boolean((draft?.isOpen && draft?.mode === 'create') || hasCropResult(AI_SETTINGS_CROP_SCOPE));
  });
  const [formData, setFormData] = useState(() => {
    const draft = getDraft<{
      name?: string;
      description?: string;
      announcement?: string;
      avatar?: string;
      isPublic?: boolean;
      requireApproval?: boolean;
      headerBg?: string;
      accentColor?: string;
      bannedWords?: string[];
      allowSensitiveImages?: boolean;
    }>(draftKey);
    return {
      name: draft?.name || '',
      description: draft?.description || '',
      announcement: draft?.announcement || '',
      avatar: draft?.avatar || '',
      isPublic: draft?.isPublic !== false,
      requireApproval: draft?.requireApproval !== false,
      headerBg: draft?.headerBg || '',
      accentColor: draft?.accentColor || '',
      bannedWords: Array.isArray(draft?.bannedWords) ? draft.bannedWords : [],
      allowSensitiveImages: Boolean(draft?.allowSensitiveImages),
    };
  });

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);
  const processedCropJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!roomId) return;
    let active = true;
    const loadRoom = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('rooms')
          .select('*, room_members(id, user_id, role, status, persona_id, personas:persona_id(id, name, display_name, avatar_url))')
          .eq('id', roomId)
          .maybeSingle();
        if (error) throw error;
        if (!active) return;
        if (data) {
          const mapped = mapDbRoom(data as Record<string, unknown>);
          setRoom(mapped);
          const draft = getDraft<typeof formData>(draftKey);
          setFormData({
            name: draft?.name || mapped.name || '',
            description: draft?.description ?? (mapped.description || ''),
            announcement: draft?.announcement ?? (mapped.announcement || ''),
            avatar: draft?.avatar || mapped.avatar || '',
            isPublic: draft?.isPublic !== undefined ? draft.isPublic : mapped.isPublic !== false,
            requireApproval:
              draft?.requireApproval !== undefined ? draft.requireApproval : mapped.requireApproval !== false,
            headerBg: draft?.headerBg ?? (mapped.headerBg || ''),
            accentColor: draft?.accentColor ?? (mapped.accentColor || ''),
            bannedWords: Array.isArray(draft?.bannedWords)
              ? draft.bannedWords
              : Array.isArray(mapped.bannedWords)
              ? mapped.bannedWords
              : [],
            allowSensitiveImages:
              draft?.allowSensitiveImages !== undefined
                ? Boolean(draft.allowSensitiveImages)
                : Boolean(mapped.allowSensitiveImages),
          });
        }
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '加载群设置失败');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadRoom();
    void Promise.all([
      groupAiService.getRoomAiMembers(roomId),
      groupAiService.getPendingAiMembers(roomId),
      groupAiService.listAiPersonas(),
    ])
      .then(([attached, pendingAis, allAIs]) => {
        if (!active) return;
        setRoomAiMembers(attached);
        setPendingAiMembers(pendingAis);
        setAvailableAIs(allAIs.filter((a) => a.isPublic !== false));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [roomId, draftKey, getDraft]);

  // Apply cropped group avatar safely under StrictMode
  useEffect(() => {
    if (!roomId) return;
    const cropped = peekCropResult(cropScope);
    if (!cropped) return;
    if (processedCropJobIdRef.current === cropped.jobId) return;
    processedCropJobIdRef.current = cropped.jobId;

    const uploadAndApply = async () => {
      if (isMountedRef.current) setUploadingAvatar(true);
      try {
        const { avatar } = await uploadApi.uploadPersonaAvatar(
          'room',
          cropped.blob || cropped.dataUrl
        );
        const res = await roomApi.updateSettings(roomId, { avatar });
        clearCropResult(cropScope, cropped.jobId);
        if (isMountedRef.current) {
          setRoom(res.room);
          setFormData((prev) => {
            const next = { ...prev, avatar };
            saveDraft(draftKey, next);
            return next;
          });
        }
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
        toast.success('群头像已更新');
      } catch (err: unknown) {
        clearCropResult(cropScope, cropped.jobId);
        toast.error(err instanceof Error ? err.message : '群头像上传应用失败，请重试');
      } finally {
        if (isMountedRef.current) setUploadingAvatar(false);
      }
    };
    void uploadAndApply();
  }, [roomId, cropScope, draftKey, peekCropResult, clearCropResult, saveDraft]);

  const handleGroupAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !roomId) return;
    if (avatarInputRef.current) avatarInputRef.current.value = '';

    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('图片大小不能超过 10MB');
      return;
    }

    if (file.type === 'image/gif') {
      setUploadingAvatar(true);
      try {
        const { avatar } = await uploadApi.uploadPersonaAvatar('room', file);
        const res = await roomApi.updateSettings(roomId, { avatar });
        setRoom(res.room);
        setFormData((prev) => {
          const next = { ...prev, avatar };
          saveDraft(draftKey, next);
          return next;
        });
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
        toast.success('动态群头像已更新');
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '群头像上传失败');
      } finally {
        setUploadingAvatar(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const imageSrc = reader.result as string;
      saveDraft(draftKey, formData);
      startCropJob({
        scope: cropScope,
        imageSrc,
        returnTo: `${location.pathname}${location.search}`,
        title: '裁剪群头像',
        defaultPreset: 'avatar',
        aspect: 1,
        cropShape: 'round',
      });
      navigate('/crop');
    };
    reader.readAsDataURL(file);
  };

  const handleAddAiToRoom = async (ai: AIPersona) => {
    if (!roomId) return;
    setAiActionBusyId(ai._id);
    try {
      const added = await groupAiService.addAiToRoom(roomId, ai._id, {
        autoApprove: true,
      });
      setRoomAiMembers((prev) =>
        prev.some((m) => m.aiPersonaId === ai._id) ? prev : [...prev, added]
      );
      setPendingAiMembers((prev) => prev.filter((m) => m.aiPersonaId !== ai._id));
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
      toast.success(`已邀请「${ai.name}」作为普通 AI 成员加入群聊，群内可 @${ai.name} 召唤接戏`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '添加 AI 角色失败');
    } finally {
      setAiActionBusyId(null);
    }
  };

  const handleApprovePendingAi = async (item: RoomAiMember, approve: boolean) => {
    if (!roomId) return;
    setAiActionBusyId(item.aiPersonaId);
    try {
      await groupAiService.approveAiMember(roomId, item.aiPersonaId, approve);
      if (item.addedByUserId) {
        void dispatchRoomJoinDecisionFcmPush({
          roomId,
          applicantUserId: item.addedByUserId,
          approved: approve,
          roomName: room?.name,
          applicantName: item.aiPersona.name,
          isAi: true,
        });
      }
      setPendingAiMembers((prev) => prev.filter((m) => m.aiPersonaId !== item.aiPersonaId));
      if (approve) {
        setRoomAiMembers((prev) =>
          prev.some((m) => m.aiPersonaId === item.aiPersonaId)
            ? prev
            : [...prev, { ...item, status: 'active' }]
        );
      }
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
      toast.success(approve ? `已批准「${item.aiPersona.name}」入群` : `已拒绝「${item.aiPersona.name}」入群`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '处理 AI 入群申请失败');
    } finally {
      setAiActionBusyId(null);
    }
  };

  const handleRemoveAiFromRoom = async (aiPersonaId: string, aiName: string) => {
    if (!roomId) return;
    setAiActionBusyId(aiPersonaId);
    try {
      await groupAiService.removeAiFromRoom(roomId, aiPersonaId);
      setRoomAiMembers((prev) => prev.filter((m) => m.aiPersonaId !== aiPersonaId));
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
      toast.success(`已将「${aiName}」移出群聊`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '移出 AI 角色失败');
    } finally {
      setAiActionBusyId(null);
    }
  };

  const handleSave = async () => {
    if (!roomId || !formData.name.trim()) {
      toast.error('请输入群名称');
      return;
    }
    setSaving(true);
    try {
      const res = await roomApi.updateSettings(roomId, formData);
      setRoom(res.room);
      clearDraft(draftKey);
      toast.success('保存成功');
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSetTitle = async () => {
    if (!selectedMember?._id) return;
    try {
      const { error } = await supabase
        .from('room_members')
        .update({ title: newTitle.trim() })
        .eq('id', selectedMember._id);
      if (error) throw error;
      toast.success('头衔设置成功');
      setShowTitleModal(false);
      setNewTitle('');
      setSelectedMember(null);
      refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '设置头衔失败');
    }
  };

  const handleSetAdmin = async (member: GroupMember, name: string, makeAdmin: boolean) => {
    if (!roomId) return;
    if (makeAdmin && member.personaId?.category === 'ai') {
      toast.error('AI 角色仅可作为普通成员，不能设为群管理员');
      return;
    }
    try {
      const { error } = await supabase
        .from('room_members')
        .update({ role: makeAdmin ? 'admin' : 'member' })
        .eq('id', member._id);
      if (error) throw error;
      toast.success(makeAdmin ? `已将 ${name} 设为管理员` : `已取消 ${name} 的管理员权限`);
      refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '更新权限失败');
    }
  };

  const handleKickMember = async (memberId: string, name: string) => {
    if (!roomId) return;
    try {
      const { error } = await supabase
        .from('room_members')
        .delete()
        .eq('id', memberId);
      if (error) throw error;
      toast.success(`已将 ${name} 移出群聊`);
      refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '移出成员失败');
    }
  };

  const getRoleBadge = (role: string) => {
    if (role === 'owner') return <span className="bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs px-2 py-0.5 rounded-full">👑 群主</span>;
    if (role === 'admin') return <span className="bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs px-2 py-0.5 rounded-full">🛡️ 管理员</span>;
    return <span className="bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 text-xs px-2 py-0.5 rounded-full">成员</span>;
  };

  const getDisplayName = (member: GroupMember) => {
    return member.personaId?.displayName || member.personaId?.name || '未知角色';
  };

  if (isLoading || loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isOwner && !isAdmin) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-8 text-center max-w-sm">
          <div className="text-6xl mb-4">🔒</div>
          <h2 className="text-xl font-semibold mb-2">无权限访问</h2>
          <p className="text-gray-500 mb-4">只有群主或管理员可以访问群管理页面</p>
          <button onClick={() => navigate(`/group/${roomId}`)} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-2 rounded-xl">返回群资料</button>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial="initial"
      animate="animate"
      exit="exit"
      variants={pageVariants}
      className="min-h-[100dvh] bg-gray-50 dark:bg-gray-900"
    >
      {/* 头部 */}
      <div className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white sticky top-0 z-10 shadow-md">
        <div className="px-4 py-3 flex items-center gap-2">
          <SmartBackButton
            fallback={roomId ? `/group/${roomId}` : '/chat'}
            variant="header-light"
            className="!rounded-full"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-xl font-bold flex-1">群管理</h1>
        </div>

        {/* Tab 导航 */}
        <div className="flex px-4 gap-1 overflow-x-auto">
          <button
            onClick={() => setActiveTab('basic')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${activeTab === 'basic' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            ⚙️ 基本设置
          </button>
          <button
            onClick={() => setActiveTab('announcement')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${activeTab === 'announcement' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            📢 群公告
          </button>
          <button
            onClick={() => setActiveTab('members')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition ${activeTab === 'members' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            👥 成员管理
          </button>
          <button
            onClick={() => setActiveTab('titles')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${activeTab === 'titles' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            🏷️ 头衔管理
          </button>
          <button
            onClick={() => setActiveTab('ai')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${activeTab === 'ai' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            🤖 AI 共演 ({roomAiMembers.length})
          </button>
          <button
            onClick={() => setActiveTab('moderation')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${activeTab === 'moderation' ? 'bg-white text-blue-600' : 'text-white hover:bg-white/10'}`}
          >
            🛡️ 敏感词 ({formData.bannedWords.length})
          </button>
        </div>
      </div>

      <div className={`${isMobile ? 'p-3' : 'p-4'} max-w-2xl mx-auto space-y-4`}>
        <AnimatePresence mode="wait">
          {/* 基本设置 */}
          {activeTab === 'basic' && (
            <motion.div
              key="basic"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-4"
            >
              {/* 群头像管理 */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5 flex items-center gap-4">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="relative w-20 h-20 rounded-full overflow-hidden border-2 border-sky-200 dark:border-sky-800 bg-slate-100 dark:bg-slate-700 shrink-0 group cursor-pointer"
                >
                  {uploadingAvatar ? (
                    <div className="w-full h-full flex items-center justify-center bg-black/30">
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    </div>
                  ) : formData.avatar || room?.avatar ? (
                    <>
                      <img
                        src={formData.avatar || room?.avatar}
                        alt={formData.name || '群头像'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                        <Camera className="w-5 h-5 text-white" />
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white text-2xl font-bold">
                      {(formData.name || '?').charAt(0)}
                    </div>
                  )}
                </button>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">群头像</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    支持 JPG、PNG、WebP 裁剪及 GIF 动图，更换后将自动保存应用
                  </p>
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    className="mt-2.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-900/30 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-600 dark:text-sky-300 text-xs font-semibold transition inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{uploadingAvatar ? '正在上传...' : '更换并裁剪群头像'}</span>
                  </button>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    onChange={handleGroupAvatarSelect}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">群名称</label>
                <input 
                  type="text" 
                  value={formData.name} 
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })} 
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none" 
                  maxLength={30} 
                />
              </div>
              
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">群简介</label>
                <textarea 
                  value={formData.description} 
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })} 
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-none" 
                  rows={3} 
                  maxLength={200} 
                  placeholder="介绍一下这个群..." 
                />
              </div>
              
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
                <h3 className="font-medium text-gray-800 dark:text-gray-200 mb-4 font-sans tracking-tight">群组高级定制</h3>
                <div className="space-y-4">
                  {/* 顶部横幅背景 */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">聊天头部背景 (CSS 颜色/渐变或图片 URL)</label>
                    <input 
                      type="text" 
                      value={formData.headerBg} 
                      onChange={(e) => setFormData({ ...formData, headerBg: e.target.value })} 
                      placeholder="例: linear-gradient(135deg, #3B82F6, #1D4ED8) 或图片链接" 
                      className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm" 
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <button type="button" onClick={() => setFormData({ ...formData, headerBg: 'linear-gradient(135deg, #3B82F6, #1D4ED8)' })} className="text-[11px] px-2.5 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded-lg transition shadow-sm">星空蓝</button>
                      <button type="button" onClick={() => setFormData({ ...formData, headerBg: 'linear-gradient(135deg, #EC4899, #8B5CF6)' })} className="text-[11px] px-2.5 py-1 bg-purple-500 hover:bg-purple-600 text-white rounded-lg transition shadow-sm">幻境紫</button>
                      <button type="button" onClick={() => setFormData({ ...formData, headerBg: 'linear-gradient(135deg, #1F2937, #111827)' })} className="text-[11px] px-2.5 py-1 bg-gray-800 hover:bg-gray-900 text-white rounded-lg transition shadow-sm">玄武黑</button>
                      <button type="button" onClick={() => setFormData({ ...formData, headerBg: 'linear-gradient(135deg, #F59E0B, #EF4444)' })} className="text-[11px] px-2.5 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition shadow-sm">晨曦橙</button>
                      <button type="button" onClick={() => setFormData({ ...formData, headerBg: 'linear-gradient(135deg, #10B981, #047857)' })} className="text-[11px] px-2.5 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition shadow-sm">翡翠绿</button>
                    </div>
                  </div>

                  {/* 强调色/辅色 */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">群组主题辅色 (Accent Color)</label>
                    <div className="flex items-center gap-3">
                      <input 
                        type="text" 
                        value={formData.accentColor} 
                        onChange={(e) => setFormData({ ...formData, accentColor: e.target.value })} 
                        placeholder="#3B82F6" 
                        className="w-32 px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm font-mono" 
                      />
                      <div className="flex gap-2">
                        {['#3B82F6', '#EC4899', '#8B5CF6', '#10B981', '#F59E0B'].map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setFormData({ ...formData, accentColor: color })}
                            className={`w-6 h-6 rounded-full border border-white/40 shadow-inner hover:scale-110 active:scale-95 transition-transform`}
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
                <h3 className="font-medium text-gray-800 dark:text-gray-200 mb-4">入群设置</h3>
                <div className="space-y-4">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div><span className="text-gray-700 dark:text-gray-300">公开群组</span><p className="text-xs text-gray-400 mt-0.5">公开后可在搜索中被找到</p></div>
                    <button 
                      onClick={() => setFormData({ ...formData, isPublic: !formData.isPublic })} 
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${formData.isPublic ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${formData.isPublic ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <div><span className="text-gray-700 dark:text-gray-300">需要审核</span><p className="text-xs text-gray-400 mt-0.5">开启后新成员需要管理员审核才能加入</p></div>
                    <button 
                      onClick={() => setFormData({ ...formData, requireApproval: !formData.requireApproval })} 
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${formData.requireApproval ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${formData.requireApproval ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </label>
                </div>
              </div>
              
              <button
                onClick={handleSave} 
                disabled={saving} 
                className="w-full bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-3 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-600 transition disabled:opacity-50 shadow-md"
              >
                {saving ? '保存中...' : '保存设置'}
              </button>
            </motion.div>
          )}

          {/* 群公告 */}
          {activeTab === 'announcement' && (
            <motion.div
              key="announcement"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5"
            >
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">群公告</label>
              <textarea
                value={formData.announcement}
                onChange={(e) => setFormData({ ...formData, announcement: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-none"
                rows={5}
                maxLength={500}
                placeholder="输入群公告...（支持换行，最多500字）"
              />
              <p className="text-xs text-gray-400 mt-2 text-right">{formData.announcement.length}/500</p>
              <button
                onClick={handleSave} 
                disabled={saving} 
                className="mt-4 w-full bg-gradient-to-r from-amber-500 to-orange-500 text-white py-2.5 rounded-xl font-medium hover:from-amber-600 hover:to-orange-600 transition disabled:opacity-50 shadow-md"
              >
                {saving ? '保存中...' : '发布公告'}
              </button>
            </motion.div>
          )}

          {/* 成员管理 */}
          {activeTab === 'members' && (
            <motion.div
              key="members"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="bg-white dark:bg-gray-800 rounded-2xl shadow overflow-hidden"
            >
              <div className="p-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                <h3 className="font-medium text-gray-800 dark:text-gray-200">成员列表 ({members.length})</h3>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-gray-700 max-h-[500px] overflow-y-auto">
                {members.map(member => {
                  const displayName = getDisplayName(member);
                  const isSelf = member.personaId?._id === currentPersonaId;
                  return (
                    <div key={member._id} className="p-4 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-bold">
                        {(displayName || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-gray-800 dark:text-gray-200">{displayName}</span>
                          <RoleIdentityBadges
                            category={member.personaId?.category}
                            roleMode={member.personaId?.roleMode}
                            aiOrigin={member.personaId?.aiOrigin}
                            instanceNumber={member.personaId?.instanceNumber}
                            sameNameNumber={member.personaId?.sameNameNumber}
                          />
                          {getRoleBadge(member.role)}
                          {member.title && <span className="text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded-full">{member.title}</span>}
                          {isSelf && <span className="text-xs text-gray-400">(你)</span>}
                        </div>
                        <p className="text-xs text-gray-400 mt-0.5">{new Date(member.joinedAt).toLocaleDateString()} 加入</p>
                      </div>
                      {isOwner && member.role !== 'owner' && !isSelf && (
                        <div className="flex gap-2">
                          <button onClick={() => handleSetAdmin(member, displayName, member.role !== 'admin')} className="text-xs text-blue-500 hover:text-blue-600">
                            {member.role === 'admin' ? '取消管理' : '设为管理'}
                          </button>
                          <button onClick={() => handleKickMember(member._id, displayName)} className="text-xs text-red-500 hover:text-red-600">踢出</button>
                        </div>
                      )}
                      {isAdmin && !isOwner && member.role !== 'owner' && member.role !== 'admin' && !isSelf && (
                        <button onClick={() => handleKickMember(member._id, displayName)} className="text-xs text-red-500 hover:text-red-600">踢出</button>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* 头衔管理 */}
          {activeTab === 'titles' && (
            <motion.div
              key="titles"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5"
            >
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-medium text-gray-800 dark:text-gray-200">设置成员头衔</h3>
              </div>
              <div className="space-y-3 max-h-[500px] overflow-y-auto">
                {members.filter(m => m.role !== 'owner').map(member => {
                  const displayName = getDisplayName(member);
                  const isSelf = member.personaId?._id === currentPersonaId;
                  return (
                    <div key={member._id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-xl">
                      <div>
                        <span className="font-medium text-gray-800 dark:text-gray-200">{displayName}</span>
                        {member.title && <span className="ml-2 text-xs text-purple-600 dark:text-purple-400">{member.title}</span>}
                        {isSelf && <span className="ml-2 text-xs text-gray-400">(你)</span>}
                      </div>
                      <button
                        onClick={() => { setSelectedMember(member); setNewTitle(member.title || ''); setShowTitleModal(true); }}
                        className="text-sm text-blue-500 hover:text-blue-600"
                      >
                        {member.title ? '修改头衔' : '设置头衔'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
          {/* AI 共演管理 */}
          {activeTab === 'ai' && (
            <motion.div
              key="ai"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-4"
            >
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2">
                      <Bot className="w-4 h-4 text-sky-500" />
                      <span>已进驻本群的 AI 演员 ({roomAiMembers.length})</span>
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      群成员在聊天中 @AI角色名 时，AI 将阅读近期群记录，并区分「角色说 / 本人说」调整口吻接戏
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateAiModal(true)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-300 hover:bg-sky-100 transition whitespace-nowrap"
                  >
                    + 捏新 AI
                  </button>
                </div>

                {pendingAiMembers.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                      <Clock className="w-3.5 h-3.5" />
                      <span>待管理员审批的 AI 入群申请 ({pendingAiMembers.length})</span>
                    </div>
                    {pendingAiMembers.map((item) => (
                      <div
                        key={item._id}
                        className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/60 dark:border-slate-700 flex items-center gap-2.5"
                      >
                        <img
                          src={item.aiPersona.avatar}
                          alt={item.aiPersona.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {item.aiPersona.name}
                            </span>
                            <AiRoleBadge />
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.applicationMessage || item.aiPersona.description}
                          </p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleApprovePendingAi(item, false)}
                            disabled={aiActionBusyId === item.aiPersonaId}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 disabled:opacity-50"
                          >
                            拒绝
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApprovePendingAi(item, true)}
                            disabled={aiActionBusyId === item.aiPersonaId}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-500 text-white hover:bg-sky-600 disabled:opacity-50 flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>批准</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {roomAiMembers.length === 0 ? (
                  <div className="py-6 text-center text-xs text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl">
                    暂未邀请 AI 角色进驻本群，可从下方列表一键添加
                  </div>
                ) : (
                  <div className="space-y-2">
                    {roomAiMembers.map((item) => (
                      <div
                        key={item._id}
                        className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 flex items-center gap-3"
                      >
                        <img
                          src={item.aiPersona.avatar}
                          alt={item.aiPersona.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-sky-200 dark:border-sky-700"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                              {item.aiPersona.name}
                            </span>
                            <AiRoleBadge />
                            {item.aiPersona.aiOrigin === 'original' ? (
                              <OriginalRoleBadge />
                            ) : (
                              <PublicNumberBadge number={item.aiPersona.instanceNumber} />
                            )}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                            @{item.aiPersona.name} · {item.aiPersona.personality || item.aiPersona.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveAiFromRoom(item.aiPersonaId, item.aiPersona.name)}
                          disabled={aiActionBusyId === item.aiPersonaId}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 bg-white dark:bg-gray-800 hover:bg-rose-50 dark:hover:bg-rose-900/30 border border-rose-200/70 dark:border-rose-800/50 flex items-center gap-1 transition whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          移出
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5 space-y-3">
                <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-sm">
                  可邀请的 AI 角色库
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                  {availableAIs.map((ai) => {
                    const alreadyAdded = roomAiMembers.some((m) => m.aiPersonaId === ai._id);
                    return (
                      <div
                        key={ai._id}
                        className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 flex items-center gap-3"
                      >
                        <img
                          src={ai.avatar}
                          alt={ai.name}
                          className="w-10 h-10 rounded-full object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                            {ai.name}
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                            {ai.personality || ai.description || '自由设定 AI'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddAiToRoom(ai)}
                          disabled={alreadyAdded || aiActionBusyId === ai._id}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1 whitespace-nowrap shrink-0 ${
                            alreadyAdded
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 cursor-default'
                              : 'bg-sky-500 hover:bg-sky-600 text-white'
                          }`}
                        >
                          {alreadyAdded ? (
                            '已在群内'
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" /> 拉入
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {/* 敏感词屏蔽管理 */}
          {activeTab === 'moderation' && (
            <motion.div
              key="moderation"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-4"
            >
              <BannedWordsPanel
                words={formData.bannedWords}
                canManage={isOwner || isAdmin}
                saving={saving}
                onChange={(nextWords) => {
                  setFormData((prev) => {
                    const next = { ...prev, bannedWords: nextWords };
                    saveDraft(draftKey, next);
                    return next;
                  });
                }}
                onSave={async (nextWords) => {
                  if (!roomId) return;
                  setSaving(true);
                  try {
                    const res = await roomApi.updateSettings(roomId, { bannedWords: nextWords });
                    setRoom(res.room);
                    setFormData((prev) => ({
                      ...prev,
                      bannedWords: Array.isArray(res.room?.bannedWords)
                        ? res.room.bannedWords
                        : nextWords,
                    }));
                    clearDraft(draftKey);
                    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
                    toast.success('敏感词配置已保存，全员生效');
                  } catch (err: unknown) {
                    toast.error(err instanceof Error ? err.message : '保存敏感词失败，请确认数据库已执行最新迁移');
                  } finally {
                    setSaving(false);
                  }
                }}
              />
              <GroupSensitiveMediaPanel
                enabled={Boolean(formData.allowSensitiveImages)}
                canManage={isOwner || isAdmin}
                saving={saving}
                onChange={(nextEnabled) => {
                  setFormData((prev) => {
                    const next = { ...prev, allowSensitiveImages: nextEnabled };
                    saveDraft(draftKey, next);
                    return next;
                  });
                }}
                onSave={async (nextEnabled) => {
                  if (!roomId) return;
                  setSaving(true);
                  try {
                    const res = await roomApi.updateSettings(roomId, {
                      allowSensitiveImages: nextEnabled,
                    });
                    setRoom(res.room);
                    setFormData((prev) => ({
                      ...prev,
                      allowSensitiveImages: Boolean(res.room?.allowSensitiveImages ?? nextEnabled),
                    }));
                    if (!nextEnabled) {
                      void mediaCacheService.invalidateByRoom(roomId, { onlyRestricted: true });
                    }
                    clearDraft(draftKey);
                    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
                    toast.success(
                      nextEnabled
                        ? '已开启群内高敏感图片隔离查看模式'
                        : '已关闭群内高敏感图片展示，并清理本地受限缓存'
                    );
                  } catch (err: unknown) {
                    toast.error(err instanceof Error ? err.message : '保存图片安全策略失败，请确认数据库已执行最新迁移');
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 设置头衔弹窗 */}
      <AnimatePresence>
        {showTitleModal && selectedMember && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
            onClick={() => { setShowTitleModal(false); setSelectedMember(null); }}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="h-2 bg-gradient-to-r from-blue-500 to-cyan-500"></div>
              <div className="p-6">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-lg font-semibold">设置 {getDisplayName(selectedMember)} 的头衔</h3>
                  <button
                    type="button"
                    onClick={() => { setShowTitleModal(false); setSelectedMember(null); }}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                    aria-label="关闭"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="输入头衔（例如：元老、活跃分子）"
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none mb-4"
                  maxLength={20}
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => { setShowTitleModal(false); setSelectedMember(null); }}
                    className="flex-1 px-4 py-2 border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSetTitle}
                    className="flex-1 bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-2 rounded-xl hover:from-blue-600 hover:to-cyan-600 transition shadow-md"
                  >
                    确认设置
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showCreateAiModal && (
        <AISettings
          aiPersona={null}
          mode="create"
          onClose={() => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowCreateAiModal(false);
          }}
          onSaved={async (saved) => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowCreateAiModal(false);
            setAvailableAIs((prev) => [saved, ...prev]);
            if (roomId) {
              await handleAddAiToRoom(saved);
            }
          }}
        />
      )}
    </motion.div>
  );
};

export default GroupSettings;