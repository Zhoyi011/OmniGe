// client/src/components/layout/TabletLayout.tsx
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { auth } from '../../firebase/config';
import { authApi, type User, type Persona } from '../../services/api';
import { useAppData } from '../../contexts/AppDataContext';
import { useLogout } from '../../contexts/LogoutContext';
import DiamondBalance from '../diamond/DiamondBalance';
import { ConnectionStatus } from '../common/ConnectionStatus';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';
import { useAFK } from '../../contexts/AFKContext';
import { useFriend } from '../../contexts/FriendContext';
import AddFriendModal from '../friends/AddFriendModal';
import FriendList from '../friends/FriendList';
import FriendRequests from '../friends/FriendRequests';
import MailboxModal from '../common/MailboxModal';
import PrivateChat from '../chat/PrivateChat';
import { 
  Users, UserPlus, Mail, LogOut, Settings, User as UserIcon, 
  Home, MessageCircle, Newspaper, Search, ShoppingBag, Wallet,
  Menu, Lock, BookOpen, ChevronDown, Mic, MessageSquare, Gamepad2, Sparkles
} from 'lucide-react';

interface Props {
  children: React.ReactNode;
}

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

// ========== 动画变体 ==========
const overlayVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.2 } }
};

const drawerVariants: Variants = {
  hidden: { x: '-100%' },
  visible: { x: 0, transition: { type: "spring", damping: 25, stiffness: 200 } },
  exit: { x: '-100%', transition: { type: "spring", damping: 25, stiffness: 200 } }
};

const menuItemVariants: Variants = {
  hidden: (i: number) => ({ x: -20, opacity: 0 }),
  visible: (i: number) => ({ x: 0, opacity: 1, transition: { delay: i * 0.04, duration: 0.25 } }),
  tap: { scale: 0.97 }
};

const getExpPercentage = (persona: Persona | null): number => {
  const exp = persona?.exp || 0;
  const level = persona?.level || 1;
  const expNeeded = 50 + (level - 1) * 25;
  return Math.min((exp / expNeeded) * 100, 100);
};

const getExpText = (persona: Persona | null): string => {
  const exp = persona?.exp || 0;
  const level = persona?.level || 1;
  const expNeeded = 50 + (level - 1) * 25;
  return `${exp}/${expNeeded}`;
};

