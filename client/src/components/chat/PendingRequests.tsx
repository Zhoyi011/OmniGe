import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { X, Bot, RefreshCw } from 'lucide-react';
import { useResponsive } from '../../hooks/useResponsive';
import { supabase } from '../../lib/supabase';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import { AiRoleBadge, OriginalRoleBadge, PublicNumberBadge, RoleIdentityBadges } from '../common/RoleBadge';
import SmartBackButton from '../common/SmartBackButton';
import { useSmartBack } from '../../hooks/useSmartBack';
import { p2pHistorySync } from '../../services/p2pHistorySync';
import { dispatchRoomJoinDecisionFcmPush } from '../../services/fcmPushDispatch';
import { AnimatePresence, motion } from 'framer-motion';
import { PendingListSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';

interface RawPendingMemberPersona {
  id?: unknown;
  name?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  category?: string | null;
  role_mode?: string | null;
  ai_origin?: string | null;
  instance_number?: number | null;
  same_name_number?: number | null;
}

interface RawPendingMemberRow {
  id: unknown;
  user_id?: unknown;
  application_message?: string | null;
  joined_at: unknown;
  personas?: RawPendingMemberPersona | null;
}

interface PendingMember {
  _id: string;
  userId?: string;
  personaId: {
    _id: string;
    name: string;
    avatar?: string;
    displayName?: string;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
  };
  message: string;
  appliedAt: string;
}

const PendingRequests = () => {
  const { roomId } = useParams();
  const { goBack } = useSmartBack(roomId ? `/group/${roomId}` : '/chat');
  const { isMobile } = useResponsive();
  const [requests, setRequests] = useState<PendingMember[]>([]);
  const [pendingAiRequests, setPendingAiRequests] = useState<RoomAiMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [roomName, setRoomName] = useState('');
  const [selectedRequest, setSelectedRequest] = useState<PendingMember | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadRoomAndRequests = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    try {
      const [{ data: roomRow }, { data: pendRows, error }, pendingAis] = await Promise.all([
        supabase.from('rooms').select('name').eq('id', roomId).maybeSingle(),
        supabase
          .from('room_members')
          .select(
            'id, user_id, application_message, joined_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number)'
          )
          .eq('room_id', roomId)
          .eq('status', 'pending')
          .order('joined_at', { ascending: false }),
        groupAiService.getPendingAiMembers(roomId),
      ]);
      if (error) throw error;

      setRoomName(String(roomRow?.name || '万物阁群聊'));
      setPendingAiRequests(pendingAis);
      setRequests(
        ((pendRows || []) as unknown as RawPendingMemberRow[]).map((row) => {
          const p = row.personas;
          const category: 'public' | 'original' | 'ai' =
            p?.category === 'ai' || p?.category === 'original' || p?.category === 'public'
              ? p.category
              : p?.role_mode === 'oc'
              ? 'original'
              : 'public';
          const aiOrigin: 'public' | 'original' | null =
            category === 'ai' ? (p?.ai_origin === 'public' ? 'public' : 'original') : null;
          const isOrig = category === 'original' || (category === 'ai' && aiOrigin === 'original');
          const instNum = isOrig ? null : (p?.instance_number ?? p?.same_name_number ?? 1);
          return {
            _id: String(row.id),
            userId: row.user_id ? String(row.user_id) : undefined,
            personaId: {
              _id: String(p?.id || ''),
              name: String(p?.name || '未知角色'),
              displayName: String(p?.display_name || p?.name || '未知角色'),
              avatar: p?.avatar_url || undefined,
              category,
              roleMode: category === 'original' || p?.role_mode === 'oc' ? 'oc' : 'normal',
              aiOrigin,
              instanceNumber: instNum != null ? Number(instNum) : null,
              sameNameNumber: instNum != null ? Number(instNum) : undefined,
            },
            message: String(row.application_message || ''),
            appliedAt: String(row.joined_at),
          };
        })
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载待审核申请失败');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadRoomAndRequests();
      }
    });
    return () => {
      active = false;
    };
  }, [loadRoomAndRequests]);

  const handleApprove = async (memberId: string, approve: boolean) => {
    if (processingId) return;
    const targetReq = requests.find((r) => r._id === memberId);
    setProcessingId(memberId);
    try {
      if (approve) {
        const { error } = await supabase
          .from('room_members')
          .update({ status: 'active' })
          .eq('id', memberId);
        if (error) throw error;
        if (roomId) {
          void p2pHistorySync.notifyNewMemberJoined(roomId, memberId, { isSelfJoin: false });
        }
      } else {
        const { error } = await supabase.from('room_members').delete().eq('id', memberId);
        if (error) throw error;
      }
      if (roomId && targetReq?.userId) {
        void dispatchRoomJoinDecisionFcmPush({
          roomId,
          applicantUserId: targetReq.userId,
          approved: approve,
          roomName,
          applicantName: getDisplayName(targetReq.personaId),
          isAi: false,
        });
      }
      setRequests((prev) => prev.filter((r) => r._id !== memberId));
      toast.success(approve ? '已批准加入' : '已拒绝申请');
      setShowDetail(false);
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '处理申请失败');
    } finally {
      setProcessingId(null);
    }
  };

  const handleApproveAi = async (item: RoomAiMember, approve: boolean) => {
    if (!roomId || processingId) return;
    setProcessingId(item._id);
    try {
      await groupAiService.approveAiMember(roomId, item.aiPersonaId, approve);
      if (item.addedByUserId) {
        void dispatchRoomJoinDecisionFcmPush({
          roomId,
          applicantUserId: item.addedByUserId,
          approved: approve,
          roomName,
          applicantName: item.aiPersona.name,
          isAi: true,
        });
      }
      setPendingAiRequests((prev) => prev.filter((r) => r._id !== item._id));
      toast.success(
        approve
          ? `已批准「${item.aiPersona.name}」作为普通 AI 成员进驻群聊`
          : `已拒绝「${item.aiPersona.name}」进群申请`
      );
      window.dispatchEvent(new CustomEvent('omnige:room-ai-updated'));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '审批 AI 入群申请失败');
    } finally {
      setProcessingId(null);
    }
  };

  const getDisplayName = (persona: PendingMember['personaId']) => {
    return persona?.displayName || persona?.name || '未知角色';
  };

  const totalPending = requests.length + pendingAiRequests.length;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 to-sky-50/40 dark:from-slate-950 dark:to-slate-900">
      <div className="bg-white/85 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-800 px-4 py-3 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <SmartBackButton
            fallback={roomId ? `/group/${roomId}` : '/chat'}
            variant="ghost"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-xl font-bold flex-1 bg-gradient-to-r from-sky-600 to-cyan-600 bg-clip-text text-transparent">
            待审核申请
          </h1>
          <button
            type="button"
            onClick={() => void loadRoomAndRequests()}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            title="刷新"
            aria-label="刷新"
          >
            <RefreshCw className="w-5 h-5" />
          </button>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{roomName}</p>
      </div>

      <div className={`${isMobile ? 'p-3' : 'p-4'} max-w-2xl mx-auto`}>
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="pending-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label="加载待审核申请中"
          >
            <span className="sr-only">加载待审核申请中...</span>
            <PendingListSkeleton />
          </motion.div>
        ) : totalPending === 0 ? (
          <motion.div
            key="pending-empty"
            {...createListContentSwapMotion().content}
            className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm p-8 text-center"
          >
            <div className="w-20 h-20 mx-auto bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
              <svg className="w-10 h-10 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-slate-400 dark:text-slate-500">暂无待审核申请</p>
            <button
              type="button"
              onClick={() => goBack()}
              className="mt-4 inline-flex items-center justify-center min-h-[44px] px-4 text-sm font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 rounded-xl transition"
            >
              返回群聊
            </button>
          </motion.div>
        ) : (
          <motion.div
            key="pending-list"
            {...createListContentSwapMotion().content}
            className="space-y-4"
          >
            <div className="bg-sky-50 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/50 rounded-xl p-3">
              <p className="text-sm text-sky-700 dark:text-sky-300">
                共有 <span className="font-bold">{totalPending}</span> 个申请待处理
                {pendingAiRequests.length > 0 && `（含 ${pendingAiRequests.length} 个 AI 邀请）`}
              </p>
            </div>

            {pendingAiRequests.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold text-sky-600 dark:text-sky-400 flex items-center gap-1.5 px-1">
                  <Bot className="w-4 h-4" />
                  <span>AI 共演角色入群申请（仅可作为普通成员加入）</span>
                </h2>
                {pendingAiRequests.map((item) => (
                  <div
                    key={item._id}
                    className="bg-white dark:bg-slate-900 border border-sky-200/70 dark:border-sky-800/60 rounded-2xl shadow-sm overflow-hidden"
                  >
                    <div className="h-1 bg-gradient-to-r from-sky-500 to-cyan-500" />
                    <div className="p-4 flex items-center gap-3">
                      <img
                        src={item.aiPersona.avatar}
                        alt={item.aiPersona.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-sky-200 dark:border-sky-700 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {item.aiPersona.name}
                          </span>
                          <AiRoleBadge />
                          {item.aiPersona.aiOrigin === 'original' ? (
                            <OriginalRoleBadge />
                          ) : (
                            <PublicNumberBadge number={item.aiPersona.instanceNumber} />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {item.applicationMessage || item.aiPersona.personality || item.aiPersona.description}
                        </p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleApproveAi(item, false)}
                          disabled={processingId === item._id}
                          className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-rose-500 hover:bg-rose-600 text-white rounded-xl transition disabled:opacity-50"
                        >
                          拒绝
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApproveAi(item, true)}
                          disabled={processingId === item._id}
                          className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-xl hover:opacity-95 transition shadow-sm disabled:opacity-50"
                        >
                          批准入群
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {requests.map((req) => (
              <div
                key={req._id}
                className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden cursor-pointer hover:shadow-md transition"
                onClick={() => {
                  setSelectedRequest(req);
                  setShowDetail(true);
                }}
              >
                <div className="h-1 bg-gradient-to-r from-amber-500 to-orange-500" />
                <div className="p-4">
                  <div className="flex items-center gap-3">
                    {req.personaId?.avatar ? (
                      <img
                        src={req.personaId.avatar}
                        alt={getDisplayName(req.personaId)}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover shadow-sm shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold text-lg shadow-md shrink-0">
                        {req.personaId?.name?.charAt(0) || '?'}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {getDisplayName(req.personaId)}
                        </p>
                        <RoleIdentityBadges
                          category={req.personaId?.category}
                          roleMode={req.personaId?.roleMode}
                          aiOrigin={req.personaId?.aiOrigin}
                          instanceNumber={req.personaId?.instanceNumber}
                          sameNameNumber={req.personaId?.sameNameNumber}
                        />
                        <span className="text-xs bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-lg font-medium">
                          待审核
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        申请于 {new Date(req.appliedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleApprove(req._id, false);
                        }}
                        disabled={processingId === req._id}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-rose-500 text-white rounded-xl hover:bg-rose-600 transition disabled:opacity-50"
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleApprove(req._id, true);
                        }}
                        disabled={processingId === req._id}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-xl hover:opacity-95 transition shadow-sm disabled:opacity-50"
                      >
                        批准
                      </button>
                    </div>
                  </div>
                  {req.message && (
                    <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl">
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">申请理由：</p>
                      <p className="text-sm text-slate-700 dark:text-slate-200">{req.message}</p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </motion.div>
        )}
        </AnimatePresence>
      </div>

      {showDetail && selectedRequest && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setShowDetail(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-1.5 bg-gradient-to-r from-amber-500 to-orange-500" />
            <div className="p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">申请详情</h3>
                <button
                  type="button"
                  onClick={() => setShowDetail(false)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="关闭"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-3 mb-4">
                {selectedRequest.personaId?.avatar ? (
                  <img
                    src={selectedRequest.personaId.avatar}
                    alt={getDisplayName(selectedRequest.personaId)}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover shadow-md shrink-0 border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold text-2xl shadow-md shrink-0">
                    {selectedRequest.personaId?.name?.charAt(0) || '?'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="font-bold text-slate-900 dark:text-white truncate">
                      {getDisplayName(selectedRequest.personaId)}
                    </p>
                    <RoleIdentityBadges
                      category={selectedRequest.personaId?.category}
                      roleMode={selectedRequest.personaId?.roleMode}
                      aiOrigin={selectedRequest.personaId?.aiOrigin}
                      instanceNumber={selectedRequest.personaId?.instanceNumber}
                      sameNameNumber={selectedRequest.personaId?.sameNameNumber}
                    />
                  </div>
                  <div className="mt-1.5">
                    <span className="inline-block text-xs bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-lg font-medium">
                      待审核
                    </span>
                  </div>
                </div>
              </div>

              {selectedRequest.message && (
                <div className="mb-4 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl">
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">申请理由：</p>
                  <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                    {selectedRequest.message}
                  </p>
                </div>
              )}

              <p className="text-xs text-slate-400 mb-4">
                申请时间：{new Date(selectedRequest.appliedAt).toLocaleString()}
              </p>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => void handleApprove(selectedRequest._id, false)}
                  disabled={processingId === selectedRequest._id}
                  className="flex-1 min-h-[44px] bg-rose-500 text-white px-4 py-2 rounded-xl hover:bg-rose-600 transition shadow-sm disabled:opacity-50"
                >
                  拒绝申请
                </button>
                <button
                  type="button"
                  onClick={() => void handleApprove(selectedRequest._id, true)}
                  disabled={processingId === selectedRequest._id}
                  className="flex-1 min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white px-4 py-2 rounded-xl hover:opacity-95 transition shadow-sm disabled:opacity-50"
                >
                  批准加入
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PendingRequests;