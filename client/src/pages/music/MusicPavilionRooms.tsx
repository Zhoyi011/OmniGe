// client/src/pages/music/MusicPavilionRooms.tsx
// 乐音阁大厅：纯听歌聊天房间列表与创建入口（与星海语音房并列，无连麦/麦位，支持单账号单房切换确认）

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  Disc3,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';
import {
  musicPavilionService,
  type MusicPavilionRoom,
} from '../../services/musicPavilionService';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { filterRoomsExcludingIds, type RoomPermissionMode } from '../../utils/musicPavilionHelpers';
import { createCardMountMotionProps } from '../../utils/cardMotion';
import { ROOM_TRANSITION_EASE } from '../../utils/roomTransitionHelpers';
import { MediaRoomsGridSkeleton } from '../../components/common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  if (typeof url === 'string') return url;
  if (typeof url === 'object') {
    const obj = url as { image?: unknown; name?: unknown };
    return typeof obj.image === 'string'
      ? obj.image
      : typeof obj.name === 'string'
        ? obj.name
        : null;
  }
  return null;
};

export const MusicPavilionRooms: React.FC = () => {
  const navigate = useNavigate();
  const { currentPersona } = useAppData();
  const { requestEnterRoom } = useActiveRoom();

  const [rooms, setRooms] = useState<MusicPavilionRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [musicControlMode, setMusicControlMode] = useState<RoomPermissionMode>('host_and_admin');
  const [volumeControlMode, setVolumeControlMode] = useState<RoomPermissionMode>('host_and_admin');
  const [progressControlMode, setProgressControlMode] =
    useState<RoomPermissionMode>('host_and_admin');
  const [creating, setCreating] = useState(false);

  const loadRooms = async () => {
    try {
      setLoading(true);
      setSetupMissing(false);
      const data = await musicPavilionService.listRooms();
      setRooms(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '获取乐音阁房间失败';
      if (msg.includes('music_pavilion_rooms') || msg.includes('does not exist')) {
        setSetupMissing(true);
      } else {
        toast.error(msg);
      }
      setRooms([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const closedIds = new Set<string>();

    const fetchAndSync = async () => {
      try {
        const data = await musicPavilionService.listRooms();
        if (!cancelled) {
          setSetupMissing(false);
          setRooms(filterRoomsExcludingIds(data, closedIds));
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '获取乐音阁房间失败';
          if (msg.includes('music_pavilion_rooms') || msg.includes('does not exist')) {
            setSetupMissing(true);
          } else {
            toast.error(msg);
          }
          setRooms([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchAndSync();

    const handleRoomClosed = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; roomType?: string }>).detail;
      if (!detail?.roomId) return;
      if (detail.roomType && detail.roomType !== 'music_pavilion') return;
      closedIds.add(detail.roomId);
      setRooms((prev) => prev.filter((r) => r._id !== detail.roomId));
    };

    const handleMemberLeft = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; roomType?: string }>).detail;
      if (detail?.roomType && detail.roomType !== 'music_pavilion') return;
      if (!cancelled) void fetchAndSync();
    };

    const handleVisibilityOrOnline = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!cancelled) void fetchAndSync();
    };

    window.addEventListener('omnige:room-closed', handleRoomClosed);
    window.addEventListener('omnige:music-pavilion-closed', handleRoomClosed);
    window.addEventListener('omnige:room-member-left', handleMemberLeft);
    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    if (!isSupabaseConfigured) {
      return () => {
        cancelled = true;
        window.removeEventListener('omnige:room-closed', handleRoomClosed);
        window.removeEventListener('omnige:music-pavilion-closed', handleRoomClosed);
        window.removeEventListener('omnige:room-member-left', handleMemberLeft);
        window.removeEventListener('online', handleVisibilityOrOnline);
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      };
    }

    const ch = supabase
      .channel('music-pavilion-lobby')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'music_pavilion_rooms' },
        (payload) => {
          if (cancelled) return;
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Record<string, unknown> | null;
            const deletedId = oldRow?.id ? String(oldRow.id) : '';
            if (deletedId) {
              closedIds.add(deletedId);
              setRooms((prev) => prev.filter((r) => r._id !== deletedId));
              return;
            }
          }
          if (payload.eventType === 'UPDATE') {
            const nextRow = payload.new as Record<string, unknown> | null;
            const updatedId = nextRow?.id ? String(nextRow.id) : '';
            if (updatedId && nextRow?.is_active === false) {
              closedIds.add(updatedId);
              setRooms((prev) => prev.filter((r) => r._id !== updatedId));
              return;
            }
          }
          void fetchAndSync();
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
      window.removeEventListener('omnige:music-pavilion-closed', handleRoomClosed);
      window.removeEventListener('omnige:room-member-left', handleMemberLeft);
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      void supabase.removeChannel(ch);
    };
  }, []);

  const filteredRooms = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.creatorName.toLowerCase().includes(q)
    );
  }, [rooms, searchText]);

  const handleEnterRoom = (room: MusicPavilionRoom) => {
    requestEnterRoom(
      { type: 'music_pavilion', roomId: room._id, roomName: room.name },
      () => navigate(`/music-pavilion/${room._id}`)
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPersona) {
      toast.error('请先选择或创建一个角色后再创建乐音阁房间');
      return;
    }
    if (!name.trim()) {
      toast.error('请输入房间名称');
      return;
    }
    try {
      setCreating(true);
      const created = await musicPavilionService.createRoom({
        name: name.trim(),
        description: desc.trim(),
        isPublic,
        personaId: currentPersona._id,
        musicControlMode,
        volumeControlMode,
        progressControlMode,
      });
      setIsCreateOpen(false);
      setName('');
      setDesc('');
      setIsPublic(true);
      setMusicControlMode('host_and_admin');
      setVolumeControlMode('host_and_admin');
      setProgressControlMode('host_and_admin');
      toast.success('乐音阁房间已开启');
      requestEnterRoom(
        { type: 'music_pavilion', roomId: created._id, roomName: created.name },
        () => navigate(`/music-pavilion/${created._id}`)
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '创建乐音阁房间失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-gradient-to-br from-slate-50 via-indigo-50/40 to-cyan-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] flex flex-col"
    >
      <header className="sticky top-0 z-20 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border-b border-indigo-100/80 dark:border-slate-800 px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SmartBackButton
              fallback="/chat"
              variant="glass"
              className="!rounded-xl !bg-indigo-50 dark:!bg-slate-800 !border-indigo-100 dark:!border-slate-700 hover:!bg-indigo-100 dark:hover:!bg-slate-700 min-w-[40px] min-h-[40px]"
              iconClassName="w-5 h-5 text-slate-600 dark:text-slate-300"
              title="返回聊天"
              ariaLabel="返回聊天"
            />
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <Disc3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                乐音阁
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                纯听歌共聊 · 宽屏 MV 与逐行歌词 · 私有待播列表
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
              title="刷新房间列表"
              aria-label="刷新房间列表"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>创建房间</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            不开麦、不上座、不占用语音设备 · 专注同步音乐与角色共聊
          </p>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="搜索乐音阁房间或房主..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white/95 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-indigo-400"
            />
          </div>
        </div>
      </div>

      <main className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex-1">
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="music-rooms-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label="正在加载乐音阁房间"
          >
            <span className="sr-only">正在加载乐音阁房间...</span>
            <MediaRoomsGridSkeleton accent="indigo" />
          </motion.div>
        ) : setupMissing ? (
          <motion.div
            key="music-rooms-setup"
            {...createListContentSwapMotion().content}
            className="min-h-[40dvh] rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-amber-200/80 dark:border-amber-800/60 p-8 flex flex-col items-center justify-center text-center"
          >
            <Disc3 className="w-10 h-10 text-amber-500 mb-3" />
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              尚未初始化乐音阁数据表
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md leading-relaxed">
              请在 Supabase SQL Editor 中执行最新迁移脚本 `20261225_music_pavilion_and_multi_persona.sql` 后刷新页面。
            </p>
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="mt-5 min-h-[42px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
            >
              重新检测
            </button>
          </motion.div>
        ) : filteredRooms.length === 0 ? (
          <motion.div
            key="music-rooms-empty"
            {...createListContentSwapMotion().content}
            className="min-h-[45dvh] rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 p-8 flex flex-col items-center justify-center text-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center mb-4">
              <Disc3 className="w-7 h-7 text-indigo-500" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {rooms.length === 0 ? '暂无开启中的乐音阁' : '没有匹配的乐音阁房间'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md">
              {rooms.length === 0
                ? '新建一间听歌房，与同好共享 MV 画面、同步歌词、待播歌单与角色对话。'
                : '试试清空搜索关键词或刷新房间列表。'}
            </p>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="mt-5 min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>创建第一间乐音阁</span>
            </button>
          </motion.div>
        ) : (
          <motion.div
            key="music-rooms-grid"
            {...createListContentSwapMotion().content}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {filteredRooms.map((room, idx) => {
              const currentTrack =
                room.state.currentIndex >= 0
                  ? room.state.queue[room.state.currentIndex]
                  : null;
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
                  onClick={() => handleEnterRoom(room)}
                  className="group rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-600 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {room.isPublic ? '公开' : '私密'} ·{' '}
                      {room.state.loopMode === 'single' ? '单曲循环' : '列表循环'}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {room.state.activePersonas.length} 角色
                    </span>
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                      {room.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 min-h-[2.5rem]">
                      {currentTrack
                        ? `当前曲目：${currentTrack.title} · ${currentTrack.artist}`
                        : room.description || '静候第一首曲目响起'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-9 h-9 aspect-square shrink-0 flex items-center justify-center">
                        <AvatarFrame
                          avatarUrl={room.creatorAvatar || ''}
                          frameName={getFrameNameFromUrl(room.creatorAvatarFrame)}
                          size="sm"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-400">房主</p>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[140px]">
                          {room.creatorName}
                        </p>
                      </div>
                    </div>

                    <span className="flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      进入听歌
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {isCreateOpen && (
          <motion.div
            key="music-create-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/50 backdrop-blur-sm overscroll-contain touch-none"
          >
            <motion.div
              key="music-create-dialog"
              initial={{ opacity: 0, y: 26, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)] touch-auto"
            >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                创建乐音阁房间
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-5 space-y-4 max-h-[80dvh] overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  房间名称 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：雨夜黑胶馆"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-400"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  房间简介（选填）
                </label>
                <textarea
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder="一起听歌、看 MV、聊歌词"
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-400 h-20 resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    谁可以点歌
                  </label>
                  <select
                    value={musicControlMode}
                    onChange={(e) => setMusicControlMode(e.target.value as RoomPermissionMode)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-400"
                  >
                    <option value="host_only">仅房主</option>
                    <option value="host_and_admin">房主与房管</option>
                    <option value="everyone">房间内所有人</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    谁可以调统一音量
                  </label>
                  <select
                    value={volumeControlMode}
                    onChange={(e) => setVolumeControlMode(e.target.value as RoomPermissionMode)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-400"
                  >
                    <option value="host_only">仅房主</option>
                    <option value="host_and_admin">房主与房管</option>
                    <option value="everyone">房间内所有人</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    谁可以调进度条
                  </label>
                  <select
                    value={progressControlMode}
                    onChange={(e) => setProgressControlMode(e.target.value as RoomPermissionMode)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-violet-400"
                  >
                    <option value="host_only">仅房主</option>
                    <option value="host_and_admin">房主与房管</option>
                    <option value="everyone">房间内所有人</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5">
                  {isPublic ? (
                    <Globe className="w-4 h-4 text-indigo-500" />
                  ) : (
                    <Lock className="w-4 h-4 text-amber-500" />
                  )}
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {isPublic ? '公开房间' : '私密房间'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {isPublic ? '所有人可在乐音阁大厅浏览并进入' : '仅可通过房间链接进入'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPublic((v) => !v)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                    isPublic ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-600'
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
                  onClick={() => setIsCreateOpen(false)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creating ? '创建中...' : '开启乐音阁'}</span>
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

export default MusicPavilionRooms;
