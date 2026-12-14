// client/src/components/chat/GroupDetail.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, Plus, X, Check, Clock, History, Archive } from 'lucide-react';
import toast from 'react-hot-toast';
import { useResponsive } from '../../hooks/useResponsive';
import { useGroupPermission } from '../../hooks/useGroupPermission';
import { ReportModal } from '../common/ReportModal';
import { mapDbRoom } from '../../services/mappers';
import { supabase } from '../../lib/supabase';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import { type AIPersona } from '../../types/ai';
import { RoleIdentityBadges, AiRoleBadge, OriginalRoleBadge, PublicNumberBadge } from '../common/RoleBadge';
import SmartBackButton from '../common/SmartBackButton';
import { useAppData } from '../../contexts/AppDataContext';
import { chatArchiveDb, type RoomArchiveStats } from '../../services/chatArchiveDb';
import { p2pHistorySync, type P2PRoomPeer } from '../../services/p2pHistorySync';
import { P2PFeedConfirmModal, RoomArchiveModal } from './P2PHistorySyncModal';

const pageVariants = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3 } },
  exit: { opacity: 0, y: -20, transition: { duration: 0.2 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 30, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.4, type: 'spring' as const, stiffness: 100 },
  },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.2 } },
};

const GroupDetail = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { isMobile } = useResponsive();
  const { isLoading, members, creatorName, isOwner, isAdmin, currentPersonaId } =
    useGroupPermission(roomId);
  const { userInfo, currentPersona } = useAppData();
  const [room, setRoom] = useState<any>(null);
  const [showAllMembers, setShowAllMembers] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [activeTab, setActiveTab] = useState<'info' | 'members' | 'announcement'>('info');
  const [showReportModal, setShowReportModal] = useState(false);

  const [roomAiMembers, setRoomAiMembers] = useState<RoomAiMember[]>([]);
  const [pendingAiMembers, setPendingAiMembers] = useState<RoomAiMember[]>([]);
  const [showInviteAiModal, setShowInviteAiModal] = useState(false);
  const [availableAIs, setAvailableAIs] = useState<AIPersona[]>([]);
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  const [localStats, setLocalStats] = useState<RoomArchiveStats | null>(null);
  const [p2pPeers, setP2pPeers] = useState<P2PRoomPeer[]>([]);
  const [feedTargetMember, setFeedTargetMember] = useState<(typeof members)[number] | null>(null);
  const [showArchiveModal, setShowArchiveModal] = useState(false);

  const loadRoomDetails = useCallback(async () => {
    if (!roomId) return;
    try {
      const [{ data: roomRow }, { count: memberPending }, { count: aiPending }, activeAis, pendingAis] =
        await Promise.all([
          supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
          supabase
            .from('room_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', roomId)
            .eq('status', 'pending'),
          supabase
            .from('room_ai_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', roomId)
            .eq('status', 'pending'),
          groupAiService.getRoomAiMembers(roomId),
          groupAiService.getPendingAiMembers(roomId),
        ]);
      if (roomRow) setRoom(mapDbRoom(roomRow as Record<string, any>));
      setPendingCount((memberPending || 0) + (aiPending || 0));
      setRoomAiMembers(activeAis);
      setPendingAiMembers(pendingAis);
    } catch {
      // ignore
    }
  }, [roomId]);

  useEffect(() => {
    void loadRoomDetails();
    if (roomId) {
      void chatArchiveDb.getRoomArchiveStats(roomId).then(setLocalStats);
    }
  }, [loadRoomDetails, roomId]);

  useEffect(() => {
    if (!roomId || !userInfo?._id) return;
    const release = p2pHistorySync.joinRoom(roomId, room?.name || '群聊', {
      userId: userInfo._id,
      personaId: currentPersona?._id,
      personaName:
        currentPersona?.displayName ||
        currentPersona?.name ||
        userInfo.displayName ||
        userInfo.username ||
        '旅人',
      personaAvatar: currentPersona?.avatar,
    });
    const syncPeers = () => setP2pPeers(p2pHistorySync.getPeers(roomId));
    syncPeers();
    const unsub = p2pHistorySync.subscribe(syncPeers);
    return () => {
      unsub();
      release();
    };
  }, [
    roomId,
    room?.name,
    userInfo?._id,
    userInfo?.displayName,
    userInfo?.username,
    currentPersona?._id,
    currentPersona?.displayName,
    currentPersona?.name,
    currentPersona?.avatar,
  ]);

  const openInviteModal = async () => {
    setShowInviteAiModal(true);
    try {
      const all = await groupAiService.listAiPersonas();
      setAvailableAIs(all.filter((a) => a.isPublic !== false));
    } catch {
      // ignore
    }
  };

  const handleInviteAi = async (ai: AIPersona) => {
    if (!roomId) return;
    setAiBusyId(ai._id);
    const autoApprove = isOwner || isAdmin;
    try {
      await groupAiService.addAiToRoom(roomId, ai._id, {
        autoApprove,
        applicationMessage: autoApprove ? '管理员邀请加入群聊' : '成员申请邀请该 AI 加入本群共演',
      });
      await loadRoomDetails();
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
      toast.success(
        autoApprove
          ? `已邀请「${ai.name}」加入群聊`
          : `已提交「${ai.name}」入群申请，等待群主或管理员审批`
      );
    } catch (err: any) {
      toast.error(err?.message || '发起 AI 邀请失败');
    } finally {
      setAiBusyId(null);
    }
  };

  const owners = members.filter((m) => m.role === 'owner');
  const admins = members.filter((m) => m.role === 'admin');
  const normalMembers = members.filter((m) => m.role === 'member');

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <motion.div
      initial="initial"
      animate="animate"
      exit="exit"
      variants={pageVariants}
      className="min-h-screen bg-slate-50 dark:bg-slate-950"
    >
      {/* 头部 */}
      <div className="bg-gradient-to-r from-sky-500 to-cyan-600 text-white sticky top-0 z-10 shadow-md">
        <div className="px-4 py-3 flex items-center gap-2">
          <SmartBackButton
            fallback={roomId ? `/chat/${roomId}` : '/chat'}
            variant="header-light"
            className="!rounded-full"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-xl font-bold flex-1">群资料</h1>
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className="p-2 hover:bg-white/20 rounded-full transition text-red-100 hover:text-white mr-1"
            title="举报该群"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </button>
          {(isOwner || isAdmin) && (
            <button
              type="button"
              onClick={() => navigate(`/group/${roomId}/settings`)}
              className="p-2 hover:bg-white/20 rounded-full transition"
              title="群管理"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"
                />
              </svg>
            </button>
          )}
        </div>

        {/* Tab 切换 */}
        <div className="flex px-4 gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('info')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${
              activeTab === 'info'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400'
                : 'text-white hover:bg-white/10'
            }`}
          >
            群信息
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('members')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${
              activeTab === 'members'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400'
                : 'text-white hover:bg-white/10'
            }`}
          >
            成员与 AI ({members.length + roomAiMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('announcement')}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition whitespace-nowrap ${
              activeTab === 'announcement'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400'
                : 'text-white hover:bg-white/10'
            }`}
          >
            群公告
          </button>
          {(isOwner || isAdmin) && pendingCount > 0 && (
            <button
              type="button"
              onClick={() => navigate(`/room/${roomId}/pending`)}
              className="relative px-4 py-2 text-sm font-medium rounded-t-lg transition text-white hover:bg-white/10 whitespace-nowrap"
            >
              待审
              <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-rose-500 text-white rounded-full">
                {pendingCount}
              </span>
            </button>
          )}
        </div>
      </div>

      <div className={`${isMobile ? 'p-3' : 'p-4'} max-w-2xl mx-auto`}>
        <AnimatePresence mode="wait">
          {/* 群信息 Tab */}
          {activeTab === 'info' && (
            <motion.div
              key="info"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm p-5">
                <div className="flex items-center gap-4">
                  {room?.avatar ? (
                    <img
                      src={room.avatar}
                      alt={room?.name || '群头像'}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-full object-cover shadow-lg border-2 border-sky-200 dark:border-sky-800 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white font-bold text-3xl shadow-lg shrink-0">
                      {room?.name?.charAt(0) || '?'}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-white truncate">
                      {room?.name}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      创建于 {room?.createdAt ? new Date(room.createdAt).toLocaleDateString() : '未知'}
                    </p>
                    <p className="text-xs text-sky-600 dark:text-sky-400 mt-1">
                      {members.length} 位成员 · {roomAiMembers.length} 位 AI 共演 · 群主: {creatorName}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm p-5">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200 mb-2">群简介</h3>
                <p className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap text-sm">
                  {room?.description || '这个群还没有简介'}
                </p>
              </div>

              {(() => {
                const currentMember = members.find((m) => m.personaId?._id === currentPersonaId);
                if (currentMember?.title) {
                  return (
                    <div className="bg-sky-50/70 dark:bg-sky-950/30 rounded-2xl p-5 border border-sky-200/70 dark:border-sky-800/50">
                      <span className="text-xs font-medium text-sky-600 dark:text-sky-400">我的头衔</span>
                      <p className="text-slate-900 dark:text-white font-semibold mt-1">{currentMember.title}</p>
                    </div>
                  );
                }
                return null;
              })()}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('members')}
                  className="flex items-center justify-center gap-2 min-h-[44px] py-3 bg-sky-50 dark:bg-sky-900/20 rounded-xl text-sky-600 dark:text-sky-400 hover:bg-sky-100 transition text-sm font-medium"
                >
                  查看成员与 AI
                </button>
                <button
                  type="button"
                  onClick={() => void openInviteModal()}
                  className="flex items-center justify-center gap-2 min-h-[44px] py-3 bg-cyan-50 dark:bg-cyan-900/20 rounded-xl text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 transition text-sm font-medium"
                >
                  <Bot className="w-4 h-4" />
                  <span>{isOwner || isAdmin ? '邀请 AI 入群' : '申请 AI 入群'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowArchiveModal(true)}
                  className="col-span-2 sm:col-span-1 flex items-center justify-center gap-2 min-h-[44px] py-3 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition text-sm font-medium"
                >
                  <Archive className="w-4 h-4" />
                  <span>历史归档与 P2P 同步</span>
                </button>
              </div>
            </motion.div>
          )}

          {/* 成员列表 Tab */}
          {activeTab === 'members' && (
            <motion.div
              key="members"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-4"
            >
              {/* 群内 AI 成员区块 */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-sky-500" />
                    <h3 className="font-semibold text-slate-800 dark:text-slate-100">
                      AI 共演成员 ({roomAiMembers.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openInviteModal()}
                    className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 transition flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isOwner || isAdmin ? '添加 AI' : '申请邀请 AI'}</span>
                  </button>
                </div>
                {roomAiMembers.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    暂未邀请 AI 伙伴加入本群
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {roomAiMembers.map((ai) => (
                      <div key={ai._id} className="p-3 flex items-center gap-3">
                        <img
                          src={ai.aiPersona.avatar}
                          alt={ai.aiPersona.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-sky-200 dark:border-sky-700 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                              @{ai.aiPersona.name}
                            </span>
                            <AiRoleBadge />
                            {ai.aiPersona.aiOrigin === 'original' ? (
                              <OriginalRoleBadge />
                            ) : (
                              <PublicNumberBadge number={ai.aiPersona.instanceNumber} />
                            )}
                            <span className="text-[10px] text-slate-400">普通成员</span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {ai.aiPersona.personality || ai.aiPersona.description || '群内共演伙伴'}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-100">成员列表</h3>
                  <span className="text-xs text-slate-500">{members.length} 人</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[500px] overflow-y-auto">
                  {owners.map((member) => (
                    <div
                      key={member._id}
                      className="p-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                    >
                      {member.personaId?.avatar ? (
                        <img
                          src={member.personaId.avatar}
                          alt={member.personaId.displayName || member.personaId.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold shrink-0">
                          {(member.personaId?.displayName || member.personaId?.name || '?').charAt(0)}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {member.personaId?.displayName || member.personaId?.name}
                          </span>
                          {member.personaId && (
                            <RoleIdentityBadges
                              category={member.personaId.category}
                              roleMode={member.personaId.roleMode}
                              aiOrigin={member.personaId.aiOrigin}
                              instanceNumber={member.personaId.instanceNumber}
                              sameNameNumber={member.personaId.sameNameNumber}
                            />
                          )}
                          <span className="text-xs bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full">
                            群主
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {new Date(member.joinedAt).toLocaleDateString()} 加入
                        </p>
                      </div>
                    </div>
                  ))}
                  {admins.map((member) => (
                    <div
                      key={member._id}
                      className="p-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                    >
                      {member.personaId?.avatar ? (
                        <img
                          src={member.personaId.avatar}
                          alt={member.personaId.displayName || member.personaId.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-white font-bold shrink-0">
                          {(member.personaId?.displayName || member.personaId?.name || '?').charAt(0)}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {member.personaId?.displayName || member.personaId?.name}
                          </span>
                          {member.personaId && (
                            <RoleIdentityBadges
                              category={member.personaId.category}
                              roleMode={member.personaId.roleMode}
                              aiOrigin={member.personaId.aiOrigin}
                              instanceNumber={member.personaId.instanceNumber}
                              sameNameNumber={member.personaId.sameNameNumber}
                            />
                          )}
                          <span className="text-xs bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-400 px-2 py-0.5 rounded-full">
                            管理员
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {new Date(member.joinedAt).toLocaleDateString()} 加入
                        </p>
                      </div>
                    </div>
                  ))}
                  {(showAllMembers ? normalMembers : normalMembers.slice(0, 10)).map((member) => {
                    const isSelf =
                      (userInfo?._id && member.userId === userInfo._id) ||
                      (currentPersonaId && member.personaId?._id === currentPersonaId);
                    const canSyncToMember = Boolean(
                      !isSelf && member.userId && localStats && localStats.count > 0
                    );
                    const isNewer = Boolean(
                      localStats?.earliestAt &&
                        member.joinedAt &&
                        Date.parse(member.joinedAt) > Date.parse(localStats.earliestAt) + 60_000
                    );
                    return (
                      <div
                        key={member._id}
                        className="p-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                      >
                        {member.personaId?.avatar ? (
                          <img
                            src={member.personaId.avatar}
                            alt={member.personaId.displayName || member.personaId.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-slate-400 to-slate-500 flex items-center justify-center text-white font-bold shrink-0">
                            {(member.personaId?.displayName || member.personaId?.name || '?').charAt(0)}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {member.personaId?.displayName || member.personaId?.name}
                            </span>
                            {member.personaId && (
                              <RoleIdentityBadges
                                category={member.personaId.category}
                                roleMode={member.personaId.roleMode}
                                aiOrigin={member.personaId.aiOrigin}
                                instanceNumber={member.personaId.instanceNumber}
                                sameNameNumber={member.personaId.sameNameNumber}
                              />
                            )}
                            {isNewer && (
                              <span className="text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                                · 新成员
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {new Date(member.joinedAt).toLocaleDateString()} 加入
                          </p>
                        </div>
                        {canSyncToMember && (
                          <button
                            type="button"
                            onClick={() => setFeedTargetMember(member)}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 hover:bg-sky-100 text-sky-600 dark:text-sky-300 font-medium shrink-0 transition"
                            title="向 TA 同步完整历史记录"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>同步历史</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {normalMembers.length > 10 && !showAllMembers && (
                    <div className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllMembers(true)}
                        className="text-sm text-sky-500 hover:text-sky-600"
                      >
                        查看更多成员 ({normalMembers.length - 10} 人)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* 群公告 Tab */}
          {activeTab === 'announcement' && (
            <motion.div
              key="announcement"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm p-5"
            >
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">群公告</h3>
              {room?.announcement ? (
                <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-4">
                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {room.announcement}
                  </p>
                  <p className="text-xs text-slate-400 mt-3 text-right">
                    最后更新: {room.updatedAt ? new Date(room.updatedAt).toLocaleDateString() : '未知'}
                  </p>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400">
                  <p>暂无群公告</p>
                  {(isOwner || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => navigate(`/group/${roomId}/settings`)}
                      className="mt-2 text-sm text-sky-500 hover:text-sky-600"
                    >
                      去添加公告 →
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 申请邀请 AI 入群弹窗 */}
      {showInviteAiModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowInviteAiModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md sm:max-w-lg max-h-[82dvh] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Bot className="w-4 h-4 text-sky-500" />
                  <span>{isOwner || isAdmin ? '邀请 AI 加入本群' : '申请邀请 AI 入群'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isOwner || isAdmin
                    ? '邀请后 AI 将作为普通成员进驻，支持群内 @召唤'
                    : '提交后将进入待审列表，由群主/管理员审核通过后加入'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteAiModal(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              {availableAIs.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">暂无可邀请的公开 AI 角色</div>
              ) : (
                availableAIs.map((ai) => {
                  const isActiveInRoom = roomAiMembers.some((m) => m.aiPersonaId === ai._id);
                  const isPendingInRoom = pendingAiMembers.some((m) => m.aiPersonaId === ai._id);
                  return (
                    <div
                      key={ai._id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex items-center gap-3"
                    >
                      <img
                        src={ai.avatar}
                        alt={ai.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {ai.name}
                          </span>
                          <AiRoleBadge />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {ai.personality || ai.description || 'AI 伙伴'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isActiveInRoom || isPendingInRoom || aiBusyId === ai._id}
                        onClick={() => void handleInviteAi(ai)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 transition ${
                          isActiveInRoom
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400'
                            : isPendingInRoom
                            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                            : 'bg-sky-500 hover:bg-sky-600 text-white'
                        }`}
                      >
                        {isActiveInRoom ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>已在群中</span>
                          </>
                        ) : isPendingInRoom ? (
                          <>
                            <Clock className="w-3.5 h-3.5" />
                            <span>审核中</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isOwner || isAdmin ? '邀请' : '申请'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        targetType="room"
        targetId={roomId!}
        targetName={room?.name || '未知群聊'}
      />

      {roomId && feedTargetMember && feedTargetMember.userId && (
        <P2PFeedConfirmModal
          isOpen={true}
          onClose={() => setFeedTargetMember(null)}
          roomId={roomId}
          roomName={room?.name || '群聊'}
          targetUserId={feedTargetMember.userId}
          targetName={
            feedTargetMember.personaId?.displayName ||
            feedTargetMember.personaId?.name ||
            '群友'
          }
          targetJoinedAt={feedTargetMember.joinedAt}
          localStats={localStats}
          onlinePeer={p2pPeers.find((p) => p.userId === feedTargetMember.userId)}
        />
      )}

      {roomId && userInfo?._id && (
        <RoomArchiveModal
          isOpen={showArchiveModal}
          onClose={() => setShowArchiveModal(false)}
          roomId={roomId}
          roomName={room?.name || '群聊'}
          selfUserId={userInfo._id}
          selfName={
            currentPersona?.displayName ||
            currentPersona?.name ||
            userInfo.displayName ||
            userInfo.username ||
            '旅人'
          }
        />
      )}
    </motion.div>
  );
};

export default GroupDetail;