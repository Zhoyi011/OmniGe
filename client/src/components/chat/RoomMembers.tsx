import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTheme } from '../../contexts/themeContextShared';
import toast from 'react-hot-toast';
import AvatarFrame from '../common/AvatarFrame';
import { DEFAULT_AVATAR_URL, resolvePersonaAvatar } from '../../constants/assets';
import { useAppData } from '../../contexts/appDataContextShared';
import { supabase } from '../../lib/supabase';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import { useFriend } from '../../contexts/friendContextShared';
import { Bot, UserPlus, MessageCircle, Check, Clock, Archive } from 'lucide-react';
import SmartBackButton from '../common/SmartBackButton';
import { RoleIdentityBadges, AiRoleBadge, OriginalRoleBadge, PublicNumberBadge } from '../common/RoleBadge';
import { p2pHistorySync } from '../../services/p2pHistorySync';
import { RoomArchiveModal } from './P2PHistorySyncModal';
import { AnimatePresence, motion } from 'framer-motion';
import { MembersListSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';

interface Member {
  _id: string;
  userId: string;
  personaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar?: string;
    category?: 'public' | 'original' | 'ai';
    roleMode?: 'normal' | 'oc';
    aiOrigin?: 'public' | 'original' | null;
    instanceNumber?: number | null;
    sameNameNumber?: number;
    globalNumber?: number;
    avatarFrame?: string | null;
    equipped?: {
      avatarFrame?: string | null;
    };
  };
  role: 'owner' | 'admin' | 'member';
  title?: string;
  joinedAt: string;
}

interface RawRoomMemberPersona {
  id?: unknown;
  name?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  category?: string | null;
  role_mode?: string | null;
  ai_origin?: string | null;
  instance_number?: number | null;
  same_name_number?: number | null;
  linked_ai_persona_id?: string | null;
  equipped?: {
    avatarFrame?: string | null;
  } | null;
}

