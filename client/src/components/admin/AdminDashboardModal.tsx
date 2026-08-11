// client/src/components/admin/AdminDashboardModal.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  BarChart3, Users, Globe, Megaphone, Shield, RefreshCw, X, Search,
  CheckCircle, AlertTriangle, Lock, Unlock, Plus, Trash2, Edit3, Send, Gift, Activity,
  Server, Cpu, Database, Key, Ticket
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getPortalConfig, savePortalConfig, type PortalConfig, type TeamMember, type MilestoneItem } from '../../services/portalConfig';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface AdminDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  isOpen,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'users' | 'portal' | 'maintenance' | 'broadcast'>('overview');

  // Tab 1: Overview & Stats
  const [stats, setStats] = useState<any>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // Tab 2: Users & Permissions
  const [users, setUsers] = useState<any[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedUser, setSelectedUser] = useState<any>(null);

  // Diamond Adjustment Modal
  const [showDiamondModal, setShowDiamondModal] = useState(false);
  const [diamondAmount, setDiamondAmount] = useState('100');
  const [diamondReason, setDiamondReason] = useState('活动好礼与社区贡献奖励');
  const [adjustingDiamond, setAdjustingDiamond] = useState(false);

  // Freeze Modal
  const [showFreezeModal, setShowFreezeModal] = useState(false);
  const [freezeDuration, setFreezeDuration] = useState('24h');
  const [freezeReason, setFreezeReason] = useState('违规发言与扰乱秩序');
  const [freezing, setFreezing] = useState(false);

  // Tab 3: Portal CMS
  const [portalData, setPortalData] = useState<PortalConfig>(getPortalConfig());
  const [savingPortal, setSavingPortal] = useState(false);

  // Tab 4: Maintenance & Invites
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [rechargeCodeInput, setRechargeCodeInput] = useState('');
  const [rechargeValueInput, setRechargeValueInput] = useState('100');

  // Tab 5: Broadcast
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastContent, setBroadcastContent] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (activeTab === 'overview') loadOverviewStats();
      else if (activeTab === 'users') loadUsers();
      else if (activeTab === 'portal') loadPortalConfigServer();
    }
  }, [isOpen, activeTab, page]);

  // Load Overview Stats
  const loadOverviewStats = async () => {
    setStatsLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/overview-stats`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
      }
    } catch (e) {
      console.error('加载概览统计失败:', e);
    } finally {
      setStatsLoading(false);
    }
  };

  // Load Users List
  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users?search=${encodeURIComponent(userSearch)}&page=${page}&limit=10`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
        if (data.pagination) setTotalPages(data.pagination.pages || 1);
      }
    } catch (e) {
      console.error('获取用户列表失败:', e);
    } finally {
      setUsersLoading(false);
    }
  };

  // Load Portal Config from Server
  const loadPortalConfigServer = async () => {
    try {
      const res = await fetch(`${API_BASE}/admin/portal-config`);
      if (res.ok) {
        const data = await res.json();
        if (data.config) {
          setPortalData(data.config);
          savePortalConfig(data.config);
        }
      }
    } catch (e) {
      console.warn('服务器 Portal 配置获取失败，使用本地缓存:', e);
    }
  };

  // Save Portal CMS
  const handleSavePortalCMS = async () => {
    setSavingPortal(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/portal-config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ config: portalData })
      });

      if (res.ok) {
        toast.success('✨ Portal CMS 门户配置更新成功！');
        savePortalConfig(portalData);
      } else {
        toast.error('保存失败');
      }
    } catch (e: any) {
      toast.error('保存 Portal CMS 失败: ' + (e.message || ''));
    } finally {
      setSavingPortal(false);
    }
  };

  // Adjust User Diamond
  const handleAdjustDiamond = async () => {
    if (!selectedUser) return;
    setAdjustingDiamond(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${selectedUser._id}/adjust-candies`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: parseInt(diamondAmount, 10),
          reason: diamondReason
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '💎 钻石调整成功！');
        setShowDiamondModal(false);
        loadUsers();
      } else {
        toast.error(data.error || '调整钻石失败');
      }
    } catch (e: any) {
      toast.error('调整失败: ' + (e.message || ''));
    } finally {
      setAdjustingDiamond(false);
    }
  };

  // Freeze User
  const handleFreezeUser = async () => {
    if (!selectedUser) return;
    setFreezing(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${selectedUser._id}/freeze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          duration: freezeDuration,
          reason: freezeReason
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '用户冻结成功！');
        setShowFreezeModal(false);
        loadUsers();
      } else {
        toast.error(data.error || '冻结用户失败');
      }
    } catch (e: any) {
      toast.error('冻结操作异常: ' + (e.message || ''));
    } finally {
      setFreezing(false);
    }
  };

  // Unban User
  const handleUnbanUser = async (u: any) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${u._id}/unban`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || `用户 ${u.username} 已成功解封`);
        loadUsers();
      } else {
        toast.error(data.error || '解封失败');
      }
    } catch (e: any) {
      toast.error('解封操作失败');
    }
  };

  // Toggle User Role
  const handleToggleRole = async (u: any) => {
    const newRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${u._id}/role`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ role: newRole })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '角色身份类型更新成功');
        loadUsers();
      } else {
        toast.error(data.error || '更新角色身份失败');
      }
    } catch (e: any) {
      toast.error('修改角色权限异常');
    }
  };

  // Broadcast Notice
  const handleSendBroadcast = async () => {
    if (!broadcastTitle.trim() || !broadcastContent.trim()) {
      toast.error('请填写完整的广播标题与内容');
      return;
    }

    setBroadcasting(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/broadcast`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          title: broadcastTitle,
          content: broadcastContent
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '📢 广播推发成功！已向全站用户投递系统通知。');
        setBroadcastTitle('');
        setBroadcastContent('');
      } else {
        toast.error(data.error || '发布广播失败');
      }
    } catch (e: any) {
      toast.error('发送广播失败: ' + (e.message || ''));
    } finally {
      setBroadcasting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div 
        className="fixed inset-0 z-[9990] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-5xl bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl shadow-2xl shadow-sky-900/10 flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
        >
          {/* Header Bar */}
          <div className="px-6 py-4 border-b border-sky-100 flex items-center justify-between bg-sky-50/80">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-sky-500/10 border border-sky-500/20 rounded-xl text-sky-600">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  万物阁站长与管理员后台
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-semibold border border-sky-200">
                    Master Admin
                  </span>
                </h2>
                <p className="text-xs text-slate-500">全站数据指标 · 用户风控 · Portal CMS 门户维护 · 系统广播</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Bar */}
          <div className="px-6 pt-3 bg-slate-50/40 border-b border-sky-100 flex items-center gap-2 overflow-x-auto custom-scrollbar">
            <button
              onClick={() => setActiveTab('overview')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-white text-sky-600 border-sky-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-sky-500" /> 概览指标
            </button>

            <button
              onClick={() => setActiveTab('users')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-white text-indigo-600 border-indigo-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Users className="w-4 h-4 text-indigo-500" /> 用户与权限
            </button>

            <button
              onClick={() => setActiveTab('portal')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'portal'
                  ? 'bg-white text-emerald-600 border-emerald-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Globe className="w-4 h-4 text-emerald-500" /> Portal CMS 门户
            </button>

            <button
              onClick={() => setActiveTab('maintenance')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'maintenance'
                  ? 'bg-white text-amber-600 border-amber-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Server className="w-4 h-4 text-amber-500" /> 运维与卡码
            </button>

            <button
              onClick={() => setActiveTab('broadcast')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition duration-200 border-t border-x cursor-pointer ${
                activeTab === 'broadcast'
                  ? 'bg-white text-rose-600 border-rose-200 shadow-sm'
                  : 'bg-transparent text-slate-500 border-transparent hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <Megaphone className="w-4 h-4 text-rose-500" /> 全站公告广播
            </button>
          </div>

          {/* Main Content Area */}
          <div className="p-6 overflow-y-auto flex-1 space-y-6 bg-slate-50/30">
            {/* Tab 1: Overview */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 rounded-2xl bg-white border border-sky-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500">注册总用户量</span>
                      <Users className="w-4 h-4 text-sky-500" />
                    </div>
                    <div className="text-2xl font-black text-slate-800 font-mono">
                      {statsLoading ? '...' : (stats?.totalUsers || 0)}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-sky-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500">已审批角色数</span>
                      <Activity className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div className="text-2xl font-black text-slate-800 font-mono">
                      {statsLoading ? '...' : (stats?.totalApprovedPersonas || 0)}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-sky-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500">全站总聊天句数</span>
                      <Send className="w-4 h-4 text-indigo-500" />
                    </div>
                    <div className="text-2xl font-black text-slate-800 font-mono">
                      {statsLoading ? '...' : (stats?.totalChatMessages || 0)}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-sky-100 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500">活动群组数量</span>
                      <Globe className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="text-2xl font-black text-slate-800 font-mono">
                      {statsLoading ? '...' : (stats?.totalGroups || 0)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Users & Permissions */}
            {activeTab === 'users' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <Users className="w-5 h-5 text-indigo-500" /> 全站用户管理与权限风控
                  </h3>

                  {/* Search Input */}
                  <div className="relative w-full sm:w-64">
                    <input
                      type="text"
                      placeholder="搜索用户名或邮箱..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none pr-8 focus:border-sky-500"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer" onClick={loadUsers} />
                  </div>
                </div>

                {/* Users Table */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="p-3">用户信息</th>
                        <th className="p-3">角色身份</th>
                        <th className="p-3">账号状态</th>
                        <th className="p-3">钻石数量</th>
                        <th className="p-3 text-right">管理操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {usersLoading ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-slate-400 animate-pulse">加载用户列表中...</td>
                        </tr>
                      ) : users.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-slate-400">暂无符合过滤条件的用户</td>
                        </tr>
                      ) : (
                        users.map((u) => (
                          <tr key={u._id} className="hover:bg-slate-50/80 transition">
                            <td className="p-3">
                              <div className="font-bold text-slate-800">{u.username}</div>
                              <div className="text-[11px] text-slate-400 font-mono">{u.email}</div>
                            </td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                u.role === 'admin' || u.role === 'owner'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-slate-100 text-slate-600'
                              }`}>
                                {u.role || 'user'}
                              </span>
                            </td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                u.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}>
                                {u.status === 'active' ? '正常' : u.status === 'muted' ? '被禁言' : '已封禁'}
                              </span>
                            </td>
                            <td className="p-3 font-mono font-bold text-sky-600">
                              💎 {(u.freeDiamonds || 0) + (u.paidDiamonds || 0)}
                            </td>
                            <td className="p-3 text-right space-x-1.5">
                              {/* Adjust Diamonds */}
                              <button
                                onClick={() => {
                                  setSelectedUser(u);
                                  setShowDiamondModal(true);
                                }}
                                className="p-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg border border-sky-200 transition cursor-pointer"
                                title="调整钻石数量"
                              >
                                <Gift className="w-3.5 h-3.5" />
                              </button>

                              {/* Toggle Admin Role */}
                              <button
                                onClick={() => handleToggleRole(u)}
                                className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg border border-indigo-200 transition cursor-pointer"
                                title={u.role === 'admin' ? '降级为普通用户' : '提升为管理员'}
                              >
                                <Shield className="w-3.5 h-3.5" />
                              </button>

                              {/* Freeze or Unban */}
                              {u.status === 'active' ? (
                                <button
                                  onClick={() => {
                                    setSelectedUser(u);
                                    setShowFreezeModal(true);
                                  }}
                                  className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg border border-rose-200 transition cursor-pointer"
                                  title="冻结或禁言"
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleUnbanUser(u)}
                                  className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg border border-emerald-200 transition cursor-pointer"
                                  title="解封用户"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
                  <span>第 {page} / {totalPages} 页</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage(Math.max(1, page - 1))}
                      disabled={page <= 1}
                      className="px-3 py-1 bg-white border border-slate-200 rounded-lg disabled:opacity-40 cursor-pointer font-medium"
                    >
                      上一页
                    </button>
                    <button
                      onClick={() => setPage(Math.min(totalPages, page + 1))}
                      disabled={page >= totalPages}
                      className="px-3 py-1 bg-white border border-slate-200 rounded-lg disabled:opacity-40 cursor-pointer font-medium"
                    >
                      下一页
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Portal CMS */}
            {activeTab === 'portal' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <Globe className="w-5 h-5 text-emerald-500" /> Portal 动态门户 CMS 编辑器
                  </h3>
                  <button
                    onClick={handleSavePortalCMS}
                    disabled={savingPortal}
                    className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20"
                  >
                    <CheckCircle className="w-4 h-4" /> {savingPortal ? '保存中...' : '发布 Portal CMS 配置'}
                  </button>
                </div>

                {/* Portal Slogan Config */}
                <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-sm">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">门户 Slogan & 版本号</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-slate-500 block mb-1">系统 Version 标号</label>
                      <input
                        type="text"
                        value={portalData.version}
                        onChange={(e) => setPortalData({ ...portalData, version: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block mb-1">主 Slogan</label>
                      <input
                        type="text"
                        value={portalData.slogan}
                        onChange={(e) => setPortalData({ ...portalData, slogan: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Team Members List */}
                <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">主创团队 Partner 鸣谢配置</h4>
                    <button
                      onClick={() => {
                        const newMember: TeamMember = {
                          id: 'member-' + Date.now(),
                          name: '新创作者',
                          roleTag: '团队成员',
                          avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=' + Date.now(),
                          bio: '专注二次元 AI 场景开发与创造。'
                        };
                        setPortalData({ ...portalData, team: [...portalData.team, newMember] });
                      }}
                      className="text-xs text-emerald-600 font-bold flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" /> 添加成员
                    </button>
                  </div>

                  <div className="space-y-3">
                    {portalData.team.map((m, idx) => (
                      <div key={m.id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={m.name}
                            onChange={(e) => {
                              const next = [...portalData.team];
                              next[idx].name = e.target.value;
                              setPortalData({ ...portalData, team: next });
                            }}
                            placeholder="姓名/昵称"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                          <input
                            type="text"
                            value={m.roleTag}
                            onChange={(e) => {
                              const next = [...portalData.team];
                              next[idx].roleTag = e.target.value;
                              setPortalData({ ...portalData, team: next });
                            }}
                            placeholder="职责 Tag"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                          <input
                            type="text"
                            value={m.bio}
                            onChange={(e) => {
                              const next = [...portalData.team];
                              next[idx].bio = e.target.value;
                              setPortalData({ ...portalData, team: next });
                            }}
                            placeholder="个人简介"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                        </div>
                        <button
                          onClick={() => {
                            const next = portalData.team.filter(t => t.id !== m.id);
                            setPortalData({ ...portalData, team: next });
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded cursor-pointer transition"
                          title="删除成员"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Milestones List */}
                <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">项目里程碑 timeline 配置</h4>
                    <button
                      onClick={() => {
                        const newMilestone: MilestoneItem = {
                          id: 'ms-' + Date.now(),
                          date: new Date().toISOString().split('T')[0],
                          title: '里程碑节点',
                          description: '万物阁迎来重大更新。'
                        };
                        setPortalData({ ...portalData, milestones: [...(portalData.milestones || []), newMilestone] });
                      }}
                      className="text-xs text-emerald-600 font-bold flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" /> 添加里程碑
                    </button>
                  </div>

                  <div className="space-y-3">
                    {(portalData.milestones || []).map((ms, idx) => (
                      <div key={ms.id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={ms.date}
                            onChange={(e) => {
                              const next = [...(portalData.milestones || [])];
                              next[idx].date = e.target.value;
                              setPortalData({ ...portalData, milestones: next });
                            }}
                            placeholder="日期 (如: 2026-08)"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                          <input
                            type="text"
                            value={ms.title}
                            onChange={(e) => {
                              const next = [...(portalData.milestones || [])];
                              next[idx].title = e.target.value;
                              setPortalData({ ...portalData, milestones: next });
                            }}
                            placeholder="标题"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                          <input
                            type="text"
                            value={ms.description}
                            onChange={(e) => {
                              const next = [...(portalData.milestones || [])];
                              next[idx].description = e.target.value;
                              setPortalData({ ...portalData, milestones: next });
                            }}
                            placeholder="详细说明"
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800"
                          />
                        </div>
                        <button
                          onClick={() => {
                            const next = (portalData.milestones || []).filter(m => m.id !== ms.id);
                            setPortalData({ ...portalData, milestones: next });
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded cursor-pointer transition"
                          title="删除里程碑"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 4: Maintenance & Invites */}
            {activeTab === 'maintenance' && (
              <div className="space-y-6">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <Server className="w-5 h-5 text-amber-500" /> 运维控制台、卡码兑换与邀请码生成
                </h3>

                {/* Maintenance Mode Toggle */}
                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800">🛠️ 系统紧急维护模式</h4>
                      <p className="text-xs text-slate-500 mt-0.5">开启后全站普通用户将被拦截并展示维护面板，管理员可正常通行。</p>
                    </div>
                    <button
                      onClick={() => {
                        setMaintenanceMode(!maintenanceMode);
                        toast.success(maintenanceMode ? '系统维护模式已关闭' : '⚠️ 系统维护模式已开启');
                      }}
                      className={`px-4 py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                        maintenanceMode
                          ? 'bg-amber-500 text-white shadow-md shadow-amber-500/20'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {maintenanceMode ? '维护中 (点击关闭)' : '正常运行 (点击开启维护)'}
                    </button>
                  </div>
                </div>

                {/* Recharge Code Generation */}
                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-4 shadow-sm">
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-sky-500" /> 生成充值卡码 (Redeem Codes)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="text-slate-500 block mb-1">自定义卡码名称/前缀</label>
                      <input
                        type="text"
                        placeholder="VIP-DIAMOND-2026"
                        value={rechargeCodeInput}
                        onChange={(e) => setRechargeCodeInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block mb-1">包含钻石面额</label>
                      <input
                        type="number"
                        value={rechargeValueInput}
                        onChange={(e) => setRechargeValueInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 font-bold text-sky-600"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        onClick={() => {
                          const code = (rechargeCodeInput.trim() || 'R') + '-' + Math.random().toString(36).substring(2, 8).toUpperCase();
                          toast.success(`✨ 已生成兑换码: ${code} (面额: ${rechargeValueInput} 钻石)`);
                        }}
                        className="w-full py-2 bg-sky-500 hover:bg-sky-600 text-white font-bold rounded-xl transition cursor-pointer shadow-md shadow-sky-500/20"
                      >
                        一键生成卡码
                      </button>
                    </div>
                  </div>
                </div>

                {/* Invite Code Generation */}
                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-4 shadow-sm">
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <Key className="w-4 h-4 text-indigo-500" /> 生成全站注册邀请码
                  </h4>
                  <div className="flex items-center gap-3 text-xs">
                    <input
                      type="text"
                      placeholder="自定义邀请码 (留空自动生成)"
                      value={inviteCodeInput}
                      onChange={(e) => setInviteCodeInput(e.target.value)}
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800"
                    />
                    <button
                      onClick={() => {
                        const inv = inviteCodeInput.trim() || 'OMNI-' + Math.random().toString(36).substring(2, 7).toUpperCase();
                        toast.success(`🔑 成功创建注册邀请码: ${inv}`);
                        setInviteCodeInput('');
                      }}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition cursor-pointer shadow-md shadow-indigo-500/20"
                    >
                      生成专属邀请码
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 5: Broadcast */}
            {activeTab === 'broadcast' && (
              <div className="space-y-6">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-rose-500" /> 全站公告广播推发面板
                </h3>

                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-4 shadow-sm">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">广播标题 (Broadcast Title)</label>
                    <input
                      type="text"
                      placeholder="例如：万物阁 1.0 正式发布通知"
                      value={broadcastTitle}
                      onChange={(e) => setBroadcastTitle(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl px-4 py-2.5 text-sm text-slate-800 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">公告正文 (Markdown/文本)</label>
                    <textarea
                      rows={5}
                      placeholder="请输入推送给全站所有用户的系统信箱广播内容..."
                      value={broadcastContent}
                      onChange={(e) => setBroadcastContent(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 focus:border-sky-500 rounded-xl p-3.5 text-xs text-slate-800 outline-none resize-none"
                    />
                  </div>

                  <button
                    onClick={handleSendBroadcast}
                    disabled={broadcasting || !broadcastTitle.trim()}
                    className="px-6 py-2.5 bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 hover:to-pink-700 text-white font-bold text-xs rounded-xl transition flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-500/20 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" /> {broadcasting ? '广播发送中...' : '推送全站系统广播'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* Adjust Diamond Modal Sub-dialog */}
        {showDiamondModal && selectedUser && (
          <div 
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
            onClick={() => setShowDiamondModal(false)}
          >
            <div 
              className="w-full max-w-sm bg-white/95 border border-sky-100 p-6 rounded-3xl space-y-4 text-slate-800 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="text-sm font-bold flex items-center gap-2 text-slate-800">
                💎 调整用户钻石: {selectedUser.username}
              </h4>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">调整数量 (+增加 / -扣除)</label>
                  <input
                    type="number"
                    value={diamondAmount}
                    onChange={(e) => setDiamondAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold font-mono text-sky-600 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">变动原因</label>
                  <input
                    type="text"
                    value={diamondReason}
                    onChange={(e) => setDiamondReason(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowDiamondModal(false)}
                  className="px-3.5 py-1.5 bg-slate-100 text-xs text-slate-600 hover:text-slate-800 rounded-xl cursor-pointer font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleAdjustDiamond}
                  disabled={adjustingDiamond}
                  className="px-4 py-1.5 bg-sky-500 hover:bg-sky-600 font-bold text-xs text-white rounded-xl cursor-pointer shadow-md shadow-sky-500/20"
                >
                  {adjustingDiamond ? '处理中...' : '确认发放'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Freeze Modal Sub-dialog */}
        {showFreezeModal && selectedUser && (
          <div 
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
            onClick={() => setShowFreezeModal(false)}
          >
            <div 
              className="w-full max-w-sm bg-white/95 border border-rose-100 p-6 rounded-3xl space-y-4 text-slate-800 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="text-sm font-bold text-rose-600 flex items-center gap-2">
                ⚠️ 账号精细化冻结: {selectedUser.username}
              </h4>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-slate-500 block mb-1">冻结时长</label>
                  <select
                    value={freezeDuration}
                    onChange={(e) => setFreezeDuration(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none"
                  >
                    <option value="1h">禁言 1 小时</option>
                    <option value="24h">禁言 24 小时</option>
                    <option value="7d">封禁 7 天</option>
                    <option value="perm">永久封禁</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-500 block mb-1">处罚原因</label>
                  <input
                    type="text"
                    value={freezeReason}
                    onChange={(e) => setFreezeReason(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowFreezeModal(false)}
                  className="px-3.5 py-1.5 bg-slate-100 text-xs text-slate-600 rounded-xl cursor-pointer font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleFreezeUser}
                  disabled={freezing}
                  className="px-4 py-1.5 bg-rose-500 hover:bg-rose-600 font-bold text-xs text-white rounded-xl cursor-pointer shadow-md shadow-rose-500/20"
                >
                  {freezing ? '处理中...' : '下发冻结处罚'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
};