const TabletLayoutContent: React.FC<Props> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { enterAFKManually } = useAFK();
  const { unreadCount: friendUnreadCount } = useFriend();
  
  const { unreadTotal, currentPersona, switchPersona, personas: personasList } = useAppData();
  const myPersonas = personasList;
  
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userData, setUserData] = useState<User | null>(null);
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const personaMenuRef = useRef<HTMLDivElement>(null);
  const user = auth.currentUser;

  // 好友与邮件箱相关状态
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showFriendList, setShowFriendList] = useState(false);
  const [showFriendRequests, setShowFriendRequests] = useState(false);
  const [showMailboxModal, setShowMailboxModal] = useState(false);
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{ id: string; name: string; avatar?: string; number?: number } | null>(null);

  // 加载用户数据
  useEffect(() => {
    const loadUserData = async () => {
      if (!user) return;
      try {
        const data = await authApi.getCurrentUser();
        setUserData(data);
      } catch (error) {
        console.error('加载用户数据失败:', error);
      }
    };
    loadUserData();
  }, [user]);

  // 切换角色
  const handleSwitchPersona = useCallback(async (persona: Persona) => {
    const success = await switchPersona(persona);
    if (success) {
      toast.success(`已切换至 ${persona.displayName || persona.name}`);
      setShowPersonaMenu(false);
    } else {
      toast.error('切换失败');
    }
  }, [switchPersona]);

  // 点击外部关闭侧边栏和角色面板
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('.menu-trigger')) {
        setSidebarOpen(false);
      }
      if (personaMenuRef.current && !personaMenuRef.current.contains(e.target as Node)) {
        setShowPersonaMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleNavigate = useCallback((path: string) => {
    navigate(path);
    setSidebarOpen(false);
  }, [navigate]);

  const { logoutWithTransition } = useLogout();

  const handleLogout = useCallback(async () => {
    await logoutWithTransition();
  }, [logoutWithTransition]);

  const isActive = useCallback((path: string) => {
    if (path === '/chat') return location.pathname === '/chat' || location.pathname.startsWith('/chat?');
    if (path === '/moxiangge') return location.pathname === '/moxiangge' || location.pathname.startsWith('/moxiangge/');
    if (path === '/tianyige') return location.pathname === '/tianyige';
    if (path === '/voice-rooms') return location.pathname === '/voice-rooms' || location.pathname.startsWith('/voice-room/');
    return location.pathname === path;
  }, [location.pathname]);

  const frameName = getFrameNameFromUrl(currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame);
  const displayName = currentPersona?.displayName || currentPersona?.name || '选择角色';

  // 页面标题映射
  const pageTitle = useMemo(() => {
    const path = location.pathname;
    if (path === '/chat' || path.startsWith('/chat?')) return '聊天室';
    if (path === '/feed') return '动态广场';
    if (path === '/home') return '个人主页';
    if (path === '/persona') return '角色管理';
    if (path === '/shop') return '奇妙商城';
    if (path === '/inventory') return '我的背包';
    if (path === '/search') return '全局搜索';
    if (path === '/settings') return '账号设置';
    if (path === '/changelog') return '更新日志';
    if (path === '/wallet') return '我的钱包';
    if (path === '/moxiangge') return '墨香阁';
    if (path === '/activity') return '活动中心';
    if (path === '/voice-rooms' || path.startsWith('/voice-room/')) return '星海语音房';
    if (path === '/tianyige') return '天仪阁';
    if (path === '/author/dashboard') return '作者控制台';
    return '万物阁';
  }, [location.pathname]);

  // 计算经验值文本
  const expText = useMemo(() => getExpText(currentPersona), [currentPersona]);

  // 统一分组菜单（统一集中在侧边菜单 drawer）
  const menuGroups = useMemo(() => [
    {
      title: '皮角管理',
      items: [
        { icon: <Settings className="w-4.5 h-4.5 text-indigo-500" />, label: '角色主页设置', action: 'personaSettings' },
        { icon: <UserIcon className="w-4.5 h-4.5 text-purple-500" />, label: '角色管理', action: 'persona' },
      ]
    },
    {
      title: '社交互动',
      items: [
        { icon: <Users className="w-4.5 h-4.5 text-emerald-500" />, label: '好友列表', action: 'friends' },
        { icon: <UserPlus className="w-4.5 h-4.5 text-pink-500" />, label: '添加好友', action: 'addFriend' },
        { icon: <Mail className="w-4.5 h-4.5 text-amber-500" />, label: '全能收件箱', action: 'mailbox', badge: friendUnreadCount },
      ]
    },
    {
      title: '奇妙世界',
      items: [
        { icon: <span className="text-base">💒</span>, label: '婚礼大厅', action: 'wedding' },
        { icon: <MessageCircle className="w-4.5 h-4.5 text-blue-500" />, label: '聊天室', action: 'chat', badge: unreadTotal },
        { icon: <Newspaper className="w-4.5 h-4.5 text-cyan-500" />, label: '动态广场', action: 'feed' },
        { icon: <Home className="w-4.5 h-4.5 text-indigo-500" />, label: '个人主页', action: 'home' },
        { icon: <Gamepad2 className="w-4.5 h-4.5 text-purple-500" />, label: '活动中心 (小游戏)', action: 'activityCenter' },
        { icon: <Mic className="w-4.5 h-4.5 text-violet-500" />, label: '星海语音房', action: 'voiceRooms' },
        { icon: <BookOpen className="w-4.5 h-4.5 text-amber-500" />, label: '墨香阁', action: 'novel' },
        { icon: <Sparkles className="w-4.5 h-4.5 text-indigo-400" />, label: '天仪阁', action: 'tianyige' },
        { icon: <ShoppingBag className="w-4.5 h-4.5 text-sky-500" />, label: '奇妙商城', action: 'shop' },
        { icon: <Wallet className="w-4.5 h-4.5 text-emerald-500" />, label: '我的钱包', action: 'wallet' },
      ]
    },
    {
      title: '系统服务',
      items: [
        { icon: <Search className="w-4.5 h-4.5 text-sky-500" />, label: '全局搜索', action: 'search' },
        { icon: <Lock className="w-4.5 h-4.5 text-indigo-500" />, label: '隐私模式', action: 'afk' },
        { icon: <Settings className="w-4.5 h-4.5 text-slate-500" />, label: '账号设置', action: 'settings' },
        { icon: <MessageSquare className="w-4.5 h-4.5 text-cyan-500" />, label: '意见 & Bug反馈', action: 'feedback' },
        ...((userData?.role === 'admin' || userData?.role === 'super_admin' || userData?.role === 'owner') ? [
          { icon: <Lock className="w-4.5 h-4.5 text-amber-500" />, label: '管理员面板', action: 'adminDashboard' }
        ] : [])
      ]
    }
  ], [friendUnreadCount, unreadTotal]);

  const handleMenuAction = useCallback((action: string) => {
    setSidebarOpen(false);
    switch (action) {
      case 'personaSettings':
        if (currentPersona) {
          navigate(`/persona/${currentPersona._id}`);
        } else {
          toast.error('您还没有选择角色');
        }
        break;
      case 'persona':
        navigate('/persona');
        break;
      case 'friends':
        setShowFriendList(true);
        break;
      case 'addFriend':
        setShowAddFriendModal(true);
        break;
      case 'requests':
      case 'mailbox':
        setShowMailboxModal(true);
        break;
      case 'chat':
        navigate('/chat');
        break;
      case 'wedding':
        navigate('/wedding');
        break;
      case 'feed':
        navigate('/feed');
        break;
      case 'home':
        navigate('/home');
        break;
      case 'activityCenter':
        navigate('/activity');
        break;
      case 'voiceRooms':
        navigate('/voice-rooms');
        break;
      case 'novel':
        navigate('/moxiangge');
        break;
      case 'tianyige':
        navigate('/tianyige');
        break;
      case 'shop':
        navigate('/shop');
        break;
      case 'wallet':
        navigate('/wallet');
        break;
      case 'search':
        navigate('/search');
        break;
      case 'afk':
        enterAFKManually();
        break;
      case 'settings':
        navigate('/settings');
        break;
      case 'feedback':
        navigate('/feedback');
        break;
    }
  }, [currentPersona, navigate, enterAFKManually]);

  return (
    <div className="h-screen bg-gradient-to-br from-gray-50 via-gray-100 to-gray-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex flex-col overflow-hidden">
      {/* 顶部导航栏 (平板专属：干净简约，仅保留菜单、标题、状态、角色切换) */}
      <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-gray-200/80 dark:border-slate-800/80 px-4 py-3 flex items-center justify-between sticky top-0 z-20 shadow-sm safe-top">
        <div className="flex items-center gap-3">
          <motion.button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="menu-trigger p-2 text-gray-600 dark:text-gray-300 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-xl hover:bg-indigo-50 dark:hover:bg-slate-800/80 transition-all duration-200 relative"
            whileTap={{ scale: 0.95 }}
            title="打开菜单"
          >
            <Menu className="w-5 h-5" />
            {(friendUnreadCount > 0 || unreadTotal > 0) && (
              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-rose-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
            )}
          </motion.button>
          
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => navigate('/chat')}>
            <img src="/favicon.svg" alt="Logo" className="w-8 h-8 drop-shadow-sm" />
            <div>
              <h1 className="text-base font-bold bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent">
                万物阁
              </h1>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 font-medium -mt-0.5">
                {pageTitle}
              </p>
            </div>
          </div>
        </div>

        {/* 右侧统一控件：婚礼大厅、网络状态、钻石、角色 */}
        <div className="flex items-center gap-3">
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={() => navigate('/wedding')}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-pink-500/20 via-rose-500/20 to-amber-500/20 hover:from-pink-500/30 hover:to-rose-500/30 border border-pink-400/40 text-pink-600 dark:text-pink-300 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all duration-200"
            title="婚礼大厅"
          >
            <span className="animate-pulse">💒</span>
            <span>婚礼大厅</span>
          </motion.button>

          <ConnectionStatus showText={false} />
          <DiamondBalance size="sm" />

          {/* 角色切换面板 trigger */}
          <div className="relative" ref={personaMenuRef}>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-gray-100/80 dark:bg-slate-800/80 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-all duration-200 border border-gray-200/50 dark:border-slate-700/50"
            >
              <AvatarFrame
                avatarUrl={currentPersona?.avatar || ''}
                frameName={frameName}
                size="sm"
              />
              <div className="text-left hidden sm:block">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate max-w-[100px]">
                    {displayName}
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-bold flex-shrink-0">
                    Lv.{currentPersona?.level || 1}
                  </span>
                </div>
              </div>
              <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${showPersonaMenu ? 'rotate-180' : ''}`} />
            </motion.button>

            <AnimatePresence>
              {showPersonaMenu && (
                <div className="absolute top-full right-0 mt-2 z-[9999]">
                  <PersonaSwitchPanel
                    personas={personasList}
                    currentPersona={currentPersona}
                    onSelect={handleSwitchPersona}
                    onClose={() => setShowPersonaMenu(false)}
                    position="bottom"
                    align="right"
                  />
                </div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* 侧边栏抽屉 (菜单分离统一架构) */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              variants={overlayVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-30"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.div
              ref={sidebarRef}
              variants={drawerVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed left-0 top-0 bottom-0 w-80 bg-white dark:bg-slate-900 shadow-2xl z-40 flex flex-col"
            >
              {/* 头部角色名片 */}
              <div 
                onClick={() => {
                  if (currentPersona) {
                    setSidebarOpen(false);
                    navigate(`/persona/${currentPersona._id}`);
                  }
                }}
                className="p-5 border-b border-gray-100 dark:border-slate-800/80 bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-pink-500/10 cursor-pointer hover:opacity-95 active:scale-[0.98] transition-all"
                title="点击进入角色主页设置"
              >
                <div className="flex items-center gap-3.5">
                  <AvatarFrame
                    avatarUrl={currentPersona?.avatar || ''}
                    frameName={frameName}
                    size="md"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-bold text-gray-800 dark:text-gray-100 text-base truncate">
                        {displayName}
                      </p>
                      <span className="text-[9px] px-2 py-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-bold flex-shrink-0">
                        Lv.{currentPersona?.level || 1}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {currentPersona?.title || '🌱 初入万物'}
                    </p>
                    <div className="mt-2 w-full">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-gray-200 dark:bg-slate-800 rounded-full overflow-hidden">
                          <motion.div 
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500"
                            initial={{ width: 0 }}
                            animate={{ width: `${getExpPercentage(currentPersona)}%` }}
                            transition={{ duration: 0.5 }}
                          />
                        </div>
                        <span className="text-[9px] text-gray-400 dark:text-gray-500 font-mono flex-shrink-0">
                          {expText}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 分组菜单列表 */}
              <div className="flex-1 py-3 overflow-y-auto overflow-x-hidden space-y-4 px-3">
                {menuGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <div className="px-3 py-1 text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-widest border-l-2 border-indigo-500/80 bg-indigo-500/5 dark:bg-indigo-500/10 rounded-r-md">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item, index) => (
                        <motion.button
                          key={item.label}
                          custom={index}
                          variants={menuItemVariants}
                          initial="hidden"
                          animate="visible"
                          whileTap="tap"
                          onClick={() => handleMenuAction(item.action)}
                          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-gray-700 dark:text-slate-300 hover:bg-indigo-50/80 dark:hover:bg-slate-800/80 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all text-sm font-medium"
                        >
                          <div className="flex items-center gap-3">
                            {item.icon}
                            <span>{item.label}</span>
                          </div>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-rose-500 text-white font-bold shadow-sm">
                              {item.badge > 99 ? '99+' : item.badge}
                            </span>
                          )}
                        </motion.button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* 底部退出组 */}
              <div className="p-4 border-t border-gray-100 dark:border-slate-800/80 bg-gray-50/50 dark:bg-slate-900/50">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-all font-semibold text-sm"
                >
                  <LogOut className="w-4 h-4" />
                  <span>退出登录</span>
                </motion.button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 主内容区 */}
      <div className="flex-1 overflow-y-auto overscroll-y-contain">
        {children}
      </div>

      {/* 弹窗组件 */}
      <AddFriendModal 
        isOpen={showAddFriendModal}
        onClose={() => setShowAddFriendModal(false)}
        availablePersonas={myPersonas}
      />

      <AnimatePresence>
        {showFriendList && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md h-[500px] bg-white dark:bg-slate-900 rounded-2xl shadow-xl overflow-hidden border border-gray-200 dark:border-slate-800"
            >
              <FriendList 
                onSelectFriend={(id, name, avatar, number) => {
                  setShowFriendList(false);
                  navigate(`/private-chat/${id}`);
                }}
                onClose={() => setShowFriendList(false)}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showFriendRequests && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md h-[500px] bg-white dark:bg-slate-900 rounded-2xl shadow-xl overflow-hidden border border-gray-200 dark:border-slate-800"
            >
              <FriendRequests 
                onClose={() => setShowFriendRequests(false)}
                onAccept={() => setShowFriendRequests(false)}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <PrivateChat
        isOpen={!!selectedPrivateChat}
        onClose={() => setSelectedPrivateChat(null)}
        targetPersonaId={selectedPrivateChat?.id || ''}
        targetPersonaName={selectedPrivateChat?.name || ''}
        targetPersonaAvatar={selectedPrivateChat?.avatar}
        targetPersonaNumber={selectedPrivateChat?.number}
      />

      <MailboxModal
        isOpen={showMailboxModal}
        onClose={() => setShowMailboxModal(false)}
      />
    </div>
  );
};

const TabletLayout: React.FC<Props> = ({ children }) => {
  return <TabletLayoutContent>{children}</TabletLayoutContent>;
};

export default TabletLayout;