interface RawRoomMemberRow {
  id: unknown;
  user_id: unknown;
  role?: string | null;
  title?: string | null;
  joined_at: unknown;
  personas?: RawRoomMemberPersona | null;
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
        ? frameObj.name
        : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const RoomMembers = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { currentPersona, userInfo } = useAppData();
  const { friendsMap, requests, outgoingRequests, sendRequest, acceptRequest } = useFriend();
  const [members, setMembers] = useState<Member[]>([]);
  const [aiMembers, setAiMembers] = useState<RoomAiMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<string>('member');
  const [showKickConfirm, setShowKickConfirm] = useState<string | null>(null);
  const [showSetAdmin, setShowSetAdmin] = useState<string | null>(null);
  const [showTransferConfirm, setShowTransferConfirm] = useState<string | null>(null);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);
  const [roomName, setRoomName] = useState<string>('本群');
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const currentPersonaId = currentPersona?._id;
  const currentUserId = userInfo?._id;

  const loadMembers = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('room_members')
        .select(
          'id, user_id, role, title, joined_at, personas:persona_id(id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped)'
        )
        .eq('room_id', roomId)
        .eq('status', 'active')
        .order('joined_at', { ascending: true });

      if (error) throw error;

      const mapped: Member[] = ((data || []) as unknown as RawRoomMemberRow[]).map((row) => {
        const p = row.personas;
        const equipped = p?.equipped && typeof p.equipped === 'object' ? p.equipped : {};
        const category = p?.category === 'ai' || p?.category === 'original' || p?.category === 'public'
          ? p.category
          : p?.role_mode === 'oc'
          ? 'original'
          : 'public';
        const aiOrigin = category === 'ai' ? (p?.ai_origin === 'public' ? 'public' : 'original') : null;
        const isOrig = category === 'original' || (category === 'ai' && aiOrigin === 'original');
        const instNum = isOrig ? null : (p?.instance_number ?? p?.same_name_number ?? 1);
        return {
          _id: String(row.id),
          userId: String(row.user_id),
          personaId: p
            ? {
                _id: String(p.id),
                name: String(p.name || '旅人'),
                displayName: String(p.display_name || p.name || '旅人'),
                avatar: resolvePersonaAvatar({
                  id: p.id ? String(p.id) : null,
                  linkedId: p.linked_ai_persona_id ? String(p.linked_ai_persona_id) : null,
                  name: p.name ? String(p.name) : null,
                  category,
                  isAi: category === 'ai',
                  avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
                }),
                category,
                roleMode: category === 'original' || p.role_mode === 'oc' ? 'oc' : 'normal',
                aiOrigin,
                instanceNumber: instNum != null ? Number(instNum) : null,
                sameNameNumber: instNum != null ? Number(instNum) : undefined,
                avatarFrame: equipped.avatarFrame || null,
                equipped: { avatarFrame: equipped.avatarFrame || null },
              }
            : undefined,
          role: (row.role as Member['role']) || 'member',
          title: row.title || undefined,
          joinedAt: String(row.joined_at),
        };
      });

      setMembers(mapped);
      const myRows = mapped.filter(
        (m) => (currentUserId && m.userId === currentUserId) || (!currentUserId && m.personaId?._id === currentPersonaId)
      );
      const rank: Record<Member['role'], number> = { owner: 3, admin: 2, member: 1 };
      myRows.sort((a, b) => (rank[b.role] || 0) - (rank[a.role] || 0));
      setUserRole(myRows[0]?.role || 'member');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载群成员失败');
    } finally {
      setLoading(false);
    }
  }, [roomId, currentPersonaId, currentUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void loadMembers();
      if (roomId) {
        void groupAiService
          .getRoomAiMembers(roomId)
          .then((members) => {
            if (active) setAiMembers(members);
          })
          .catch(() => {});
        void supabase
          .from('rooms')
          .select('name')
          .eq('id', roomId)
          .maybeSingle()
          .then(({ data }) => {
            if (active && data?.name) setRoomName(String(data.name));
          });
      }
    });
    return () => {
      active = false;
    };
  }, [loadMembers, roomId]);

  useEffect(() => {
    if (!roomId || !userInfo?._id) return;
    const release = p2pHistorySync.joinRoom(roomId, roomName, {
      accountDedupKey: userInfo._id,
    });
    return () => {
      release();
    };
  }, [roomId, roomName, userInfo?._id]);

  const handleSetAdmin = async (member: Member, makeAdmin: boolean) => {
    if (makeAdmin && member.personaId?.category === 'ai') {
      toast.error('AI 角色仅可作为普通成员，不能设为管理员');
      return;
    }
    try {
      const nextRole = makeAdmin ? 'admin' : 'member';
      const { error } = await supabase
        .from('room_members')
        .update({ role: nextRole })
        .eq('id', member._id);
      if (error) throw error;

      setMembers((prev) => prev.map((m) => (m._id === member._id ? { ...m, role: nextRole } : m)));
      toast.success(makeAdmin ? '已设为管理员' : '已取消管理员');
      setShowSetAdmin(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleKickMember = async (member: Member) => {
    try {
      const { error } = await supabase.from('room_members').delete().eq('id', member._id);
      if (error) throw error;

      setMembers((prev) => prev.filter((m) => m._id !== member._id));
      toast.success('已移出群聊');
      setShowKickConfirm(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '踢出成员失败');
    }
  };

  const handleTransferOwner = async (targetMember: Member) => {
    if (targetMember.personaId?.category === 'ai') {
      toast.error('不可将群主转让给 AI 角色');
      return;
    }
    try {
      const currentOwner = members.find((m) => m.role === 'owner');
      await supabase.from('room_members').update({ role: 'owner' }).eq('id', targetMember._id);
      if (currentOwner && currentOwner._id !== targetMember._id) {
        await supabase.from('room_members').update({ role: 'member' }).eq('id', currentOwner._id);
      }
      if (roomId) {
        const { data: roomRow } = await supabase
          .from('rooms')
          .select('settings')
          .eq('id', roomId)
          .maybeSingle();
        const prevSettings =
          roomRow?.settings && typeof roomRow.settings === 'object'
            ? (roomRow.settings as Record<string, unknown>)
            : {};
        const nextPersonaName =
          targetMember.personaId?.displayName || targetMember.personaId?.name || '星海群主';
        await supabase
          .from('rooms')
          .update({
            creator_user_id: targetMember.userId,
            settings: {
              ...prevSettings,
              creatorPersonaId: targetMember.personaId?._id || null,
              creatorPersonaName: nextPersonaName,
              creatorPersonaAvatar: targetMember.personaId?.avatar || '',
            },
          })
          .eq('id', roomId);
      }
      await loadMembers();
      toast.success('群主已转让');
      setShowTransferConfirm(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '转让失败');
    }
  };

  const canManage = userRole === 'owner' || userRole === 'admin';
  const isOwner = userRole === 'owner';

  return (
    <div
      className={`min-h-[100dvh] transition-colors duration-300 ${
        theme === 'dark' ? 'bg-gray-900' : 'bg-gray-50'
      }`}
    >
      <div
        className={`sticky top-0 z-10 backdrop-blur-xl border-b transition-colors duration-300 ${
          theme === 'dark' ? 'bg-gray-800/95 border-gray-700' : 'bg-white/80 border-gray-100'
        }`}
      >
        <div className="px-4 py-3 flex items-center gap-2">
          <SmartBackButton
            fallback={roomId ? `/group/${roomId}` : '/chat'}
            variant="ghost"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-xl font-bold text-gray-800 dark:text-white">成员列表</h1>
          <div className="ml-auto flex items-center gap-2">
            {roomId && userInfo?._id && (
              <button
                type="button"
                onClick={() => setShowArchiveModal(true)}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-300 font-medium hover:bg-sky-100 dark:hover:bg-sky-900/50 transition"
                title="查看本地历史归档与匿名同步"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>历史归档</span>
              </button>
            )}
            <span className="text-sm text-gray-500 dark:text-gray-400">
              {members.length} 人
            </span>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto p-4 space-y-3">
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="members-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label="加载成员列表中"
          >
            <span className="sr-only">加载成员列表中...</span>
            <MembersListSkeleton />
          </motion.div>
        ) : (
        <motion.div
          key="members-content"
          {...createListContentSwapMotion().content}
          className="space-y-3"
        >
        {aiMembers.length > 0 && (
          <div className={`p-4 rounded-2xl border ${theme === 'dark' ? 'bg-slate-800/80 border-slate-700' : 'bg-sky-50/70 border-sky-200/70'} space-y-2.5`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-sky-300">
                <Bot className="w-4 h-4" />
                <span>AI 共演角色 ({aiMembers.length}) · 输入 @{aiMembers[0]?.aiPersona.name} 即可召唤接戏</span>
              </div>
              {canManage && roomId && (
                <button
                  type="button"
                  onClick={() => navigate(`/group/${roomId}/settings`)}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  管理 AI
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {aiMembers.map((ai) => (
                <div
                  key={ai._id}
                  className={`p-2.5 rounded-xl flex items-center gap-2.5 ${theme === 'dark' ? 'bg-slate-900/70' : 'bg-white/90'} border border-sky-100 dark:border-slate-700`}
                >
                  <img
                    src={ai.aiPersona.avatar || DEFAULT_AVATAR_URL}
                    alt={ai.aiPersona.name}
                    className="w-9 h-9 rounded-full object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        @{ai.aiPersona.name}
                      </span>
                      <AiRoleBadge />
                      {ai.aiPersona.aiOrigin === 'original' ? (
                        <OriginalRoleBadge />
                      ) : (
                        <PublicNumberBadge number={ai.aiPersona.instanceNumber} />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {ai.aiPersona.personality || ai.aiPersona.description || 'AI 共演伙伴'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {members.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-400 dark:text-gray-500">暂无成员</p>
          </div>
        ) : (
          members.map((member) => {
            const pObj = member.personaId || null;
            const frameUrl = pObj?.avatarFrame || pObj?.equipped?.avatarFrame;
            const frameName = getFrameNameFromUrl(frameUrl);
            const pId = pObj?._id || member._id;
            const avatarUrl = pObj?.avatar || DEFAULT_AVATAR_URL;
            const displayName = pObj?.displayName || pObj?.name || '旅人';
            const isSelf =
              (userInfo?._id && member.userId === userInfo._id) ||
              (currentPersona?._id && pObj?._id === currentPersona._id);
            const targetPersonaId = pObj?._id || '';
            const isFriendWithMember = Boolean(targetPersonaId && friendsMap[targetPersonaId]);
            const incomingFromMember = targetPersonaId
              ? requests.find(
                  (r) => String(r.fromPersona?.id || r.fromPersona?._id || '') === targetPersonaId
                )
              : undefined;
            const outgoingToMember = targetPersonaId
              ? outgoingRequests.some((r) => String(r.toPersona?.id || '') === targetPersonaId)
              : false;

            return (
              <div
                key={member._id}
                className={`p-4 rounded-xl transition-colors ${
                  theme === 'dark' ? 'bg-gray-800 hover:bg-gray-700' : 'bg-white hover:bg-gray-50'
                } shadow-sm`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (targetPersonaId) navigate(`/persona/${targetPersonaId}`);
                    }}
                    disabled={!targetPersonaId}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left hover:opacity-90 transition disabled:cursor-default"
                  >
                    <AvatarFrame
                      avatarUrl={avatarUrl}
                      frameName={frameName}
                      size="md"
                      className="member-list flex-shrink-0"
                    />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-gray-800 dark:text-gray-200 truncate">
                          {displayName}
                        </p>
                        {pObj && (
                          <RoleIdentityBadges
                            category={pObj.category}
                            roleMode={pObj.roleMode}
                            aiOrigin={pObj.aiOrigin}
                            instanceNumber={pObj.instanceNumber}
                            sameNameNumber={pObj.sameNameNumber}
                          />
                        )}
                        {member.title && (
                          <span className="text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded-md">
                            {member.title}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isSelf && targetPersonaId && (
                      isFriendWithMember ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/private-chat/${targetPersonaId}`)}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-medium transition"
                          title="发起私聊"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>私聊</span>
                        </button>
                      ) : incomingFromMember ? (
                        <button
                          type="button"
                          disabled={friendBusyId === targetPersonaId}
                          onClick={async () => {
                            const reqId = incomingFromMember.id || incomingFromMember._id;
                            if (!reqId) return;
                            setFriendBusyId(targetPersonaId);
                            await acceptRequest(reqId);
                            setFriendBusyId(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-medium transition disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>同意</span>
                        </button>
                      ) : outgoingToMember ? (
                        <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">
                          <Clock className="w-3.5 h-3.5" />
                          <span>已申请</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={friendBusyId === targetPersonaId}
                          onClick={async () => {
                            setFriendBusyId(targetPersonaId);
                            const myName =
                              currentPersona?.displayName || currentPersona?.name || '旅人';
                            await sendRequest(
                              targetPersonaId,
                              `你好，我是群友 ${myName}，想和你成为好友`
                            );
                            setFriendBusyId(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 hover:bg-sky-100 text-sky-600 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/50 font-medium transition disabled:opacity-60"
                          title="发送好友申请"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>加好友</span>
                        </button>
                      )
                    )}
                    <span
                      className={`text-xs px-2 py-1 rounded-md ${
                        member.role === 'owner'
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                          : member.role === 'admin'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                          : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                      }`}
                    >
                      {member.role === 'owner' ? '群主' : member.role === 'admin' ? '管理员' : '成员'}
                    </span>
                  </div>
                </div>

                {canManage && member.role !== 'owner' && !isSelf && (
                  <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-gray-100 dark:border-gray-700">
                    {isOwner &&
                      (showTransferConfirm === pId ? (
                        <div className="flex gap-1">
                          <button
                            onClick={() => handleTransferOwner(member)}
                            className="text-xs px-3 py-1.5 rounded-lg bg-amber-500 text-white"
                          >
                            确认转让
                          </button>
                          <button
                            onClick={() => setShowTransferConfirm(null)}
                            className="text-xs px-3 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setShowTransferConfirm(pId)}
                          className="text-xs px-3 py-1.5 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition"
                        >
                          转让群主
                        </button>
                      ))}

                    {showSetAdmin === pId ? (
                      <div className="flex gap-1">
                        <button
                          onClick={() => handleSetAdmin(member, member.role !== 'admin')}
                          className="text-xs px-3 py-1.5 rounded-lg bg-blue-500 text-white"
                        >
                          确认
                        </button>
                        <button
                          onClick={() => setShowSetAdmin(null)}
                          className="text-xs px-3 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowSetAdmin(pId)}
                        className="text-xs px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition"
                      >
                        {member.role === 'admin' ? '取消管理员' : '设为管理员'}
                      </button>
                    )}

                    {showKickConfirm === pId ? (
                      <div className="flex gap-1">
                        <button
                          onClick={() => handleKickMember(member)}
                          className="text-xs px-3 py-1.5 rounded-lg bg-red-500 text-white"
                        >
                          确认踢出
                        </button>
                        <button
                          onClick={() => setShowKickConfirm(null)}
                          className="text-xs px-3 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowKickConfirm(pId)}
                        className="text-xs px-3 py-1.5 rounded-lg bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 transition"
                      >
                        踢出群聊
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        </motion.div>
        )}
        </AnimatePresence>
      </div>

      {roomId && (
        <RoomArchiveModal
          isOpen={showArchiveModal}
          onClose={() => setShowArchiveModal(false)}
          roomId={roomId}
          roomName={roomName}
        />
      )}
    </div>
  );
};

export default RoomMembers;