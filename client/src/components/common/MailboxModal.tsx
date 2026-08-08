import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Mail, Bell, Users, Heart, BookOpen, ShieldAlert, Check, X, 
  Trash2, CheckCheck, ExternalLink, Sparkles, MessageCircle, AlertCircle 
} from 'lucide-react';
import { useAppData } from '../../contexts/AppDataContext';
import { useFriend } from '../../contexts/FriendContext';
import { novelApi } from '../../services/api';
import AvatarFrame from './AvatarFrame';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export type CategoryTab = 'all' | 'friend' | 'social' | 'moxiangge' | 'system';

export const MailboxModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { 
    notifications, 
    friendRequests, 
    authorApplications,
    refreshFriends, 
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead
  } = useAppData();

  const { acceptRequest, rejectRequest } = useFriend();

  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [localReadIds, setLocalReadIds] = useState<Set<string>>(new Set());
  const [deletedMailIds, setDeletedMailIds] = useState<Set<string>>(new Set());

  // 合并各种系统与互动消息生成统一邮件条目
  const mailItems = React.useMemo(() => {
    const list: any[] = [];

    // 1. 好友请求 (好友互动)
    (friendRequests || []).forEach(req => {
      list.push({
        id: `friend_req_${req._id}`,
        rawId: req._id,
        category: 'friend',
        type: 'friend_request',
        title: '收到新的好友申请',
        content: `【${req.fromPersonaId?.displayName || req.fromPersonaId?.name || '用户'}】请求添加你为好友`,
        time: req.createdAt || new Date().toISOString(),
        read: localReadIds.has(`friend_req_${req._id}`),
        fromAvatar: req.fromPersonaId?.avatar,
        fromFrame: req.fromPersonaId?.avatarFrame,
        fromName: req.fromPersonaId?.displayName || req.fromPersonaId?.name,
        actions: 'friend_request_buttons',
        original: req
      });
    });

    // 2. 作者审核 (墨香阁/创作)
    (authorApplications || []).forEach(app => {
      const isApproved = app.status === 'approved';
      const isRejected = app.status === 'rejected';
      if (isApproved || isRejected) {
        list.push({
          id: `author_app_${app._id}`,
          category: 'moxiangge',
          type: 'author_audit',
          title: isApproved ? '🎉 墨香阁作者签约申请通过' : '⚠️ 墨香阁作者申请暂未通过',
          content: isApproved 
            ? '恭喜！您的作者资质审核已顺利通过，现在可以前往墨香阁创作并发布您的专属小说。'
            : '抱歉，您的作者资格申请未通过审核。请检查填写资料后重新提交。',
          time: app.appliedAt || new Date().toISOString(),
          read: localReadIds.has(`author_app_${app._id}`),
          icon: isApproved ? 'check' : 'x'
        });
      }
    });

    // 3. 通用系统通知 (从 Notifications 中拉取)
    (notifications || []).forEach(n => {
      let cat: CategoryTab = 'system';
      if (n.type?.includes('friend') || n.type?.includes('like') || n.type?.includes('comment')) {
        cat = n.type?.includes('friend') ? 'friend' : 'social';
      } else if (n.type?.includes('novel') || n.type?.includes('chapter')) {
        cat = 'moxiangge';
      }

      list.push({
        id: `notif_${n._id}`,
        rawId: n._id,
        category: cat,
        type: n.type || 'system_notice',
        title: n.title || (cat === 'social' ? '动态社交提醒' : cat === 'moxiangge' ? '墨香阁创作通知' : '系统官方通知'),
        content: n.message || n.content || '您有一条新消息，请查收',
        time: n.createdAt || new Date().toISOString(),
        read: n.read || localReadIds.has(`notif_${n._id}`),
        original: n
      });
    });

    // 按时间倒序
    return list
      .filter(item => !deletedMailIds.has(item.id))
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }, [friendRequests, authorApplications, notifications, localReadIds, deletedMailIds]);

  // 根据分类与未读进行筛选
  const filteredMails = mailItems.filter(mail => {
    if (activeTab !== 'all' && mail.category !== activeTab) return false;
    if (readFilter === 'unread' && mail.read) return false;
    return true;
  });

  const unreadCount = mailItems.filter(m => !m.read).length;

  // 处理好友同意/拒绝
  const handleFriendResponse = async (mail: any, status: 'accepted' | 'rejected') => {
    setRespondingId(mail.id);
    try {
      if (status === 'accepted') {
        await acceptRequest(mail.rawId);
        toast.success('已同意好友申请');
      } else {
        await rejectRequest(mail.rawId);
        toast.success('已拒绝好友申请');
      }
      setLocalReadIds(prev => new Set(prev).add(mail.id));
      await refreshFriends();
    } catch (err) {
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

  // 清空已读
  const handleClearRead = () => {
    const readIds = mailItems.filter(m => m.read).map(m => m.id);
    setDeletedMailIds(prev => {
      const next = new Set(prev);
      readIds.forEach(id => next.add(id));
      return next;
    });
    toast.success('已清空所有已读邮件');
  };

  // 单条已读切换
  const handleMailClick = (mail: any) => {
    if (!mail.read) {
      setLocalReadIds(prev => new Set(prev).add(mail.id));
      if (mail.rawId && mail.category !== 'friend') {
        markNotificationRead(mail.rawId);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="bg-slate-900/90 dark:bg-slate-900/95 border border-purple-500/20 rounded-3xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-slate-100 backdrop-blur-2xl"
          onClick={e => e.stopPropagation()}
        >
          {/* Header 顶栏 (固顶) */}
          <div className="bg-gradient-to-r from-purple-900/80 via-indigo-900/80 to-slate-900 px-6 py-5 flex items-center justify-between border-b border-purple-500/20 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-purple-500/20 border border-purple-500/30 rounded-2xl text-purple-300 relative">
                <Mail className="w-6 h-6" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-slate-900 animate-pulse">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight bg-gradient-to-r from-purple-200 via-pink-200 to-white bg-clip-text text-transparent">
                  全能收件箱 (In-App Mailbox)
                </h2>
                <p className="text-xs text-purple-300/70 mt-0.5">
                  全站好友互动、动态消息、墨香阁审核及系统通知统一集合
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Tab Categories 导航分类栏 */}
          <div className="bg-slate-950/60 border-b border-purple-500/10 px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto flex-shrink-0 scrollbar-none">
            <div className="flex items-center gap-1.5 min-w-max">
              {[
                { id: 'all', label: '全部邮件', icon: Mail, count: mailItems.length },
                { id: 'friend', label: '好友互动', icon: Users, count: mailItems.filter(m => m.category === 'friend').length },
                { id: 'social', label: '动态社交', icon: Heart, count: mailItems.filter(m => m.category === 'social').length },
                { id: 'moxiangge', label: '墨香阁/创作', icon: BookOpen, count: mailItems.filter(m => m.category === 'moxiangge').length },
                { id: 'system', label: '系统与安全', icon: ShieldAlert, count: mailItems.filter(m => m.category === 'system').length }
              ].map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as CategoryTab)}
                    className={`px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-900/30 border border-purple-400/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 一键已读 & 清空已读 操作按钮 */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={handleMarkAllRead}
                title="一键已读"
                className="px-2.5 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 text-xs rounded-xl border border-purple-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">一键已读</span>
              </button>
              <button
                onClick={handleClearRead}
                title="清空已读"
                className="px-2.5 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs rounded-xl border border-rose-500/20 transition flex items-center gap-1 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">清空已读</span>
              </button>
            </div>
          </div>

          {/* 邮件列表区 (可滚动) */}
          <div className="p-4 flex-1 overflow-y-auto space-y-3 custom-scrollbar">
            {filteredMails.length === 0 ? (
              <div className="py-20 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
                <div className="w-16 h-16 rounded-full bg-purple-500/10 flex items-center justify-center border border-purple-500/20">
                  <Mail className="w-8 h-8 text-purple-400/50" />
                </div>
                <p className="text-sm font-medium">邮件箱空空如也，暂无相关通知</p>
              </div>
            ) : (
              filteredMails.map((mail) => (
                <div
                  key={mail.id}
                  onClick={() => handleMailClick(mail)}
                  className={`p-4 rounded-2xl border transition-all relative flex flex-col sm:flex-row gap-3 items-start ${
                    !mail.read 
                      ? 'bg-purple-900/20 border-purple-500/40 shadow-lg shadow-purple-950/20' 
                      : 'bg-slate-950/40 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  {/* 未读蓝点 */}
                  {!mail.read && (
                    <span className="absolute top-3 right-3 w-2.5 h-2.5 bg-cyan-400 rounded-full animate-pulse shadow-md shadow-cyan-500/50" />
                  )}

                  {/* 左侧 Icon / 头像 */}
                  <div className="flex-shrink-0 mt-0.5">
                    {mail.fromAvatar ? (
                      <AvatarFrame 
                        avatarUrl={mail.fromAvatar}
                        frameName={mail.fromFrame}
                        size="sm"
                      />
                    ) : (
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                        mail.category === 'friend' ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' :
                        mail.category === 'social' ? 'bg-pink-500/10 border-pink-500/30 text-pink-400' :
                        mail.category === 'moxiangge' ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-400' :
                        'bg-purple-500/10 border-purple-500/30 text-purple-400'
                      }`}>
                        {mail.category === 'friend' ? <Users className="w-5 h-5" /> :
                         mail.category === 'social' ? <Heart className="w-5 h-5" /> :
                         mail.category === 'moxiangge' ? <BookOpen className="w-5 h-5" /> :
                         <Bell className="w-5 h-5" />}
                      </div>
                    )}
                  </div>

                  {/* 中间内容 */}
                  <div className="flex-1 min-w-0 pr-4 space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-sm text-slate-100 truncate">
                        {mail.title}
                      </h4>
                      <span className="text-[10px] text-slate-500">
                        {new Date(mail.time).toLocaleString()}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {mail.content}
                    </p>

                    {/* 好友申请内嵌按钮 */}
                    {mail.actions === 'friend_request_buttons' && (
                      <div className="pt-2 flex items-center gap-2">
                        <button
                          disabled={respondingId === mail.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFriendResponse(mail, 'accepted');
                          }}
                          className="px-3 py-1.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 active:scale-95 text-white text-xs font-bold rounded-xl transition shadow-md flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>同意申请</span>
                        </button>
                        <button
                          disabled={respondingId === mail.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFriendResponse(mail, 'rejected');
                          }}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 transition flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>拒绝</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer 底部状态条 */}
          <div className="px-6 py-3 bg-slate-950/80 border-t border-purple-500/10 text-xs text-slate-400 flex items-center justify-between flex-shrink-0">
            <span>共 {mailItems.length} 封邮件 ({unreadCount} 封未读)</span>
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl font-medium transition cursor-pointer"
            >
              关闭邮件箱
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default MailboxModal;
