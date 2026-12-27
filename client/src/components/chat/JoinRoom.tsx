import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Clock, CheckCircle2, MessageSquare } from 'lucide-react';
import { personaApi, type Persona } from '../../services/personaApi';
import { mapDbRoom } from '../../services/mappers';
import type { Room } from '../../services/roomApi';
import { supabase } from '../../lib/supabase';
import { useAppData } from '../../contexts/appDataContextShared';
import SmartBackButton from '../common/SmartBackButton';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { p2pHistorySync } from '../../services/p2pHistorySync';
import { dispatchRoomJoinRequestFcmPush } from '../../services/fcmPushDispatch';

interface MyMembershipState {
  id: string;
  status: 'active' | 'pending' | 'rejected';
  personaId?: string | null;
  role?: 'owner' | 'admin' | 'member';
  applicationMessage?: string;
}

interface RawMyMemberRow {
  id: unknown;
  status?: string | null;
  role?: string | null;
  persona_id?: unknown;
  application_message?: string | null;
}

const JoinRoom = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { refreshRooms } = useAppData();
  const [room, setRoom] = useState<Room | null>(null);
  const [message, setMessage] = useState('');
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [selectedPersona, setSelectedPersona] = useState('');
  const [memberships, setMemberships] = useState<MyMembershipState[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showPersonaSelect, setShowPersonaSelect] = useState(false);

  const loadRoomAndPersonas = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const [{ data: roomRow, error: roomErr }, myPersonas] = await Promise.all([
        supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
        personaApi.getMyPersonas(),
      ]);
      if (roomErr) throw roomErr;
      if (roomRow) {
        setRoom(mapDbRoom(roomRow as Record<string, unknown>));
      }

      let loadedMemberships: MyMembershipState[] = [];
      if (roomId && user) {
        const { data: myMemberRows, error: memErr } = await supabase
          .from('room_members')
          .select('id, status, role, persona_id, application_message')
          .eq('room_id', roomId)
          .eq('user_id', user.id);

        if (memErr) throw memErr;

        loadedMemberships = ((myMemberRows || []) as unknown as RawMyMemberRow[]).map((row) => ({
          id: String(row.id),
          status: (row.status as MyMembershipState['status']) || 'pending',
          personaId: row.persona_id ? String(row.persona_id) : null,
          role: (row.role as MyMembershipState['role']) || 'member',
          applicationMessage: row.application_message ? String(row.application_message) : '',
        }));
        setMemberships(loadedMemberships);
      } else {
        setMemberships([]);
      }

      const approved = myPersonas.filter((p) => p.status === 'approved');
      setPersonas(approved);
      if (approved.length > 0) {
        setSelectedPersona((prev) => {
          if (prev && approved.some((p) => p._id === prev)) return prev;
          const activeSet = new Set(
            loadedMemberships
              .filter((m) => m.status === 'active' && m.personaId)
              .map((m) => m.personaId as string)
          );
          const pendingSet = new Set(
            loadedMemberships
              .filter((m) => m.status === 'pending' && m.personaId)
              .map((m) => m.personaId as string)
          );
          // 优先默认选中尚未入群且未在审核中的角色，方便快速申请新角色入群
          const firstUnjoined = approved.find(
            (p) => !activeSet.has(p._id) && !pendingSet.has(p._id)
          );
          return (firstUnjoined || approved[0])._id;
        });
      }
    } catch (error: unknown) {
      console.error('加载失败:', error);
      toast.error(error instanceof Error ? error.message : '加载群组信息失败');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadRoomAndPersonas();
      }
    });
    return () => {
      active = false;
    };
  }, [loadRoomAndPersonas]);

  const getSelectedPersona = () => personas.find((p) => p._id === selectedPersona);

  const selectedMembership = selectedPersona
    ? memberships.find((m) => m.personaId === selectedPersona) || null
    : null;

  const isAlreadyRoomMember = memberships.some((m) => m.status === 'active');
  const isRoomManagerUser = memberships.some(
    (m) => m.status === 'active' && (m.role === 'owner' || m.role === 'admin')
  );

  const getPersonaRoomStatusBadge = (personaId: string) => {
    const match = memberships.find((m) => m.personaId === personaId);
    if (!match) return null;
    if (match.status === 'active') {
      return (
        <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium shrink-0">
          已入群
        </span>
      );
    }
    if (match.status === 'pending') {
      return (
        <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-medium shrink-0">
          审核中
        </span>
      );
    }
    return (
      <span className="text-[11px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-medium shrink-0">
        曾被拒
      </span>
    );
  };

  const handleApply = async () => {
    if (!roomId) return;
    if (!selectedPersona) {
      toast.error('请选择一个已通过审核的角色');
      return;
    }

    if (selectedMembership?.status === 'active') {
      navigate(`/chat/${roomId}`);
      return;
    }
    if (selectedMembership?.status === 'pending') {
      toast.error('该角色已提交入群申请，正在等待审核');
      return;
    }

    setSubmitting(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('请先登录');

      const needApproval = Boolean(room?.requireApproval) && !isRoomManagerUser;
      const nextStatus = needApproval ? 'pending' : 'active';

      let joinedMemberRowId = '';
      if (selectedMembership?.status === 'rejected') {
        const { error } = await supabase
          .from('room_members')
          .update({
            persona_id: selectedPersona,
            status: needApproval ? 'pending' : 'active',
            application_message: message.trim(),
          })
          .eq('id', selectedMembership.id);
        if (error) throw error;
        joinedMemberRowId = selectedMembership.id;
      } else {
        const { data: insertedRow, error } = await supabase
          .from('room_members')
          .insert({
            room_id: roomId,
            user_id: user.id,
            persona_id: selectedPersona,
            role: 'member',
            status: nextStatus,
            application_message: message.trim(),
          })
          .select('id')
          .single();
        if (error) throw error;
        joinedMemberRowId = insertedRow?.id ? String(insertedRow.id) : '';
      }

      await refreshRooms();
      setMessage('');
      if (needApproval) {
        const applicantPersona = personas.find((p) => p._id === selectedPersona);
        void dispatchRoomJoinRequestFcmPush({
          roomId: roomId || '',
          applicantUserId: user.id,
          applicantName: applicantPersona?.displayName || applicantPersona?.name || '新角色',
          roomName: room?.name,
          isAi: false,
          applicationMessage: message.trim(),
        });
        toast.success('该角色入群申请已提交，等待管理员审核');
        await loadRoomAndPersonas();
      } else {
        if (joinedMemberRowId) {
          void p2pHistorySync.notifyNewMemberJoined(roomId, joinedMemberRowId, {
            isSelfJoin: true,
          });
        }
        toast.success('该角色已成功加入群组！');
        navigate(`/chat/${roomId}`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加入群组失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!selectedMembership) return;
    setSubmitting(true);
    try {
      const { error } = await supabase
        .from('room_members')
        .delete()
        .eq('id', selectedMembership.id);
      if (error) throw error;
      await refreshRooms();
      toast.success('已撤回该角色的入群申请');
      await loadRoomAndPersonas();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '撤回失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 to-sky-50 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center">
        <div className="text-slate-400 dark:text-slate-500">加载中...</div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 to-sky-50 dark:from-slate-950 dark:to-slate-900 p-4 flex flex-col items-center justify-center">
        <p className="text-slate-500 dark:text-slate-400 mb-4">该群组不存在或已被设为私密</p>
        <button
          type="button"
          onClick={() => navigate('/search?tab=room')}
          className="min-h-[44px] px-5 py-2.5 bg-sky-500 text-white rounded-xl text-sm font-semibold"
        >
          返回搜索页
        </button>
      </div>
    );
  }

  const selected = getSelectedPersona();

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 to-sky-50 dark:from-slate-950 dark:to-slate-900 p-4">
      <div className="max-w-md mx-auto">
        <SmartBackButton
          fallback={isAlreadyRoomMember ? `/chat/${roomId}` : '/search?tab=room'}
          variant="ghost"
          showLabel
          label="返回"
          className="mb-4 -ml-2"
        />

        <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-xl border border-slate-200/70 dark:border-slate-800 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-sky-500 to-cyan-500"></div>

          <div className="p-6">
            <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2">
              {isAlreadyRoomMember ? '申请角色加入群组' : '申请加入群组'}
            </h2>

            <div className="bg-gradient-to-r from-sky-50 to-cyan-50 dark:from-sky-950/40 dark:to-cyan-950/30 border border-sky-100 dark:border-sky-800/40 rounded-xl p-4 mb-6">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-slate-800 dark:text-slate-100">{room.name}</p>
                {room.memberCount !== undefined && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    {room.memberCount} 人
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {room.description || '欢迎加入群聊交流'}
              </p>
            </div>

            <div className="mb-5">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                选择要出战/入群的角色 <span className="text-rose-500">*</span>
              </label>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowPersonaSelect(!showPersonaSelect)}
                  className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 flex items-center justify-between hover:border-sky-400 transition"
                >
                  {selected ? (
                    <div className="flex items-center gap-3 min-w-0">
                      {selected.avatar ? (
                        <img
                          src={selected.avatar}
                          alt={selected.displayName || selected.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white text-sm font-bold shrink-0">
                          {(selected.displayName || selected.name || '?').charAt(0)}
                        </div>
                      )}
                      <div className="text-left min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                            {selected.displayName || selected.name}
                          </p>
                          <RoleIdentityBadges
                            category={selected.category}
                            roleMode={selected.roleMode}
                            aiOrigin={selected.aiOrigin}
                            instanceNumber={selected.instanceNumber}
                            sameNameNumber={selected.sameNameNumber}
                          />
                          {getPersonaRoomStatusBadge(selected._id)}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {selected.description}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">请选择可用角色</span>
                  )}
                  <svg
                    className={`w-5 h-5 text-slate-400 transition-transform shrink-0 ${
                      showPersonaSelect ? 'rotate-180' : ''
                    }`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {showPersonaSelect && (
                  <div className="absolute z-10 mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg max-h-64 overflow-y-auto">
                    {personas.length === 0 ? (
                      <div className="p-4 text-center text-slate-500 dark:text-slate-400 text-sm">
                        暂无已通过审核的可用角色
                        <button
                          type="button"
                          onClick={() => navigate('/persona/create')}
                          className="block mx-auto mt-2 text-sky-500 hover:text-sky-600 font-medium"
                        >
                          前往创建或领用角色 →
                        </button>
                      </div>
                    ) : (
                      personas.map((persona) => (
                        <button
                          key={persona._id}
                          type="button"
                          onClick={() => {
                            setSelectedPersona(persona._id);
                            setShowPersonaSelect(false);
                          }}
                          className={`w-full px-4 py-3 flex items-center gap-3 hover:bg-sky-50 dark:hover:bg-slate-800 transition text-left ${
                            selectedPersona === persona._id
                              ? 'bg-sky-50/90 dark:bg-sky-950/40 ring-1 ring-inset ring-sky-300 dark:ring-sky-700'
                              : ''
                          }`}
                        >
                          {persona.avatar ? (
                            <img
                              src={persona.avatar}
                              alt={persona.displayName || persona.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white font-bold shrink-0">
                              {(persona.displayName || persona.name || '?').charAt(0)}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                {persona.displayName || persona.name}
                              </p>
                              <RoleIdentityBadges
                                category={persona.category}
                                roleMode={persona.roleMode}
                                aiOrigin={persona.aiOrigin}
                                instanceNumber={persona.instanceNumber}
                                sameNameNumber={persona.sameNameNumber}
                              />
                              {getPersonaRoomStatusBadge(persona._id)}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                              {persona.description}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
              {personas.length > 1 && (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  支持同一账号将多个角色分别加入同一个群聊，点击上方下拉框可切换要申请的角色。
                </p>
              )}
            </div>

            {selectedMembership?.status === 'active' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-2.5 text-emerald-700 dark:text-emerald-300 text-sm font-medium">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>该角色已正式加入当前群聊</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPersona) {
                      try {
                        localStorage.setItem(`omnige_room_speaker_${roomId}`, selectedPersona);
                      } catch {
                        // ignore
                      }
                    }
                    navigate(`/chat/${roomId}`);
                  }}
                  className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white py-3 rounded-xl font-medium hover:from-sky-600 hover:to-cyan-600 transition shadow-md flex items-center justify-center gap-2"
                >
                  <MessageSquare className="w-4 h-4" />
                  进入群聊
                </button>
              </div>
            ) : selectedMembership?.status === 'pending' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1.5 text-amber-800 dark:text-amber-200">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>该角色的入群申请正在等待群主或管理员审批</span>
                  </div>
                  {selectedMembership.applicationMessage && (
                    <p className="text-xs text-amber-700/80 dark:text-amber-300/80">
                      申请留言：{selectedMembership.applicationMessage}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleWithdraw()}
                  disabled={submitting}
                  className="w-full min-h-[44px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-3 rounded-xl font-medium hover:bg-slate-200 dark:hover:bg-slate-700 transition disabled:opacity-50"
                >
                  {submitting ? '处理中...' : '撤回该角色入群申请'}
                </button>
                {isAlreadyRoomMember && (
                  <button
                    type="button"
                    onClick={() => navigate(`/chat/${roomId}`)}
                    className="w-full min-h-[44px] border border-sky-200 dark:border-sky-800 text-sky-600 dark:text-sky-400 py-2.5 rounded-xl font-medium hover:bg-sky-50 dark:hover:bg-sky-950/30 transition"
                  >
                    使用其他已入群角色返回群聊
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="mb-6">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    申请加入原因 <span className="text-slate-400">(可选)</span>
                  </label>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="说说你为什么想让这个角色加入群组..."
                    className="w-full p-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent resize-none text-base sm:text-sm"
                    rows={3}
                    maxLength={200}
                  />
                  <p className="text-xs text-slate-400 mt-1">{message.length}/200</p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleApply()}
                  disabled={submitting || !selectedPersona}
                  className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white py-3 rounded-xl font-medium hover:from-sky-600 hover:to-cyan-600 transition disabled:opacity-50 shadow-md"
                >
                  {submitting
                    ? '提交中...'
                    : room.requireApproval && !isRoomManagerUser
                    ? '提交该角色入群申请'
                    : '立即加入群聊'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default JoinRoom;