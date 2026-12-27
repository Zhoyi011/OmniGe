import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useResponsive } from '../../hooks/useResponsive';
import { useAppData } from '../../contexts/appDataContextShared';
import { roomApi, type Room } from '../../services/api';
import { mapDbRoom } from '../../services/mappers';
import { supabase } from '../../lib/supabase';
import SmartBackButton from '../common/SmartBackButton';
import { useSmartBack } from '../../hooks/useSmartBack';
import BannedWordsPanel from './BannedWordsPanel';
import GroupSensitiveMediaPanel from './GroupSensitiveMediaPanel';
import { mediaCacheService } from '../../services/mediaCacheService';

interface Member {
  _id: string;
  userId: string;
  personaId: {
    _id: string;
    name: string;
    avatar?: string;
  };
  role: 'owner' | 'admin' | 'member';
  nickname: string;
  title: string;
  joinedAt: string;
}

const RoomSettings = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { goBack } = useSmartBack(roomId ? `/chat/${roomId}` : '/chat');
  const { isMobile } = useResponsive();
  const { userInfo } = useAppData();
  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [showTitleModal, setShowTitleModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [activeTab, setActiveTab] = useState<'basic' | 'members' | 'pending' | 'moderation'>('basic');
  const [pendingCount, setPendingCount] = useState(0);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    announcement: '',
    isPublic: true,
    requireApproval: true,
    bannedWords: [] as string[],
    allowSensitiveImages: false,
  });

  const loadRoomData = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    try {
      const [{ data: roomRow }, { data: memberRows }, { count: pendCount }] = await Promise.all([
        supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
        supabase
          .from('room_members')
          .select(
            'id, user_id, role, title, joined_at, personas:persona_id(id, name, display_name, avatar_url)'
          )
          .eq('room_id', roomId)
          .eq('status', 'active')
          .order('joined_at', { ascending: true }),
        supabase
          .from('room_members')
          .select('id', { count: 'exact', head: true })
          .eq('room_id', roomId)
          .eq('status', 'pending'),
      ]);

      if (roomRow) {
        const mapped = mapDbRoom(roomRow as Record<string, unknown>);
        setRoom(mapped);
        setFormData({
          name: mapped.name || '',
          description: mapped.description || '',
          announcement: mapped.announcement || '',
          isPublic: mapped.isPublic !== false,
          requireApproval: mapped.requireApproval !== false,
          bannedWords: Array.isArray(mapped.bannedWords) ? mapped.bannedWords : [],
          allowSensitiveImages: Boolean(mapped.allowSensitiveImages),
        });
      }

      type RawRoomMemberRow = {
        id?: unknown;
        user_id?: unknown;
        role?: string;
        title?: unknown;
        joined_at?: unknown;
        personas?: {
          id?: unknown;
          name?: string;
          display_name?: string;
          avatar_url?: string | null;
        } | null;
      };

      setMembers(
        ((memberRows || []) as unknown as RawRoomMemberRow[]).map((row) => ({
          _id: String(row.id),
          userId: String(row.user_id || ''),
          personaId: {
            _id: String(row.personas?.id || ''),
            name: String(row.personas?.display_name || row.personas?.name || '未知角色'),
            avatar: row.personas?.avatar_url || undefined,
          },
          role: (row.role as Member['role']) || 'member',
          nickname: String(row.personas?.display_name || row.personas?.name || ''),
          title: String(row.title || ''),
          joinedAt: String(row.joined_at),
        }))
      );
      setPendingCount(pendCount || 0);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载群管理数据失败');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadRoomData();
      }
    });
    return () => {
      active = false;
    };
  }, [loadRoomData]);

  const handleSave = async () => {
    if (!roomId || !formData.name.trim()) {
      toast.error('请输入群名称');
      return;
    }
    setSaving(true);
    try {
      const res = await roomApi.updateSettings(roomId, formData);
      setRoom(res.room);
      toast.success('保存成功');
      goBack();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSetTitle = async () => {
    if (!selectedMember) return;
    try {
      const { error } = await supabase
        .from('room_members')
        .update({ title: newTitle.trim() })
        .eq('id', selectedMember._id);
      if (error) throw error;

      setMembers((prev) =>
        prev.map((m) => (m._id === selectedMember._id ? { ...m, title: newTitle.trim() } : m))
      );
      toast.success('头衔设置成功');
      setShowTitleModal(false);
      setNewTitle('');
      setSelectedMember(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '设置头衔失败');
    }
  };

  const handleKickMember = async (memberId: string, username: string) => {
    try {
      const { error } = await supabase.from('room_members').delete().eq('id', memberId);
      if (error) throw error;
      setMembers((prev) => prev.filter((m) => m._id !== memberId));
      toast.success(`已将 ${username} 移出群聊`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '移除成员失败');
    }
  };

  const handleSetAdmin = async (memberId: string, _username: string, isAdminTarget: boolean) => {
    try {
      const nextRole = isAdminTarget ? 'admin' : 'member';
      const { error } = await supabase
        .from('room_members')
        .update({ role: nextRole })
        .eq('id', memberId);
      if (error) throw error;

      setMembers((prev) =>
        prev.map((m) => (m._id === memberId ? { ...m, role: nextRole } : m))
      );
      toast.success(isAdminTarget ? '已设为管理员' : '已取消管理员权限');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '更新权限失败');
    }
  };

  const getRoleBadge = (role: string) => {
    if (role === 'owner') {
      return <span className="bg-amber-100 text-amber-700 text-xs px-2 py-0.5 rounded-full">群主</span>;
    }
    if (role === 'admin') {
      return <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full">管理员</span>;
    }
    return <span className="bg-gray-100 text-gray-600 text-xs px-2 py-0.5 rounded-full">成员</span>;
  };

  const myMemberRows = members.filter((m) => m.userId === userInfo?._id);
  const isOwner =
    myMemberRows.some((m) => m.role === 'owner') || room?.creatorUserId === userInfo?._id;
  const isAdmin = isOwner || myMemberRows.some((m) => m.role === 'admin');

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center">
        <div className="text-gray-400">加载中...</div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="bg-white/80 backdrop-blur-xl border-b border-gray-100 px-4 py-3 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <SmartBackButton
            fallback={roomId ? `/chat/${roomId}` : '/chat'}
            variant="ghost"
            title="返回"
            ariaLabel="返回"
          />
          <h1 className="text-xl font-bold flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent">
            群管理
          </h1>
        </div>
      </div>

      <div className="bg-white border-b border-gray-100 px-4">
        <div className="flex gap-4">
          <button
            onClick={() => setActiveTab('basic')}
            className={`py-3 text-sm font-medium transition relative ${
              activeTab === 'basic' ? 'text-emerald-600' : 'text-gray-500'
            }`}
          >
            基本设置
            {activeTab === 'basic' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600"></div>
            )}
          </button>
          <button
            onClick={() => setActiveTab('members')}
            className={`py-3 text-sm font-medium transition relative ${
              activeTab === 'members' ? 'text-emerald-600' : 'text-gray-500'
            }`}
          >
            成员管理
            {activeTab === 'members' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600"></div>
            )}
          </button>
          {(isOwner || isAdmin) && (
            <button
              onClick={() => setActiveTab('pending')}
              className={`py-3 text-sm font-medium transition relative ${
                activeTab === 'pending' ? 'text-emerald-600' : 'text-gray-500'
              }`}
            >
              待审核
              {pendingCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-red-500 text-white rounded-full">
                  {pendingCount}
                </span>
              )}
              {activeTab === 'pending' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600"></div>
              )}
            </button>
          )}
          {(isOwner || isAdmin) && (
            <button
              onClick={() => setActiveTab('moderation')}
              className={`py-3 text-sm font-medium transition relative whitespace-nowrap ${
                activeTab === 'moderation' ? 'text-emerald-600' : 'text-gray-500'
              }`}
            >
              敏感词 ({formData.bannedWords.length})
              {activeTab === 'moderation' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600"></div>
              )}
            </button>
          )}
        </div>
      </div>

      <div className={`${isMobile ? 'p-3' : 'p-4'} space-y-4`}>
        {activeTab === 'basic' && (
          <>
            <div className="bg-white rounded-2xl shadow p-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">群名称</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition"
                placeholder="群名称"
              />
            </div>

            <div className="bg-white rounded-2xl shadow p-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">群描述</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition resize-none"
                rows={3}
                placeholder="简单介绍一下这个群..."
              />
            </div>

            <div className="bg-white rounded-2xl shadow p-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">群公告</label>
              <textarea
                value={formData.announcement}
                onChange={(e) => setFormData({ ...formData, announcement: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition resize-none"
                rows={3}
                placeholder="群公告..."
              />
              <p className="text-xs text-gray-400 mt-2">公告会显示在聊天室顶部</p>
            </div>

            <div className="bg-white rounded-2xl shadow p-5">
              <h3 className="font-medium text-gray-800 mb-4">入群设置</h3>
              <div className="space-y-4">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <span className="text-gray-700">公开群组</span>
                    <p className="text-xs text-gray-400 mt-0.5">公开后可在搜索中被找到</p>
                  </div>
                  <button
                    onClick={() => setFormData({ ...formData, isPublic: !formData.isPublic })}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-200 ${
                      formData.isPublic ? 'bg-gradient-to-r from-emerald-500 to-teal-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-all duration-200 ${
                        formData.isPublic ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <span className="text-gray-700">需要审核</span>
                    <p className="text-xs text-gray-400 mt-0.5">开启后新成员需要管理员审核才能加入</p>
                  </div>
                  <button
                    onClick={() => setFormData({ ...formData, requireApproval: !formData.requireApproval })}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-200 ${
                      formData.requireApproval ? 'bg-gradient-to-r from-emerald-500 to-teal-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-all duration-200 ${
                        formData.requireApproval ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>
              </div>
            </div>

            <button
              onClick={handleSave}
              disabled={saving}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-medium hover:from-emerald-600 hover:to-teal-700 transition disabled:opacity-50 shadow-md"
            >
              {saving ? '保存中...' : '保存设置'}
            </button>
          </>
        )}

        {activeTab === 'moderation' && (
          <div className="space-y-4">
            <BannedWordsPanel
              words={formData.bannedWords}
              canManage={isOwner || isAdmin}
              saving={saving}
              onChange={(nextWords) => setFormData((prev) => ({ ...prev, bannedWords: nextWords }))}
              onSave={async (nextWords) => {
                if (!roomId) return;
                setSaving(true);
                try {
                  const res = await roomApi.updateSettings(roomId, { bannedWords: nextWords });
                  setRoom(res.room);
                  setFormData((prev) => ({
                    ...prev,
                    bannedWords: Array.isArray(res.room?.bannedWords) ? res.room.bannedWords : nextWords,
                  }));
                  window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'rooms' } }));
                  toast.success('敏感词配置已保存');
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
              onChange={(nextEnabled) =>
                setFormData((prev) => ({ ...prev, allowSensitiveImages: nextEnabled }))
              }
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
          </div>
        )}

        {activeTab === 'members' && (
          <div className="bg-white rounded-2xl shadow overflow-hidden">
            <div className="p-4 border-b border-gray-100 bg-gray-50">
              <h3 className="font-medium text-gray-800">成员列表</h3>
              <p className="text-xs text-gray-400 mt-1">共 {members.length} 位成员</p>
            </div>
            <div className="divide-y divide-gray-100">
              {members.map((member) => (
                <div key={member._id} className="p-4 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white font-bold shadow-sm">
                    {member.personaId?.name?.charAt(0) || '?'}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-gray-800">{member.personaId?.name}</span>
                      {getRoleBadge(member.role)}
                      {member.title && (
                        <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                          {member.title}
                        </span>
                      )}
                    </div>
                  </div>

                  {isOwner && member.role !== 'owner' && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleSetAdmin(member._id, member.personaId?.name || '该角色', member.role !== 'admin')}
                        className="text-xs text-blue-500 hover:text-blue-600"
                      >
                        {member.role === 'admin' ? '取消管理' : '设为管理'}
                      </button>
                      <button
                        onClick={() => {
                          setSelectedMember(member);
                          setNewTitle(member.title || '');
                          setShowTitleModal(true);
                        }}
                        className="text-xs text-gray-500 hover:text-emerald-600"
                      >
                        头衔
                      </button>
                      <button
                        onClick={() => handleKickMember(member._id, member.personaId?.name || '该角色')}
                        className="text-xs text-red-500 hover:text-red-600"
                      >
                        踢出
                      </button>
                    </div>
                  )}

                  {isAdmin && !isOwner && member.role !== 'owner' && member.role !== 'admin' && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setSelectedMember(member);
                          setNewTitle(member.title || '');
                          setShowTitleModal(true);
                        }}
                        className="text-xs text-gray-500 hover:text-emerald-600"
                      >
                        头衔
                      </button>
                      <button
                        onClick={() => handleKickMember(member._id, member.personaId?.name || '该角色')}
                        className="text-xs text-red-500 hover:text-red-600"
                      >
                        踢出
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'pending' && (
          <button
            onClick={() => navigate(`/room/${roomId}/pending`)}
            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-medium hover:from-emerald-600 hover:to-teal-700 transition shadow-md flex items-center justify-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            查看待审核申请 ({pendingCount})
          </button>
        )}
      </div>

      {showTitleModal && selectedMember && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center z-50 p-4"
          onClick={() => {
            setShowTitleModal(false);
            setSelectedMember(null);
          }}
        >
          <div
            className="bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl shadow-sky-900/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-2 bg-gradient-to-r from-sky-400 to-blue-500"></div>
            <div className="p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-bold text-slate-800">
                  设置 {selectedMember.personaId?.name} 的头衔
                </h3>
                <button
                  onClick={() => {
                    setShowTitleModal(false);
                    setSelectedMember(null);
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="输入头衔（例如：元老、活跃分子）"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 outline-none transition mb-2 text-sm text-slate-800 placeholder-slate-400"
                maxLength={20}
              />
              <p className="text-xs text-slate-400 mb-6">头衔会显示在成员列表中</p>

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowTitleModal(false);
                    setSelectedMember(null);
                  }}
                  className="flex-1 px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-100 transition text-xs font-semibold cursor-pointer"
                >
                  取消
                </button>
                <button
                  onClick={handleSetTitle}
                  className="flex-1 bg-sky-500 hover:bg-sky-600 text-white px-4 py-2.5 rounded-xl transition shadow-md shadow-sky-500/20 text-xs font-bold cursor-pointer"
                >
                  确认设置
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoomSettings;