import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Mail, Bell, Users, Heart, ShieldAlert, Check, X, 
  Trash2, CheckCheck, Sparkles, ChevronLeft, MessageCircle 
} from 'lucide-react';
import { useAppData } from '../../contexts/AppDataContext';
import { useFriend } from '../../contexts/FriendContext';
import AvatarFrame from './AvatarFrame';
import toast from 'react-hot-toast';

export interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export type CategoryTab = 'all' | 'friend' | 'social' | 'system';

export const MailboxModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { 
    personas,
    notifications, 
    friendRequests, 
    refreshFriends, 
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    deleteReadNotifications,
    deleteAllNotifications
  } = useAppData();

  const { acceptRequest, rejectRequest } = useFriend();

  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [localReadIds, setLocalReadIds] = useState<Set<string>>(new Set());
  const [deletedMailIds, setDeletedMailIds] = useState<Set<string>>(new Set());
  const [selectedMail, setSelectedMail] = useState<any | null>(null);

  const myPersonaNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    (personas || []).forEach((p: any) => {
      const pid = String(p._id || p.id || '');
      if (pid) map.set(pid, p.displayName || p.name || '我的角色');
    });
    return map;
  }, [personas]);

  // 合并各种系统与互动消息生成统一邮件条目
  const mailItems = React.useMemo(() => {
    const list: any[] = [];

    // 1. 好友请求 (兼容 id / _id 与 fromPersona / fromPersonaId)
    (friendRequests || []).forEach((req: any) => {
      const reqId = String(req.id || req._id || '');
      if (!reqId) return;
      const fromP = req.fromPersona || req.fromPersonaId;
      const fromName = fromP?.displayName || fromP?.name || '星海旅人';
      const fromPersonaId = fromP?.id || fromP?._id ? String(fromP.id || fromP._id) : undefined;
      const toPersonaName = req.toPersonaId ? myPersonaNameById.get(String(req.toPersonaId)) : undefined;
      const reqMsg = req.message ? `\n附言：「${req.message}」` : '';

      list.push({
        id: `friend_req_${reqId}`,
        rawId: reqId,
        category: 'friend',
        type: 'friend_request',
        title: '收到新的好友申请',
        content: toPersonaName
          ? `【${fromName}】请求添加你的角色【${toPersonaName}】为好友${reqMsg}`
          : `【${fromName}】请求添加你的角色为好友${reqMsg}`,
        time: req.createdAt || new Date().toISOString(),
        read: localReadIds.has(`friend_req_${reqId}`),
        fromAvatar: fromP?.avatar,
        fromFrame: fromP?.avatarFrame || fromP?.equipped?.avatarFrame,
        fromName,
        fromPersonaId,
        actions: 'friend_request_buttons',
        original: req
      });
    });

    // 2. 通用系统通知 (从 Notifications 中拉取)
    (notifications || []).forEach((n: any) => {
      let cat: CategoryTab = 'system';
      if (n.type?.includes('friend') || n.type?.includes('like') || n.type?.includes('comment')) {
        cat = n.type?.includes('friend') ? 'friend' : 'social';
      }

      list.push({
        id: `notif_${n._id}`,
        rawId: n._id,
        category: cat,
        type: n.type || 'system_notice',
        title: n.title || (cat === 'social' ? '动态社交提醒' : cat === 'friend' ? '好友动态通知' : '系统官方通知'),
        content: n.message || n.content || '您有一条新消息，请查收',
        time: n.createdAt || new Date().toISOString(),
        read: n.read || localReadIds.has(`notif_${n._id}`),
        fromPersonaId: n.metadata?.fromPersonaId ? String(n.metadata.fromPersonaId) : undefined,
        original: n
      });
    });

    // 按时间倒序
    return list
      .filter(item => !deletedMailIds.has(item.id))
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }, [friendRequests, notifications, localReadIds, deletedMailIds, myPersonaNameById]);

  // 根据分类与未读进行筛选
  const filteredMails = mailItems.filter(mail => {
    if (activeTab !== 'all' && mail.category !== activeTab) return false;
    if (readFilter === 'unread' && mail.read) return false;
    return true;
  });

  const unreadCount = mailItems.filter(m => !m.read).length;

  // 默认选中第一条（在桌面/平板双栏视图）
  useEffect(() => {
    if (!selectedMail && filteredMails.length > 0) {
      setSelectedMail(filteredMails[0]);
    }
  }, [filteredMails, selectedMail]);

  // 处理好友同意/拒绝
  const handleFriendResponse = async (
    mail: any,
    status: 'accepted' | 'rejected',
    openChatAfterAccept = false
  ) => {
    if (!mail.rawId) {
      toast.error('好友申请标识缺失，请刷新后重试');
      return;
    }
    setRespondingId(mail.id);
    try {
      const ok =
        status === 'accepted'
          ? await acceptRequest(mail.rawId)
          : await rejectRequest(mail.rawId);
      if (ok) {
        setLocalReadIds(prev => new Set(prev).add(mail.id));
        if (selectedMail?.id === mail.id) {
          setSelectedMail(null);
        }
        await refreshFriends();
        if (openChatAfterAccept && mail.fromPersonaId) {
          onClose();
          navigate(`/private-chat/${mail.fromPersonaId}`);
        }
      }
    } catch {
      toast.error('操作失败');
    } finally {
      setRespondingId(null);
    }
  };

  // 一键已读
  const handleMarkAllRead = () => {
    const allIds = mailItems.map(m => m.id);
    setLocalReadIds(new Set(allIds));
    markAllNotificationsRead();
    toast.success('已将所有邮件标为已读');
  };

  // 清空已读（仅清理通知，保留待处理好友申请）
  const handleClearRead = async () => {
    const readNotifIds = mailItems
      .filter(m => m.read && m.type !== 'friend_request')
      .map(m => m.id);
    setDeletedMailIds(prev => {
      const next = new Set(prev);
      readNotifIds.forEach(id => next.add(id));
      return next;
    });
    if (selectedMail && readNotifIds.includes(selectedMail.id)) {
      setSelectedMail(null);
    }
    await deleteReadNotifications();
    toast.success('已清空所有已读通知邮件');
  };

  // 清空全部（保留待处理好友申请）
  const handleClearAll = async () => {
    const notifIds = mailItems
      .filter(m => m.type !== 'friend_request')
      .map(m => m.id);
    setDeletedMailIds(prev => {
      const next = new Set(prev);
      notifIds.forEach(id => next.add(id));
      return next;
    });
    if (selectedMail && selectedMail.type !== 'friend_request') {
      setSelectedMail(null);
    }
    await deleteAllNotifications();
    toast.success('已清空所有系统与社交通知（待处理好友申请已保留）');
  };

  // 单条彻底删除 / 忽略申请
  const handleDeleteSingle = async (mail: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (mail.type === 'friend_request') {
      await handleFriendResponse(mail, 'rejected');
      return;
    }
    setDeletedMailIds(prev => new Set(prev).add(mail.id));
    if (selectedMail?.id === mail.id) {
      setSelectedMail(null);
    }
    if (mail.rawId) {
      await deleteNotification(mail.rawId);
    }
    toast.success('邮件已永久从云端移除');
  };

  // 单条已读与点击
  const handleMailClick = (mail: any) => {
    setSelectedMail(mail);
    if (!mail.read) {
      setLocalReadIds(prev => new Set(prev).add(mail.id));
      if (mail.rawId && mail.type !== 'friend_request') {
        markNotificationRead(mail.rawId);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[10000] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="bg-white/90 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 rounded-3xl w-full max-w-4xl max-h-[90dvh] md:max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl text-slate-800 dark:text-slate-100 backdrop-blur-2xl"
          onClick={e => e.stopPropagation()}
        >
          {/* Header 顶栏 (固顶 - 清爽浅色渐变) */}
          <div className="bg-gradient-to-r from-purple-500/10 via-pink-500/10 to-indigo-500/10 dark:from-purple-900/40 dark:to-slate-900 px-5 py-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-purple-500/15 border border-purple-500/30 rounded-2xl text-purple-600 dark:text-purple-300 relative">
                <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900 animate-pulse">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight bg-gradient-to-r from-purple-700 via-indigo-700 to-slate-900 dark:from-purple-200 dark:to-white bg-clip-text text-transparent flex items-center gap-2">
                  信封邮件箱 (In-App Mailbox)
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-mono border border-purple-200 dark:border-purple-800">
                    全能版
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 hidden sm:block">
                  包含好友申请、动态互动及系统官方通知等全量消息
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 rounded-full transition cursor-pointer"
                title="关闭邮件箱"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Tab Categories 导航分类栏 & 极速控制面板 */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between gap-2 overflow-x-auto flex-shrink-0 scrollbar-none">
            <div className="flex items-center gap-1.5 min-w-max">
              {[
                { id: 'all', label: '全部邮件', icon: Mail, count: mailItems.length },
                { id: 'friend', label: '好友申请', icon: Users, count: mailItems.filter(m => m.category === 'friend').length },
                { id: 'social', label: '动态社交', icon: Heart, count: mailItems.filter(m => m.category === 'social').length },
                { id: 'system', label: '系统通知', icon: ShieldAlert, count: mailItems.filter(m => m.category === 'system').length }
              ].map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setActiveTab(tab.id as CategoryTab);
                      setSelectedMail(null);
                    }}
                    className={`px-3 py-1.5 rounded-2xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20 border border-purple-500'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 操作按钮组 */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={handleMarkAllRead}
                title="一键已读"
                className="px-2.5 py-1.5 bg-purple-50 dark:bg-purple-500/10 hover:bg-purple-100 dark:hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs rounded-xl border border-purple-200 dark:border-purple-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">一键已读</span>
              </button>
              <button
                onClick={handleClearRead}
                title="清空已读"
                className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs rounded-xl border border-amber-200 dark:border-amber-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">清空已读</span>
              </button>
              <button
                onClick={handleClearAll}
                title="清空全部"
                className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-xs rounded-xl border border-rose-200 dark:border-rose-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">清空全部</span>
              </button>
            </div>
          </div>

          {/* 三端自适应布局区 (Mobile 单栏可切换/Tablet&Desktop 左右双栏) */}
          <div className="flex-1 flex overflow-hidden relative">
            
            {/* 左侧/列表区 */}
            <div className={`w-full md:w-5/12 border-r border-slate-200/80 dark:border-slate-800 flex flex-col overflow-y-auto p-3 space-y-2.5 custom-scrollbar bg-slate-50/50 dark:bg-slate-950/20 ${
              selectedMail ? 'hidden md:flex' : 'flex'
            }`}>
              {filteredMails.length === 0 ? (
                <div className="py-20 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-purple-50 dark:bg-purple-500/10 flex items-center justify-center border border-purple-200 dark:border-purple-500/20 text-purple-500">
                    <Mail className="w-7 h-7" />
                  </div>
                  <p className="text-xs font-medium">邮件箱暂无相关通知</p>
                </div>
              ) : (
                filteredMails.map((mail) => {
                  const isSelected = selectedMail?.id === mail.id;
                  return (
                    <div
                      key={mail.id}
                      onClick={() => handleMailClick(mail)}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer relative flex items-start gap-3 ${
                        isSelected 
                          ? 'bg-purple-50/90 dark:bg-purple-900/30 border-purple-400 dark:border-purple-500/60 shadow-md' 
                          : !mail.read 
                            ? 'bg-white dark:bg-slate-900 border-purple-200 dark:border-purple-900/50 shadow-sm' 
                            : 'bg-white/60 dark:bg-slate-950/40 border-slate-200/60 dark:border-slate-800/60 hover:bg-white dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {!mail.read && (
                        <span className="absolute top-3.5 right-3.5 w-2 h-2 bg-rose-500 rounded-full animate-pulse" />
                      )}

                      <div className="flex-shrink-0 mt-0.5">
                        {mail.fromAvatar ? (
                          <AvatarFrame 
                            avatarUrl={mail.fromAvatar}
                            frameName={mail.fromFrame}
                            size="sm"
                          />
                        ) : (
                          <div className={`w-9 h-9 rounded-2xl flex items-center justify-center border ${
                            mail.category === 'friend' ? 'bg-amber-100 dark:bg-amber-500/10 border-amber-200 text-amber-600' :
                            mail.category === 'social' ? 'bg-pink-100 dark:bg-pink-500/10 border-pink-200 text-pink-600' :
                            'bg-purple-100 dark:bg-purple-500/10 border-purple-200 text-purple-600'
                          }`}>
                            {mail.category === 'friend' ? <Users className="w-4 h-4" /> :
                             mail.category === 'social' ? <Heart className="w-4 h-4" /> :
                             <Bell className="w-4 h-4" />}
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 pr-1">
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100 truncate">
                            {mail.title}
                          </h4>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                          {mail.content}
                        </p>
                        <span className="text-[10px] text-slate-400 font-mono mt-1 block">
                          {new Date(mail.time).toLocaleDateString()}
                        </span>
                      </div>

                      {/* 单条删除按钮 */}
                      <button
                        onClick={(e) => handleDeleteSingle(mail, e)}
                        title="从云端永久移除"
                        className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/20 rounded-lg transition cursor-pointer flex-shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* 右侧/详情展现区 (Desktop/Tablet 双栏展示，Mobile 全屏展开) */}
            <div className={`w-full md:w-7/12 flex-col overflow-y-auto p-5 space-y-4 bg-white/40 dark:bg-slate-900/40 ${
              selectedMail ? 'flex' : 'hidden md:flex items-center justify-center'
            }`}>
              {selectedMail ? (
                <div className="space-y-4 w-full">
                  {/* 移动端返回按键 */}
                  <button
                    onClick={() => setSelectedMail(null)}
                    className="md:hidden flex items-center gap-1 text-xs font-bold text-purple-600 hover:underline mb-2 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>返回邮件列表</span>
                  </button>

                  <div className="p-5 rounded-3xl bg-white/90 dark:bg-slate-950/80 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div className="flex items-center gap-3">
                        {selectedMail.fromAvatar ? (
                          <AvatarFrame 
                            avatarUrl={selectedMail.fromAvatar}
                            frameName={selectedMail.fromFrame}
                            size="sm"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center font-bold">
                            <Mail className="w-5 h-5" />
                          </div>
                        )}
                        <div>
                          <h3 className="font-bold text-sm text-slate-800 dark:text-slate-100">
                            {selectedMail.title}
                          </h3>
                          <p className="text-[11px] text-slate-400 font-mono">
                            发信时间：{new Date(selectedMail.time).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-50 text-purple-600 border border-purple-200">
                          {selectedMail.category.toUpperCase()}
                        </span>
                        <button
                          onClick={(e) => handleDeleteSingle(selectedMail, e)}
                          title={selectedMail.type === 'friend_request' ? '忽略并移除该好友申请' : '从云端永久移除此邮件'}
                          className="px-2.5 py-1 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-xs rounded-full border border-rose-200 dark:border-rose-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{selectedMail.type === 'friend_request' ? '忽略申请' : '删除'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="pt-2">
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {selectedMail.content}
                      </p>
                    </div>

                    {/* 好友请求内嵌操作 */}
                    {selectedMail.actions === 'friend_request_buttons' && (
                      <div className="pt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 dark:border-slate-800">
                        <button
                          disabled={respondingId === selectedMail.id}
                          onClick={() => handleFriendResponse(selectedMail, 'accepted')}
                          className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 active:scale-95 text-white text-xs font-bold rounded-2xl transition shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-4 h-4" />
                          <span>同意好友请求</span>
                        </button>
                        {selectedMail.fromPersonaId && (
                          <button
                            disabled={respondingId === selectedMail.id}
                            onClick={() => handleFriendResponse(selectedMail, 'accepted', true)}
                            className="px-4 py-2 bg-gradient-to-r from-sky-500 to-cyan-500 hover:opacity-90 active:scale-95 text-white text-xs font-bold rounded-2xl transition shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <MessageCircle className="w-4 h-4" />
                            <span>同意并私聊</span>
                          </button>
                        )}
                        <button
                          disabled={respondingId === selectedMail.id}
                          onClick={() => handleFriendResponse(selectedMail, 'rejected')}
                          className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 text-xs font-semibold rounded-2xl transition border border-slate-200 dark:border-slate-700 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <X className="w-4 h-4" />
                          <span>拒绝申请</span>
                        </button>
                      </div>
                    )}

                    {/* 好友通过通知快捷前往私聊 */}
                    {selectedMail.type === 'friend_accepted' && selectedMail.fromPersonaId && (
                      <div className="pt-4 flex items-center gap-2.5 border-t border-slate-100 dark:border-slate-800">
                        <button
                          onClick={() => {
                            onClose();
                            navigate(`/private-chat/${selectedMail.fromPersonaId}`);
                          }}
                          className="px-4 py-2 bg-gradient-to-r from-sky-500 to-cyan-500 hover:opacity-90 active:scale-95 text-white text-xs font-bold rounded-2xl transition shadow-md flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>前往私聊</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-20 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
                  <Sparkles className="w-8 h-8 text-purple-300 animate-pulse" />
                  <p className="text-xs font-medium">点击左侧列表选择一封邮件查看详情</p>
                </div>
              )}
            </div>

          </div>

          {/* Footer 底部状态条 */}
          <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between flex-shrink-0">
            <span>共 {mailItems.length} 封邮件 ({unreadCount} 封未读)</span>
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-medium text-xs transition cursor-pointer"
            >
              关闭
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default MailboxModal;
