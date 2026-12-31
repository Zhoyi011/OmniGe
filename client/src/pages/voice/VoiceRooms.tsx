// client/src/pages/voice/VoiceRooms.tsx
// 万物阁语音房大厅：统一万物阁清新蓝白/深色设计语言，支持三端响应式、分类检索、观影控播预设与一键开播

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ChevronRight,
  Film,
  Gamepad2,
  Globe,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Music,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';
import { voiceApi, type VoiceRoom } from '../../services/api';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { filterRoomsExcludingIds } from '../../utils/musicPavilionHelpers';
import { createCardMountMotionProps } from '../../utils/cardMotion';
import { ROOM_TRANSITION_EASE } from '../../utils/roomTransitionHelpers';
import { MediaRoomsGridSkeleton } from '../../components/common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';
import type { WatchControlMode } from '../../services/voiceTypes';

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const obj = url as { image?: unknown; name?: unknown };
    urlStr = typeof obj.image === 'string' ? obj.image : typeof obj.name === 'string' ? obj.name : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const CATEGORIES = [
  { id: 'all', label: '全部', icon: Sparkles },
  { id: 'chat', label: '聊天闲谈', icon: MessageSquare },
  { id: 'music', label: '音乐会', icon: Music },
  { id: 'rp', label: '语C房', icon: Sparkles },
  { id: 'game', label: '开黑房', icon: Gamepad2 },
  { id: 'study', label: '自习室', icon: BookOpen },
] as const;

