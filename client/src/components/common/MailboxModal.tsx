import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Bot,
  Check,
  CheckCheck,
  ChevronLeft,
  ExternalLink,
  Inbox,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../../contexts/appDataContextShared';
import { useFriend } from '../../contexts/friendContextShared';
import { friendApi } from '../../services/friendApi';
import {
  fetchMailboxSnapshot,
  readMailboxDismissedIds,
  readMailboxLocalReadIds,
  respondRoomAiJoinRequestFromMailbox,
  respondRoomJoinRequestFromMailbox,
  writeMailboxDismissedIds,
  writeMailboxLocalReadIds,
  type MailboxSnapshot,
} from '../../services/mailboxApi';
import { socketService } from '../../services/socket';
import {
  computeMailboxCategoryStats,
  filterAndSortMailboxItems,
  formatMailboxFullTime,
  formatMailboxRelativeTime,
  isMailboxItemActionablePending,
  MAILBOX_CATEGORIES,
  MAILBOX_CATEGORY_LABEL_MAP,
  mapFriendRequestToMailItem,
  mapNotificationRowToMailItem,
  mergeAndDedupeMailboxItems,
  type MailboxAction,
  type MailboxCategory,
  type MailboxContentCategory,
  type MailboxItem,
  type MailboxSortOption,
} from '../../utils/mailboxHelpers';
import AvatarFrame from './AvatarFrame';

export interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const EMPTY_SNAPSHOT: MailboxSnapshot = {
  notificationItems: [],
  privateMessageItems: [],
  roomJoinItems: [],
  roomAiJoinItems: [],
  partialErrors: [],
};

function CategoryIcon({ category, className = 'w-4 h-4' }: { category: MailboxCategory; className?: string }) {
  switch (category) {
    case 'friends':
      return <Users className={className} />;
    case 'review_security':
      return <ShieldAlert className={className} />;
    case 'community':
      return <Sparkles className={className} />;
    case 'social_dm':
      return <MessageCircle className={className} />;
    case 'system':
      return <Bell className={className} />;
    default:
      return <Inbox className={className} />;
  }
}

function getCategoryAccent(category: MailboxContentCategory): {
  iconBox: string;
  tagText: string;
} {
  switch (category) {
    case 'friends':
      return {
        iconBox: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
        tagText: 'text-sky-700 bg-sky-50 dark:text-sky-300 dark:bg-sky-500/15',
      };
    case 'review_security':
      return {
        iconBox: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
        tagText: 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-500/15',
      };
    case 'community':
      return {
        iconBox: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
        tagText: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-500/15',
      };
    case 'social_dm':
      return {
        iconBox: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
        tagText: 'text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-500/15',
      };
    default:
      return {
        iconBox: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
        tagText: 'text-slate-600 bg-slate-100 dark:text-slate-300 dark:bg-slate-800',
      };
  }
}

export const MailboxModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const {
    userInfo,
    personas,
    notifications,
    friendRequests,
    refreshFriends,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    deleteReadNotifications,
    deleteAllNotifications,
  } = useAppData();
  const { acceptRequest, rejectRequest, refreshDmSummaries } = useFriend();

  const currentUserId = userInfo?._id ? String(userInfo._id) : '';

  const [activeCategory, setActiveCategory] = useState<MailboxCategory>('all');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<MailboxSortOption>('newest');

  const [snapshot, setSnapshot] = useState<MailboxSnapshot>(EMPTY_SNAPSHOT);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [isBatchBusy, setIsBatchBusy] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'clear_read' | 'clear_all' | null>(null);

  const [localReadState, setLocalReadState] = useState<{ userId: string; ids: Set<string> }>(() => ({
    userId: currentUserId,
    ids: currentUserId ? readMailboxLocalReadIds(currentUserId) : new Set(),
  }));
  const [dismissedState, setDismissedState] = useState<{ userId: string; ids: Set<string> }>(() => ({
    userId: currentUserId,
    ids: currentUserId ? readMailboxDismissedIds(currentUserId) : new Set(),
  }));

  const localReadIds = useMemo(
    () =>
      localReadState.userId === currentUserId
        ? localReadState.ids
        : currentUserId
        ? readMailboxLocalReadIds(currentUserId)
        : new Set<string>(),
    [currentUserId, localReadState]
  );

  const dismissedIds = useMemo(
    () =>
      dismissedState.userId === currentUserId
        ? dismissedState.ids
        : currentUserId
        ? readMailboxDismissedIds(currentUserId)
        : new Set<string>(),
    [currentUserId, dismissedState]
  );

  const fetchSeqRef = useRef(0);

  const persistLocalRead = useCallback(
    (next: Set<string>) => {
      setLocalReadState({ userId: currentUserId, ids: next });
      if (currentUserId) {
        writeMailboxLocalReadIds(currentUserId, next);
      }
    },
    [currentUserId]
  );

  const persistDismissed = useCallback(
    (next: Set<string>) => {
      setDismissedState({ userId: currentUserId, ids: next });
      if (currentUserId) {
        writeMailboxDismissedIds(currentUserId, next);
      }
    },
    [currentUserId]
  );

  const handleClose = useCallback(() => {
    setConfirmMode(null);
    setMobileShowDetail(false);
    onClose();
  }, [onClose]);

  const loadMailbox = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!currentUserId) {
        setSnapshot(EMPTY_SNAPSHOT);
        setHasLoadedOnce(true);
        setLoadError(null);
        return;
      }
      const seq = ++fetchSeqRef.current;
      if (options?.silent) {
        setIsRefreshing(true);
      } else if (!hasLoadedOnce) {
        setIsInitialLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setLoadError(null);

      try {
        const [nextSnapshot] = await Promise.all([
          fetchMailboxSnapshot(currentUserId),
          refreshNotifications().catch(() => undefined),
          refreshFriends().catch(() => undefined),
        ]);
        if (seq !== fetchSeqRef.current) return;
        setSnapshot(nextSnapshot);
        setHasLoadedOnce(true);
        if (nextSnapshot.partialErrors.length > 0 && nextSnapshot.notificationItems.length === 0) {
          setLoadError(nextSnapshot.partialErrors[0]);
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        setLoadError(err instanceof Error ? err.message : '加载邮件箱失败，请稍后重试');
        setHasLoadedOnce(true);
      } finally {
        if (seq === fetchSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [currentUserId, hasLoadedOnce, refreshFriends, refreshNotifications]
  );

  // 打开时拉取最新全量消息
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      void loadMailbox();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, loadMailbox]);

  // 实时监听通知、私聊与群审批变更
  useEffect(() => {
    if (!isOpen) return;
    const handleLiveRefresh = () => {
      void loadMailbox({ silent: true });
    };
    socketService.on('notification', handleLiveRefresh);
    socketService.on('notification-updated', handleLiveRefresh);
    socketService.on('notification-deleted', handleLiveRefresh);
    socketService.on('dm-inbox-message', handleLiveRefresh);
    socketService.on('dm-inbox-updated', handleLiveRefresh);
    socketService.on('user-channel-resync', handleLiveRefresh);
    window.addEventListener('omnige:room-ai-updated', handleLiveRefresh);
    window.addEventListener('refreshData', handleLiveRefresh);
    return () => {
      socketService.off('notification', handleLiveRefresh);
      socketService.off('notification-updated', handleLiveRefresh);
      socketService.off('notification-deleted', handleLiveRefresh);
      socketService.off('dm-inbox-message', handleLiveRefresh);
      socketService.off('dm-inbox-updated', handleLiveRefresh);
      socketService.off('user-channel-resync', handleLiveRefresh);
      window.removeEventListener('omnige:room-ai-updated', handleLiveRefresh);
      window.removeEventListener('refreshData', handleLiveRefresh);
    };
  }, [isOpen, loadMailbox]);

  // Escape 关闭与背景滚动锁定
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmMode) {
          setConfirmMode(null);
        } else {
          handleClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [confirmMode, handleClose, isOpen]);

  const myPersonaNameById = useMemo(() => {
    const map = new Map<string, string>();
    (personas || []).forEach((p) => {
      const pid = String(p._id || '');
      if (pid) map.set(pid, p.displayName || p.name || '我的角色');
    });
    return map;
  }, [personas]);

  const allMailItems = useMemo(() => {
    const collected: MailboxItem[] = [];

    // 1. 实时待处理好友申请
    for (const req of friendRequests || []) {
      const mapped = mapFriendRequestToMailItem(req, myPersonaNameById, localReadIds);
      if (mapped) collected.push(mapped);
    }

    // 2. 实时待审批人类入群申请 & AI 入群邀请
    collected.push(...snapshot.roomJoinItems);
    collected.push(...snapshot.roomAiJoinItems);

    // 3. 真实通知（优先合并全局实时 notifications 与最新快照，按 id 自动去重）
    for (const n of notifications || []) {
      const mapped = mapNotificationRowToMailItem(n);
      if (mapped) collected.push(mapped);
    }
    collected.push(...snapshot.notificationItems);

    // 4. 私聊未读与最近会话摘要
    collected.push(...snapshot.privateMessageItems);

    return mergeAndDedupeMailboxItems(collected, {
      dismissedIds,
      localReadIds,
    });
  }, [
    dismissedIds,
    friendRequests,
    localReadIds,
    myPersonaNameById,
    notifications,
    snapshot.notificationItems,
    snapshot.privateMessageItems,
    snapshot.roomAiJoinItems,
    snapshot.roomJoinItems,
  ]);

  const stats = useMemo(() => computeMailboxCategoryStats(allMailItems), [allMailItems]);

  const filteredItems = useMemo(
    () =>
      filterAndSortMailboxItems(allMailItems, {
        category: activeCategory,
        onlyUnread,
        searchQuery,
        sortBy,
      }),
    [activeCategory, allMailItems, onlyUnread, searchQuery, sortBy]
  );

  const selectedItem = useMemo(() => {
    if (filteredItems.length === 0) return null;
    if (selectedId) {
      const matched = filteredItems.find((item) => item.id === selectedId);
      if (matched) return matched;
    }
    return filteredItems[0];
  }, [filteredItems, selectedId]);

  const handleMarkItemRead = useCallback(
    async (item: MailboxItem) => {
      if (item.isRead) return;

      if (item.source === 'notification') {
        try {
          await markNotificationRead(item.sourceId);
          setSnapshot((prev) => ({
            ...prev,
            notificationItems: prev.notificationItems.map((n) =>
              n.id === item.id ? { ...n, isRead: true } : n
            ),
          }));
        } catch {
          toast.error('标记已读失败，请检查网络后重试');
        }
        return;
      }

      if (item.source === 'private_message') {
        const dmKey = typeof item.meta.dmKey === 'string' ? item.meta.dmKey : item.sourceId;
        setSnapshot((prev) => ({
          ...prev,
          privateMessageItems: prev.privateMessageItems.map((dm) =>
            dm.id === item.id ? { ...dm, isRead: true, meta: { ...dm.meta, unreadCount: 0 } } : dm
          ),
        }));
        try {
          await friendApi.markDmRead(dmKey);
          void refreshDmSummaries();
        } catch {
          toast.error('同步私聊已读状态失败');
          void loadMailbox({ silent: true });
        }
        return;
      }

      const next = new Set(localReadIds);
      next.add(item.id);
      persistLocalRead(next);
    },
    [loadMailbox, localReadIds, markNotificationRead, persistLocalRead, refreshDmSummaries]
  );

  const handleSelectItem = useCallback(
    (item: MailboxItem) => {
      setSelectedId(item.id);
      setMobileShowDetail(true);
      if (!item.isRead) {
        void handleMarkItemRead(item);
      }
    },
    [handleMarkItemRead]
  );

  const handleNavigate = useCallback(
    (route: string | null | undefined) => {
      if (!route) return;
      onClose();
      navigate(route);
    },
    [navigate, onClose]
  );

  const handleFriendDecision = useCallback(
    async (item: MailboxItem, status: 'accepted' | 'rejected', openChat = false) => {
      if (!item.sourceId || respondingId) return;
      setRespondingId(item.id);
      try {
        const ok =
          status === 'accepted'
            ? await acceptRequest(item.sourceId)
            : await rejectRequest(item.sourceId);
        if (ok) {
          const nextRead = new Set(localReadIds);
          nextRead.add(item.id);
          persistLocalRead(nextRead);
          await refreshFriends();
          if (openChat && item.sender.personaId) {
            onClose();
            navigate(`/private-chat/${encodeURIComponent(item.sender.personaId)}`);
          }
        }
      } catch {
        toast.error('处理好友申请失败，请稍后重试');
      } finally {
        setRespondingId(null);
      }
    },
    [acceptRequest, localReadIds, navigate, onClose, persistLocalRead, refreshFriends, rejectRequest, respondingId]
  );

  const handleRoomJoinDecision = useCallback(
    async (item: MailboxItem, approve: boolean) => {
      const roomId = typeof item.meta.roomId === 'string' ? item.meta.roomId : '';
      const roomName = typeof item.meta.roomName === 'string' ? item.meta.roomName : '万物阁群聊';
      const applicantUserId =
        typeof item.meta.applicantUserId === 'string' ? item.meta.applicantUserId : undefined;
      const applicantName =
        typeof item.meta.applicantName === 'string' ? item.meta.applicantName : item.sender.name;

      if (!roomId || respondingId) return;
      setRespondingId(item.id);
      try {
        if (item.source === 'room_ai_join_request') {
          const aiPersonaId = typeof item.meta.aiPersonaId === 'string' ? item.meta.aiPersonaId : '';
          await respondRoomAiJoinRequestFromMailbox({
            roomId,
            aiPersonaId,
            approve,
            roomName,
            applicantUserId,
            applicantName,
          });
          setSnapshot((prev) => ({
            ...prev,
            roomAiJoinItems: prev.roomAiJoinItems.filter((r) => r.id !== item.id),
          }));
          toast.success(approve ? `已批准「${applicantName}」加入群聊` : `已拒绝「${applicantName}」的入群邀请`);
        } else {
          await respondRoomJoinRequestFromMailbox({
            roomId,
            memberId: item.sourceId,
            approve,
            roomName,
            applicantUserId,
            applicantName,
          });
          setSnapshot((prev) => ({
            ...prev,
            roomJoinItems: prev.roomJoinItems.filter((r) => r.id !== item.id),
          }));
          toast.success(approve ? '已批准入群申请' : '已拒绝入群申请');
        }
        await loadMailbox({ silent: true });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '审批操作失败，请稍后重试');
      } finally {
        setRespondingId(null);
      }
    },
    [loadMailbox, respondingId]
  );

  const handleActionClick = useCallback(
    (item: MailboxItem, action: MailboxAction) => {
      switch (action.kind) {
        case 'accept_friend':
          void handleFriendDecision(item, 'accepted', false);
          break;
        case 'accept_friend_chat':
          void handleFriendDecision(item, 'accepted', true);
          break;
        case 'reject_friend':
          void handleFriendDecision(item, 'rejected', false);
          break;
        case 'approve_room_join':
        case 'approve_ai_join':
          void handleRoomJoinDecision(item, true);
          break;
        case 'reject_room_join':
        case 'reject_ai_join':
          void handleRoomJoinDecision(item, false);
          break;
        case 'navigate':
          handleNavigate(action.route || item.targetRoute);
          break;
      }
    },
    [handleFriendDecision, handleNavigate, handleRoomJoinDecision]
  );

  const handleDeleteSingle = useCallback(
    async (item: MailboxItem, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();

      if (item.source === 'friend_request') {
        await handleFriendDecision(item, 'rejected', false);
        return;
      }
      if (item.source === 'room_join_request' || item.source === 'room_ai_join_request') {
        await handleRoomJoinDecision(item, false);
        return;
      }
      if (item.source === 'private_message') {
        const nextDismissed = new Set(dismissedIds);
        nextDismissed.add(item.id);
        persistDismissed(nextDismissed);
        toast.success('已从收件箱隐藏该私聊摘要（聊天记录已保留）');
        return;
      }

      try {
        await deleteNotification(item.sourceId);
        setSnapshot((prev) => ({
          ...prev,
          notificationItems: prev.notificationItems.filter((n) => n.id !== item.id),
        }));
        toast.success('邮件已删除');
      } catch {
        toast.error('删除失败，请稍后重试');
      }
    },
    [deleteNotification, dismissedIds, handleFriendDecision, handleRoomJoinDecision, persistDismissed]
  );

  const handleMarkAllRead = useCallback(async () => {
    if (isBatchBusy || stats.unread.all === 0) return;
    setIsBatchBusy(true);
    try {
      await markAllNotificationsRead();

      // 同步私聊未读为已读
      const unreadDms = snapshot.privateMessageItems.filter((dm) => !dm.isRead);
      if (unreadDms.length > 0) {
        await Promise.allSettled(
          unreadDms.map((dm) =>
            friendApi.markDmRead(typeof dm.meta.dmKey === 'string' ? dm.meta.dmKey : dm.sourceId)
          )
        );
        void refreshDmSummaries();
      }

      const nextLocalRead = new Set(localReadIds);
      allMailItems.forEach((item) => {
        if (item.source !== 'notification' && item.source !== 'private_message') {
          nextLocalRead.add(item.id);
        }
      });
      persistLocalRead(nextLocalRead);

      setSnapshot((prev) => ({
        ...prev,
        notificationItems: prev.notificationItems.map((n) => ({ ...n, isRead: true })),
        privateMessageItems: prev.privateMessageItems.map((dm) => ({
          ...dm,
          isRead: true,
          meta: { ...dm.meta, unreadCount: 0 },
        })),
      }));
      toast.success('已全部标记为已读');
    } catch {
      toast.error('一键已读失败，请稍后重试');
    } finally {
      setIsBatchBusy(false);
    }
  }, [
    allMailItems,
    isBatchBusy,
    localReadIds,
    markAllNotificationsRead,
    persistLocalRead,
    refreshDmSummaries,
    snapshot.privateMessageItems,
    stats.unread.all,
  ]);

  const executeClearRead = useCallback(async () => {
    setConfirmMode(null);
    setIsBatchBusy(true);
    try {
      await deleteReadNotifications();
      const nextDismissed = new Set(dismissedIds);
      allMailItems.forEach((item) => {
        if (item.isRead && item.source === 'private_message') {
          nextDismissed.add(item.id);
        }
      });
      persistDismissed(nextDismissed);
      setSnapshot((prev) => ({
        ...prev,
        notificationItems: prev.notificationItems.filter((n) => !n.isRead),
      }));
      toast.success('已清空已读通知（待处理申请与聊天记录已保留）');
    } catch {
      toast.error('清空已读失败，请稍后重试');
    } finally {
      setIsBatchBusy(false);
    }
  }, [allMailItems, deleteReadNotifications, dismissedIds, persistDismissed]);

  const executeClearAll = useCallback(async () => {
    setConfirmMode(null);
    setIsBatchBusy(true);
    try {
      await deleteAllNotifications();
      const nextDismissed = new Set(dismissedIds);
      allMailItems.forEach((item) => {
        if (item.source === 'private_message') {
          nextDismissed.add(item.id);
        }
      });
      persistDismissed(nextDismissed);
      setSnapshot((prev) => ({
        ...prev,
        notificationItems: [],
      }));
      toast.success('已清空全部通知邮件（待审批申请与私聊原文已保留）');
    } catch {
      toast.error('清空全部失败，请稍后重试');
    } finally {
      setIsBatchBusy(false);
    }
  }, [allMailItems, deleteAllNotifications, dismissedIds, persistDismissed]);

  const clearableReadCount = useMemo(
    () =>
      allMailItems.filter(
        (m) => m.isRead && !isMailboxItemActionablePending(m)
      ).length,
    [allMailItems]
  );

  const clearableAllCount = useMemo(
    () => allMailItems.filter((m) => !isMailboxItemActionablePending(m)).length,
    [allMailItems]
  );

  const showLoadingSkeleton = isInitialLoading && !hasLoadedOnce && allMailItems.length === 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-stretch md:items-center justify-center md:p-4 lg:p-6 bg-slate-950/55 backdrop-blur-sm"
          onClick={handleClose}
          role="dialog"
          aria-modal="true"
          aria-label="信封邮件箱"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex flex-col w-full h-[100dvh] md:h-[min(88dvh,780px)] lg:h-[min(86dvh,800px)] md:max-w-4xl lg:max-w-6xl bg-white dark:bg-slate-900 md:border border-slate-200/90 dark:border-slate-800 md:rounded-3xl shadow-2xl text-slate-900 dark:text-slate-100 overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:pt-0 md:pb-0 md:pl-0 md:pr-0"
          >
            {/* 顶部标题栏 */}
            <header className="shrink-0 flex items-center justify-between gap-3 px-4 md:px-5 h-14 md:h-16 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white truncate">
                      信封邮件箱
                    </h2>
                    {hasLoadedOnce && (
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {stats.unread.all > 0 ? `${stats.unread.all} 未读` : `${stats.total.all} 封`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                    集中处理好友申请、审核结果、入群审批、私聊未读与系统公告
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadMailbox({ silent: true })}
                  disabled={isRefreshing}
                  className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition cursor-pointer disabled:opacity-50"
                  title="刷新消息"
                  aria-label="刷新消息"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                  title="关闭邮件箱"
                  aria-label="关闭邮件箱"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </header>

            {/* 移动 / 平板 横向可滚动分类栏 */}
            <nav
              aria-label="邮件分类"
              className="lg:hidden shrink-0 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-2 md:px-4 overflow-x-auto scrollbar-none"
            >
              <div className="flex items-center gap-1 min-w-max py-1.5">
                {MAILBOX_CATEGORIES.map((cat) => {
                  const isActive = activeCategory === cat.id;
                  const unreadCount = stats.unread[cat.id];
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setActiveCategory(cat.id);
                        setMobileShowDetail(false);
                      }}
                      className={`min-h-[44px] md:min-h-[36px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      <CategoryIcon category={cat.id} className="w-3.5 h-3.5 shrink-0" />
                      <span>{cat.label}</span>
                      {unreadCount > 0 && (
                        <span
                          className={`text-[11px] font-semibold tabular-nums ${
                            isActive
                              ? 'text-white/90 dark:text-slate-950/80'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* 主体工作区：Desktop 三栏 / Tablet 双栏 / Mobile 列表⇄详情 */}
            <div className="flex-1 flex min-h-0 overflow-hidden relative">
              {/* Desktop 左侧分类导航轨 */}
              <aside className="hidden lg:flex lg:flex-col w-48 xl:w-52 shrink-0 border-r border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 justify-between">
                <div className="space-y-1">
                  {MAILBOX_CATEGORIES.map((cat) => {
                    const isActive = activeCategory === cat.id;
                    const unreadCount = stats.unread[cat.id];
                    const totalCount = stats.total[cat.id];
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveCategory(cat.id)}
                        className={`w-full min-h-[40px] px-3 rounded-xl text-sm font-medium flex items-center justify-between gap-2 transition cursor-pointer ${
                          isActive
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-700'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <CategoryIcon
                            category={cat.id}
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="truncate">{cat.label}</span>
                        </span>
                        <span
                          className={`text-xs tabular-nums shrink-0 ${
                            unreadCount > 0
                              ? 'font-semibold text-rose-600 dark:text-rose-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : totalCount > 0 ? totalCount : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 桌面左侧底部批量操作 */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
                  <button
                    type="button"
                    disabled={isBatchBusy || stats.unread.all === 0}
                    onClick={() => void handleMarkAllRead()}
                    className="w-full min-h-[36px] px-3 rounded-xl text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-500/10 flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <CheckCheck className="w-4 h-4 shrink-0" />
                    <span>一键已读</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBatchBusy || clearableReadCount === 0}
                    onClick={() => setConfirmMode('clear_read')}
                    className="w-full min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>清空已读</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBatchBusy || clearableAllCount === 0}
                    onClick={() => setConfirmMode('clear_all')}
                    className="w-full min-h-[36px] px-3 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>清空全部</span>
                  </button>
                </div>
              </aside>

              {/* 邮件列表栏 */}
              <section
                aria-label="邮件列表"
                className={`w-full md:w-[44%] lg:w-80 xl:w-[22rem] shrink-0 flex-col min-h-0 border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 ${
                  mobileShowDetail ? 'hidden md:flex' : 'flex'
                }`}
              >
                {/* 搜索 / 未读筛选 / 排序工具条 */}
                <div className="shrink-0 p-3 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索标题、发送方或内容"
                      className="w-full h-10 md:h-9 pl-9 pr-8 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 text-sm md:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 transition"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="清空搜索"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setOnlyUnread((v) => !v)}
                      className={`min-h-[36px] md:min-h-[30px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                        onlyUnread
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                      }`}
                    >
                      <span>仅看未读</span>
                      {stats.unread[activeCategory] > 0 && (
                        <span className="tabular-nums opacity-85">
                          {stats.unread[activeCategory]}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setSortBy((prev) => (prev === 'newest' ? 'unread_first' : 'newest'))
                      }
                      className="min-h-[36px] md:min-h-[30px] px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      <span>{sortBy === 'newest' ? '最新优先' : '未读优先'}</span>
                    </button>
                  </div>
                </div>

                {/* 错误提示条 */}
                {loadError && (
                  <div className="shrink-0 mx-3 mt-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/30 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <span className="truncate">{loadError}</span>
                    <button
                      type="button"
                      onClick={() => void loadMailbox({ silent: true })}
                      className="shrink-0 font-semibold underline cursor-pointer"
                    >
                      重试
                    </button>
                  </div>
                )}

                {/* 可滚动消息列表 */}
                <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
                  {showLoadingSkeleton ? (
                    <div className="p-3 space-y-2.5" aria-label="正在加载邮件">
                      {Array.from({ length: 5 }).map((_, idx) => (
                        <div key={idx} className="p-3 rounded-xl flex items-start gap-3 animate-pulse">
                          <div className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                            <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                            <div className="h-2.5 w-16 rounded bg-slate-100 dark:bg-slate-800/60" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : filteredItems.length === 0 ? (
                    <div className="h-full min-h-[220px] flex flex-col items-center justify-center px-6 py-12 text-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                        <Inbox className="w-6 h-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                          {onlyUnread
                            ? '当前分类没有未读消息'
                            : searchQuery.trim()
                            ? '未找到匹配的邮件'
                            : '这里暂时空空如也'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {searchQuery.trim() || onlyUnread
                            ? '试试清空搜索词或切换分类查看全部记录'
                            : '新的好友申请、审核结果、入群审批与私聊未读会汇总在这里'}
                        </p>
                      </div>
                      {(searchQuery.trim() || onlyUnread) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setOnlyUnread(false);
                          }}
                          className="min-h-[40px] px-4 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                        >
                          重置筛选
                        </button>
                      )}
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredItems.map((item) => {
                        const isSelected = selectedItem?.id === item.id;
                        const accent = getCategoryAccent(item.category);
                        const isPending = isMailboxItemActionablePending(item);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => handleSelectItem(item)}
                              className={`w-full text-left px-3.5 py-3.5 md:py-3 flex items-start gap-3 transition cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50/90 dark:bg-sky-500/12'
                                  : !item.isRead
                                  ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                  : 'bg-white/60 dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                              }`}
                            >
                              {/* 头像或分类图标 */}
                              <div className="relative shrink-0 mt-0.5">
                                {item.sender.avatar ? (
                                  <AvatarFrame
                                    avatarUrl={item.sender.avatar}
                                    frameName={item.sender.frame}
                                    size="sm"
                                  />
                                ) : (
                                  <div
                                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${accent.iconBox}`}
                                  >
                                    {item.source === 'room_ai_join_request' ? (
                                      <Bot className="w-4 h-4" />
                                    ) : (
                                      <CategoryIcon category={item.category} className="w-4 h-4" />
                                    )}
                                  </div>
                                )}
                                {!item.isRead && (
                                  <span
                                    aria-label="未读"
                                    className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900 absolute -top-0.5 -right-0.5"
                                  />
                                )}
                              </div>

                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span
                                    className={`text-sm md:text-[13px] truncate ${
                                      !item.isRead
                                        ? 'font-semibold text-slate-900 dark:text-white'
                                        : 'font-medium text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    {item.title}
                                  </span>
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                                    {formatMailboxRelativeTime(item.createdAt)}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                  {item.summary || item.content}
                                </p>

                                <div className="flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500 pt-0.5">
                                  <span className="truncate">{item.sender.name}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="shrink-0">
                                    {MAILBOX_CATEGORY_LABEL_MAP[item.category]}
                                  </span>
                                  {isPending && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="shrink-0 font-medium text-amber-600 dark:text-amber-400">
                                        待处理
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* 移动 / 平板 列表底部批量操作栏 */}
                <div className="lg:hidden shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60">
                  <button
                    type="button"
                    disabled={isBatchBusy || stats.unread.all === 0}
                    onClick={() => void handleMarkAllRead()}
                    className="min-h-[44px] md:min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-500/15 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    <CheckCheck className="w-4 h-4 shrink-0" />
                    <span>一键已读</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBatchBusy || clearableReadCount === 0}
                      onClick={() => setConfirmMode('clear_read')}
                      className="min-h-[44px] md:min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-1 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      <span>清空已读</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBatchBusy || clearableAllCount === 0}
                      onClick={() => setConfirmMode('clear_all')}
                      className="min-h-[44px] md:min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center gap-1 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      <span>清空全部</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* 右侧详情阅读与操作区 */}
              <section
                aria-label="邮件详情"
                className={`flex-1 min-w-0 flex-col min-h-0 bg-slate-50/45 dark:bg-slate-950/25 ${
                  mobileShowDetail ? 'flex' : 'hidden md:flex'
                }`}
              >
                {selectedItem ? (
                  <>
                    {/* 移动端返回列表顶栏 */}
                    <div className="md:hidden shrink-0 flex items-center justify-between gap-2 px-2 py-1 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setMobileShowDetail(false)}
                        className="min-h-[44px] px-2.5 rounded-xl flex items-center gap-1 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>返回列表</span>
                      </button>

                      <button
                        type="button"
                        disabled={respondingId === selectedItem.id}
                        onClick={(e) => void handleDeleteSingle(selectedItem, e)}
                        className="min-h-[44px] px-3 rounded-xl flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>
                          {isMailboxItemActionablePending(selectedItem)
                            ? '拒绝'
                            : selectedItem.source === 'private_message'
                            ? '隐藏'
                            : '删除'}
                        </span>
                      </button>
                    </div>

                    {/* 详情主体 */}
                    <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-7">
                      <article className="max-w-2xl mx-auto space-y-5">
                        {/* 元信息头 */}
                        <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
                          <div className="flex items-start gap-3.5 min-w-0">
                            {selectedItem.sender.avatar ? (
                              <AvatarFrame
                                avatarUrl={selectedItem.sender.avatar}
                                frameName={selectedItem.sender.frame}
                                size="sm"
                              />
                            ) : (
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  getCategoryAccent(selectedItem.category).iconBox
                                }`}
                              >
                                {selectedItem.source === 'room_ai_join_request' ? (
                                  <Bot className="w-5 h-5" />
                                ) : (
                                  <CategoryIcon category={selectedItem.category} className="w-5 h-5" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 space-y-1">
                              <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white leading-snug">
                                {selectedItem.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  {selectedItem.sender.name}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  {formatMailboxFullTime(selectedItem.createdAt)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{MAILBOX_CATEGORY_LABEL_MAP[selectedItem.category]}</span>
                                {selectedItem.expiresAt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-amber-600 dark:text-amber-400 tabular-nums">
                                      有效期至 {formatMailboxFullTime(selectedItem.expiresAt)}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="hidden md:flex items-center gap-1.5 shrink-0">
                            {!selectedItem.isRead && (
                              <button
                                type="button"
                                onClick={() => void handleMarkItemRead(selectedItem)}
                                className="min-h-[34px] px-2.5 rounded-xl text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-500/15 transition cursor-pointer whitespace-nowrap"
                              >
                                标为已读
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={respondingId === selectedItem.id}
                              onClick={(e) => void handleDeleteSingle(selectedItem, e)}
                              className="min-h-[34px] px-2.5 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-1 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                              title={
                                isMailboxItemActionablePending(selectedItem)
                                  ? '拒绝并移除此待办'
                                  : selectedItem.source === 'private_message'
                                  ? '从邮件箱隐藏（不删除聊天记录）'
                                  : '从云端删除此邮件'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>
                                {isMailboxItemActionablePending(selectedItem)
                                  ? '拒绝申请'
                                  : selectedItem.source === 'private_message'
                                  ? '隐藏摘要'
                                  : '删除'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* 正文阅读区 */}
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-sm">
                          <p className="text-sm leading-7 text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                            {selectedItem.content}
                          </p>
                        </div>

                        {/* 桌面 / 平板 操作按钮组 */}
                        {selectedItem.actions.length > 0 && (
                          <div className="hidden md:flex flex-wrap items-center gap-2.5 pt-1">
                            {selectedItem.actions.map((action) => {
                              const isBusy = respondingId === selectedItem.id;
                              const isPrimary = action.variant === 'primary';
                              const isAccent = action.variant === 'accent';
                              const isDanger = action.variant === 'danger';
                              return (
                                <button
                                  key={action.id}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleActionClick(selectedItem, action)}
                                  className={`min-h-[40px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                                    isPrimary
                                      ? 'bg-sky-600 hover:bg-sky-700 text-white'
                                      : isAccent
                                      ? 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900'
                                      : isDanger
                                      ? 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-500/30'
                                      : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  {(action.kind === 'accept_friend' ||
                                    action.kind === 'approve_room_join' ||
                                    action.kind === 'approve_ai_join') && (
                                    <Check className="w-4 h-4" />
                                  )}
                                  {action.kind === 'accept_friend_chat' && (
                                    <MessageCircle className="w-4 h-4" />
                                  )}
                                  {(action.kind === 'reject_friend' ||
                                    action.kind === 'reject_room_join' ||
                                    action.kind === 'reject_ai_join') && (
                                    <X className="w-4 h-4" />
                                  )}
                                  {action.kind === 'navigate' && (
                                    <ExternalLink className="w-4 h-4" />
                                  )}
                                  <span>{action.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    </div>

                    {/* 移动端拇指区固定操作栏 */}
                    {selectedItem.actions.length > 0 && (
                      <div className="md:hidden shrink-0 px-3 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2">
                        {selectedItem.actions.map((action) => {
                          const isBusy = respondingId === selectedItem.id;
                          const isPrimary = action.variant === 'primary';
                          const isAccent = action.variant === 'accent';
                          const isDanger = action.variant === 'danger';
                          return (
                            <button
                              key={action.id}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleActionClick(selectedItem, action)}
                              className={`min-h-[44px] flex-1 min-w-[112px] px-3 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                                isPrimary
                                  ? 'bg-sky-600 text-white'
                                  : isAccent
                                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                  : isDanger
                                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-500/30'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {(action.kind === 'accept_friend' ||
                                action.kind === 'approve_room_join' ||
                                action.kind === 'approve_ai_join') && (
                                <Check className="w-4 h-4 shrink-0" />
                              )}
                              {action.kind === 'accept_friend_chat' && (
                                <MessageCircle className="w-4 h-4 shrink-0" />
                              )}
                              {(action.kind === 'reject_friend' ||
                                action.kind === 'reject_room_join' ||
                                action.kind === 'reject_ai_join') && (
                                <X className="w-4 h-4 shrink-0" />
                              )}
                              {action.kind === 'navigate' && (
                                <ExternalLink className="w-4 h-4 shrink-0" />
                              )}
                              <span className="truncate">{action.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 text-slate-400">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                      <Mail className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                      {showLoadingSkeleton
                        ? '正在同步站内消息…'
                        : '从左侧选择一封邮件查看详情'}
                    </p>
                  </div>
                )}
              </section>
            </div>

            {/* 底部状态条（仅展示真实加载完成后的计数，杜绝虚假“共 0 封”） */}
            <footer className="hidden md:flex shrink-0 items-center justify-between px-5 h-12 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-3 tabular-nums">
                {showLoadingSkeleton ? (
                  <span>正在同步云端消息…</span>
                ) : (
                  <>
                    <span>共 {stats.total.all} 封邮件</span>
                    <span aria-hidden="true">·</span>
                    <span>{stats.unread.all} 封未读</span>
                  </>
                )}
                {snapshot.partialErrors.length > 0 && hasLoadedOnce && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-600 dark:text-amber-400">部分源同步异常</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[32px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium text-xs hover:opacity-90 transition cursor-pointer"
              >
                关闭
              </button>
            </footer>

            {/* 二次确认浮层（替代 window.confirm） */}
            <AnimatePresence>
              {confirmMode && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
                  onClick={() => setConfirmMode(null)}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 6 }}
                    transition={{ duration: 0.16 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                          {confirmMode === 'clear_all' ? '确认清空全部通知邮件？' : '确认清空已读邮件？'}
                        </h3>
                        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {confirmMode === 'clear_all'
                            ? '将从云端删除所有通知记录并隐藏私聊摘要。待审批的好友申请、入群申请以及私聊原文不会被删除。'
                            : '将从云端删除所有已读通知记录，未读通知、待审批申请和私聊原文均会保留。'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmMode(null)}
                        className="min-h-[44px] md:min-h-[36px] px-4 rounded-xl text-sm md:text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void (confirmMode === 'clear_all' ? executeClearAll() : executeClearRead())
                        }
                        className="min-h-[44px] md:min-h-[36px] px-4 rounded-xl text-sm md:text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
                      >
                        {confirmMode === 'clear_all' ? '确认清空全部' : '确认清空已读'}
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default MailboxModal;