export const VoiceRooms: React.FC = () => {
  const navigate = useNavigate();
  const { currentPersona } = useAppData();
  const { requestEnterRoom } = useActiveRoom();

  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // 创建表单状态
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [category, setCategory] = useState<'chat' | 'music' | 'game' | 'study' | 'rp'>('chat');
  const [isPublic, setIsPublic] = useState(true);
  const [watchControlMode, setWatchControlMode] = useState<WatchControlMode>('host_only');
  const [creating, setCreating] = useState(false);

  const fetchRooms = async () => {
    try {
      setLoading(true);
      const data = await voiceApi.getRooms();
      setRooms(data);
    } catch (err: unknown) {
      console.error('获取语音房列表失败:', err);
      toast.error('获取语音房间列表失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const closedIds = new Set<string>();

    const fetchAndSync = async () => {
      try {
        const data = await voiceApi.getRooms();
        if (!cancelled) {
          setRooms(filterRoomsExcludingIds(data, closedIds));
        }
      } catch (err: unknown) {
        console.error('获取语音房列表失败:', err);
        if (!cancelled) toast.error('获取语音房间列表失败');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchAndSync();

    const handleRoomClosed = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; roomType?: string }>).detail;
      if (!detail?.roomId) return;
      if (detail.roomType && detail.roomType !== 'voice_room') return;
      closedIds.add(detail.roomId);
      setRooms((prev) => prev.filter((r) => r._id !== detail.roomId));
    };

    const handleMemberLeft = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; roomType?: string }>).detail;
      if (detail?.roomType && detail.roomType !== 'voice_room') return;
      if (!cancelled) void fetchAndSync();
    };

    const handleVisibilityOrOnline = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!cancelled) void fetchAndSync();
    };

    window.addEventListener('omnige:room-closed', handleRoomClosed);
    window.addEventListener('omnige:voice-room-closed', handleRoomClosed);
    window.addEventListener('omnige:room-member-left', handleMemberLeft);
    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    if (!isSupabaseConfigured) {
      return () => {
        cancelled = true;
        window.removeEventListener('omnige:room-closed', handleRoomClosed);
        window.removeEventListener('omnige:voice-room-closed', handleRoomClosed);
        window.removeEventListener('omnige:room-member-left', handleMemberLeft);
        window.removeEventListener('online', handleVisibilityOrOnline);
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      };
    }

    const channel = supabase
      .channel('voice-rooms-lobby')
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'voice_rooms' },
        (payload) => {
          const oldRow = payload.old as Record<string, unknown> | null;
          const deletedId = oldRow?.id ? String(oldRow.id) : '';
          if (deletedId) {
            closedIds.add(deletedId);
            setRooms((prev) => prev.filter((r) => r._id !== deletedId));
          } else if (!cancelled) {
            void fetchAndSync();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'voice_rooms' },
        (payload) => {
          const updated = payload.new as Record<string, unknown> | null;
          const updatedId = updated?.id ? String(updated.id) : '';
          if (updatedId && updated?.is_active === false) {
            closedIds.add(updatedId);
            setRooms((prev) => prev.filter((r) => r._id !== updatedId));
            return;
          }
          if (!cancelled) void fetchAndSync();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'voice_rooms' },
        () => {
          if (!cancelled) void fetchAndSync();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && !cancelled) {
          void fetchAndSync();
        }
      });

    return () => {
      cancelled = true;
      window.removeEventListener('omnige:room-closed', handleRoomClosed);
      window.removeEventListener('omnige:voice-room-closed', handleRoomClosed);
      window.removeEventListener('omnige:room-member-left', handleMemberLeft);
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      void supabase.removeChannel(channel);
    };
  }, []);

  const filteredRooms = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rooms.filter((r) => {
      if (activeCategory !== 'all' && r.category !== activeCategory) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.creatorName.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, rooms, searchText]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPersona) {
      toast.error('请先选择或创建一个角色后再创建语音房');
      return;
    }
    if (!roomName.trim()) {
      toast.error('房间名称不能为空');
      return;
    }

    try {
      setCreating(true);
      const newRoom = await voiceApi.createRoom({
        name: roomName.trim(),
        description: roomDesc.trim(),
        category,
        isPublic,
        personaId: currentPersona._id,
        watchControlMode,
      });
      toast.success('语音房已开启');
      setIsCreateModalOpen(false);
      setRoomName('');
      setRoomDesc('');
      setCategory('chat');
      setIsPublic(true);
      setWatchControlMode('host_only');
      requestEnterRoom(
        { type: 'voice_room', roomId: newRoom._id, roomName: newRoom.name },
        () => navigate(`/voice-room/${newRoom._id}`)
      );
    } catch (err: unknown) {
      console.error('创建语音房出错:', err);
      toast.error(err instanceof Error ? err.message : '创建语音房失败');
    } finally {
      setCreating(false);
    }
  };

  const getCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'music':
        return <Music className="w-3.5 h-3.5" />;
      case 'game':
        return <Gamepad2 className="w-3.5 h-3.5" />;
      case 'study':
        return <BookOpen className="w-3.5 h-3.5" />;
      case 'rp':
        return <Sparkles className="w-3.5 h-3.5" />;
      default:
        return <MessageSquare className="w-3.5 h-3.5" />;
    }
  };

  const getCategoryLabel = (cat: string) => {
    switch (cat) {
      case 'music':
        return '音乐会';
      case 'game':
        return '开黑房';
      case 'study':
        return '自习室';
      case 'rp':
        return '语C房';
      default:
        return '聊天闲谈';
    }
  };

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-gradient-to-br from-[#f8fafc] via-[#f0f9ff] to-[#eff6ff] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] flex flex-col"
    >
      {/* 顶部标题栏：统一万物阁风格 */}
      <header className="sticky top-0 z-20 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border-b border-sky-100 dark:border-slate-800 px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SmartBackButton
              fallback="/chat"
              variant="glass"
              className="!rounded-xl !bg-sky-50 dark:!bg-slate-800 !border-sky-100 dark:!border-slate-700 hover:!bg-sky-100 dark:hover:!bg-slate-700 min-w-[40px] min-h-[40px]"
              iconClassName="w-5 h-5 text-slate-600 dark:text-slate-300"
              title="返回聊天"
              ariaLabel="返回聊天"
            />
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <Mic className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 truncate">
                万物阁语音房
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                声网实时连麦 · 多人同步观影 · 共享音乐
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentPersona && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-50/80 dark:bg-slate-800 border border-sky-100 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                <AvatarFrame
                  avatarUrl={currentPersona.avatar || ''}
                  frameName={getFrameNameFromUrl(
                    currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame
                  )}
                  size="sm"
                />
                <span className="truncate max-w-[120px]">
                  {currentPersona.displayName || currentPersona.name}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={fetchRooms}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
              title="刷新房间列表"
              aria-label="刷新房间列表"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sky-500' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 active:scale-95 text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>创建房间</span>
            </button>
          </div>
        </div>
      </header>

      {/* 搜索与分类栏 */}
      <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                      : 'bg-white/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 border-sky-100 dark:border-slate-800 hover:border-sky-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="搜索房间名或房主..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white/90 dark:bg-slate-900 border border-sky-100 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400"
            />
          </div>
        </div>
      </div>

      {/* 房间网格 */}
      <main className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex-1">
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="voice-rooms-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label="正在加载语音房间"
          >
            <span className="sr-only">正在加载语音房间...</span>
            <MediaRoomsGridSkeleton accent="sky" />
          </motion.div>
        ) : filteredRooms.length === 0 ? (
          <motion.div
            key="voice-rooms-empty"
            {...createListContentSwapMotion().content}
            className="min-h-[45dvh] rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-800 p-8 flex flex-col items-center justify-center text-center shadow-sm"
          >
            <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-900/30 border border-sky-100 dark:border-sky-800 flex items-center justify-center mb-4">
              <Mic className="w-8 h-8 text-sky-500" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100">
              {rooms.length === 0 ? '暂无开启中的语音房' : '没有匹配的语音房'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md">
              {rooms.length === 0
                ? '创建一个专属语音空间，邀请好友连麦聊天、同步观看 YouTube / B站 视频或共享音乐。'
                : '试试切换分类筛选或清空搜索关键词。'}
            </p>
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="mt-5 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white text-sm font-semibold shadow-sm flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>立即创建语音房</span>
            </button>
          </motion.div>
        ) : (
          <motion.div
            key="voice-rooms-grid"
            {...createListContentSwapMotion().content}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {filteredRooms.map((room, idx) => {
              const isWatching = Boolean(room.state?.watchParty?.enabled && room.state?.watchParty?.videoId);
              return (
                <motion.div
                  key={room._id}
                  {...createCardMountMotionProps({
                    index: idx,
                    step: 0.04,
                    maxDelay: 0.2,
                    duration: 0.26,
                    y: 12,
                    scale: 0.975,
                  })}
                  whileTap={{ scale: 0.985 }}
                  onClick={() =>
                    requestEnterRoom(
                      { type: 'voice_room', roomId: room._id, roomName: room.name },
                      () => navigate(`/voice-room/${room._id}`)
                    )
                  }
                  className="group rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-600 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md transition cursor-pointer"
                >
                  {/* 顶行：零胶囊分隔式纯文本元信息 */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-semibold">
                      {getCategoryIcon(room.category)}
                      <span>
                        {getCategoryLabel(room.category)} · {room.isPublic ? '公开' : '私密'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isWatching && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          <Film className="w-3 h-3" />
                          <span>观影中</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        <span>8麦位</span>
                      </span>
                    </div>
                  </div>

                  {/* 标题与简介 */}
                  <div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors line-clamp-1">
                      {room.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2 min-h-[2.5rem]">
                      {room.description || '欢迎进房连麦畅聊、一起看视频听歌～'}
                    </p>
                  </div>

                  {/* 底部：房主信息 + 进入按钮 */}
                  <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarFrame
                        avatarUrl={room.creatorAvatar || ''}
                        frameName={getFrameNameFromUrl(room.creatorAvatarFrame)}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-400">房主</p>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[140px]">
                          {room.creatorName}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 group-hover:translate-x-0.5 transition-transform">
                      <span>进入房间</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
        </AnimatePresence>
      </main>

      {/* 创建房间弹窗 */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <motion.div
            key="voice-create-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            className="fixed inset-0 z-[8700] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/50 backdrop-blur-sm overscroll-contain touch-none"
          >
            <motion.div
              key="voice-create-dialog"
              initial={{ opacity: 0, y: 26, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-700 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)] touch-auto"
            >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-sky-50/60 dark:bg-slate-800/60 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                创建万物阁语音房
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="p-5 space-y-4 max-h-[80dvh] overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  房间名称 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="给语音房起个温柔好记的名字..."
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  房间公告 / 介绍（选填）
                </label>
                <textarea
                  maxLength={200}
                  value={roomDesc}
                  onChange={(e) => setRoomDesc(e.target.value)}
                  placeholder="欢迎进来连麦聊天、一起看番听歌～"
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400 h-20 resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  房间分类
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {(['chat', 'music', 'rp', 'game', 'study'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`py-2 px-1 rounded-xl border flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                        category === cat
                          ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {getCategoryIcon(cat)}
                      <span className="text-[11px]">{getCategoryLabel(cat)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  同步观影控播权限
                </label>
                <select
                  value={watchControlMode}
                  onChange={(e) => setWatchControlMode(e.target.value as WatchControlMode)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-sky-400"
                >
                  <option value="host_only">仅房主可点（最稳妥防误触）</option>
                  <option value="host_and_admin">房主和房管可点</option>
                  <option value="host_admin_speaker">房主、房管和麦上成员可点</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5">
                  {isPublic ? (
                    <Globe className="w-4 h-4 text-sky-500" />
                  ) : (
                    <Lock className="w-4 h-4 text-amber-500" />
                  )}
                  <div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {isPublic ? '公开房间' : '私密房间'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {isPublic ? '所有人可在大厅浏览并加入' : '仅可通过房间链接进入'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPublic}
                  aria-label={isPublic ? '切换为私密房间' : '切换为公开房间'}
                  onClick={() => setIsPublic(!isPublic)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                    isPublic ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <div
                    className={`bg-white w-5 h-5 rounded-full shadow transition-transform ${
                      isPublic ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creating ? '开启中...' : '确认开播'}</span>
                </button>
              </div>
            </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default VoiceRooms;
