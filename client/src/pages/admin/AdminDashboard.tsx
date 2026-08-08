import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Shield, Activity, Users, FileText, CheckCircle, AlertTriangle, 
  Trash2, Play, Lock, Unlock, Clock, ShieldAlert, Check, X, RefreshCw,
  BookOpen, MessageSquare, ArrowLeft, Search, UserX, UserCheck, RotateCcw, 
  Filter, Send, CornerDownLeft, Eye
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { novelApi } from '../../services/api';
import AvatarFrame from '../../components/common/AvatarFrame';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface Report {
  _id: string;
  reporterUserId: { _id: string; username: string } | null;
  reporterPersonaId: { _id: string; name: string; displayName?: string } | null;
  targetType: 'room' | 'persona' | 'post' | 'comment';
  targetId: string;
  targetName?: string;
  reason: string;
  description: string;
  status: 'pending' | 'resolved' | 'rejected';
  adminNotes?: string;
  createdAt: string;
}

interface UserBehavior {
  _id: string;
  userId: { _id: string; username: string } | null;
  page: string;
  duration: number;
  lastActiveAt: string;
}

interface BlacklistItem {
  ip: string;
  reason: string;
  blockedAt: string;
  blockedBy: string;
}

interface FeedbackItem {
  _id: string;
  type: string;
  title: string;
  content: string;
  status: 'pending' | 'processing' | 'resolved' | 'rejected';
  adminNotes?: string;
  createdAt: string;
  userId?: { username: string; email: string };
}

interface AuthorAppItem {
  _id: string;
  status: 'pending' | 'approved' | 'rejected';
  appliedAt: string;
  diamondCost?: number;
  applicantPersonaId?: { name: string; displayName?: string; avatar?: string; avatarFrame?: string };
  applicantUserId?: { username: string; email: string };
}

interface AdminUserItem {
  _id: string;
  username: string;
  email: string;
  avatar: string;
  role: string;
  status: 'active' | 'banned' | 'muted';
  personaCount?: number;
  createdAt: string;
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'health' | 'reports' | 'feedback' | 'novels' | 'users'>('health');
  
  // 1. 报告状态
  const [reports, setReports] = useState<Report[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'pending' | 'resolved' | 'rejected'>('all');
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [updatingReport, setUpdatingReport] = useState(false);

  // 2. 健康检查状态
  const [healthData, setHealthData] = useState<any>(null);
  const [healthChecking, setHealthChecking] = useState(false);

  // 3. 应用情况与防火墙状态
  const [behaviors, setBehaviors] = useState<UserBehavior[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistItem[]>([]);
  const [firewallLoading, setFirewallLoading] = useState(false);
  const [ipToBlock, setIpToBlock] = useState('');
  const [blockReason, setBlockReason] = useState('');

  // 4. 意见与反馈状态
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState<string>('all');
  const [selectedFeedback, setSelectedFeedback] = useState<FeedbackItem | null>(null);
  const [feedbackReplyText, setFeedbackReplyText] = useState('');
  const [replyingFeedback, setReplyingFeedback] = useState(false);

  // 5. 墨香阁/作者审核状态
  const [authorApps, setAuthorApps] = useState<AuthorAppItem[]>([]);
  const [novelsLoading, setNovelsLoading] = useState(false);
  const [reviewingAppId, setReviewingAppId] = useState<string | null>(null);

  // 6. 用户/角色管理状态与精细化冻结 Modal 状态
  const [usersList, setUsersList] = useState<AdminUserItem[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  
  // 精细化冻结 Modal 状态
  const [freezeTargetUser, setFreezeTargetUser] = useState<AdminUserItem | null>(null);
  const [freezePermissions, setFreezePermissions] = useState<string[]>(['chat', 'posts', 'comments']);
  const [freezeDuration, setFreezeDuration] = useState<string>('24h');
  const [freezeReason, setFreezeReason] = useState<string>('发布不当违规言论');
  const [freezing, setFreezing] = useState(false);

  // ===== API 数据加载逻辑 =====

  // 1. 获取举报
  const fetchReports = async () => {
    setReportsLoading(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/reports`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setReports(data.reports || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setReportsLoading(false);
    }
  };

  // 2. 更新举报状态
  const handleUpdateReportStatus = async (status: 'resolved' | 'rejected') => {
    if (!selectedReport) return;
    setUpdatingReport(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/reports/${selectedReport._id}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status, adminNotes })
      });

      if (response.ok) {
        toast.success('举报更新成功');
        setSelectedReport(null);
        setAdminNotes('');
        fetchReports();
      } else {
        const d = await response.json();
        toast.error(d.error || '更新失败');
      }
    } catch (err) {
      toast.error('网络错误');
    } finally {
      setUpdatingReport(false);
    }
  };

  // 3. 健康检查
  const runHealthCheck = async () => {
    setHealthChecking(true);
    setHealthData(null);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/health-check`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await response.json();
      setHealthData(data);
      if (data.status === 'ok' || data.status === 'OK') {
        toast.success('系统全部功能健康运行中！');
      } else {
        toast.error('诊断发现潜在问题，请查看细节');
      }
    } catch (err) {
      toast.error('诊断接口异常');
    } finally {
      setHealthChecking(false);
    }
  };

  // 4. 获取防火墙 & 停留时长
  const fetchAppStatus = async () => {
    setFirewallLoading(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/app-status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        const behaviorsData = (data.pageStats || data.userBehaviors || []).map((item: any) => ({
          _id: item._id || item.page,
          userId: item.userId || null,
          page: item.page,
          duration: item.totalDuration !== undefined ? item.totalDuration : item.duration,
          lastActiveAt: item.lastActiveAt || new Date().toISOString()
        }));
        setBehaviors(behaviorsData);
        
        const blacklistData = (data.blacklist || []).map((item: any) => ({
          ip: item.ip,
          reason: item.reason,
          blockedAt: item.blockedAt || new Date().toISOString(),
          blockedBy: item.blockedBy || 'System/Admin'
        }));
        setBlacklist(blacklistData);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setFirewallLoading(false);
    }
  };

  // 5. 黑名单切断
  const handleBlockIP = async () => {
    if (!ipToBlock) {
      toast.error('请输入IP地址');
      return;
    }
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/firewall/blacklist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ ip: ipToBlock, reason: blockReason || '管理员手动切断连接', action: 'add' })
      });

      if (response.ok) {
        toast.success(`成功切断并黑名单 IP: ${ipToBlock}`);
        setIpToBlock('');
        setBlockReason('');
        fetchAppStatus();
      }
    } catch (err) {
      toast.error('操作失败');
    }
  };

  const handleUnblockIP = async (ip: string) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/firewall/blacklist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ ip, action: 'remove' })
      });

      if (response.ok) {
        toast.success(`已移出黑名单 IP: ${ip}`);
        fetchAppStatus();
      }
    } catch (err) {
      toast.error('操作失败');
    }
  };

  // 6. 获取意见与反馈
  const fetchFeedbacks = async () => {
    setFeedbackLoading(true);
    try {
      const token = localStorage.getItem('token');
      const queryUrl = feedbackStatusFilter !== 'all' 
        ? `${API_BASE}/feedback/admin/list?status=${feedbackStatusFilter}`
        : `${API_BASE}/feedback/admin/list`;

      const res = await fetch(queryUrl, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setFeedbacks(data.feedbacks || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setFeedbackLoading(false);
    }
  };

  // 回复反馈
  const handleReplyFeedback = async (status: 'resolved' | 'rejected') => {
    if (!selectedFeedback) return;
    setReplyingFeedback(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/feedback/admin/${selectedFeedback._id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status, adminNotes: feedbackReplyText })
      });

      if (res.ok) {
        toast.success('已处理并回复意见反馈');
        setSelectedFeedback(null);
        setFeedbackReplyText('');
        fetchFeedbacks();
      } else {
        toast.error('处理失败');
      }
    } catch (err) {
      toast.error('处理错误');
    } finally {
      setReplyingFeedback(false);
    }
  };

  // 7. 获取墨香阁作者申请
  const fetchAuthorApps = async () => {
    setNovelsLoading(true);
    try {
      const res = await novelApi.getPendingApplications();
      setAuthorApps((res.applications as any) || []);
    } catch (err) {
      console.error(err);
    } finally {
      setNovelsLoading(false);
    }
  };

  const handleReviewAuthorApp = async (id: string, status: 'approved' | 'rejected') => {
    setReviewingAppId(id);
    try {
      await novelApi.reviewApplication(id, status);
      toast.success(status === 'approved' ? '已批准作者权限' : '已驳回作者申请');
      fetchAuthorApps();
    } catch (err) {
      toast.error('审核失败');
    } finally {
      setReviewingAppId(null);
    }
  };

  // 8. 用户与角色管理
  const fetchUsers = async () => {
    setUsersLoading(true);
    try {
      const token = localStorage.getItem('token');
      const query = userSearchQuery ? `?search=${encodeURIComponent(userSearchQuery)}` : '';
      const res = await fetch(`${API_BASE}/admin/users${query}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUsersList(data.users || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setUsersLoading(false);
    }
  };

  const handleUnbanUser = async (userId: string) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${userId}/unban`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '已成功解封该用户并下发通知邮件！');
        fetchUsers();
      } else {
        toast.error(data.error || '解封失败');
      }
    } catch (err) {
      toast.error('网络请求异常');
    }
  };

  const handleSubmitFreeze = async () => {
    if (!freezeTargetUser) return;
    setFreezing(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${freezeTargetUser._id}/freeze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          permissions: freezePermissions,
          duration: freezeDuration,
          reason: freezeReason
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '精细化冻结及全能邮件通知已完成！');
        setFreezeTargetUser(null);
        fetchUsers();
      } else {
        toast.error(data.error || '精细化冻结下发失败');
      }
    } catch (err) {
      toast.error('网络请求异常');
    } finally {
      setFreezing(false);
    }
  };

  const handleToggleUserStatus = async (userId: string, targetStatus: 'active' | 'banned' | 'muted') => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${userId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: targetStatus })
      });
      if (res.ok) {
        toast.success(`已更新用户状态为 ${targetStatus}`);
        fetchUsers();
      } else {
        const d = await res.json();
        toast.error(d.error || '无法修改状态');
      }
    } catch (err) {
      toast.error('操作失败');
    }
  };

  const handleResetUserAvatar = async (userId: string) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/users/${userId}/reset-avatar`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('已重置用户头像为默认状态');
        fetchUsers();
      }
    } catch (err) {
      toast.error('重置失败');
    }
  };

  useEffect(() => {
    fetchReports();
    fetchAppStatus();
    fetchFeedbacks();
    fetchAuthorApps();
    fetchUsers();
  }, []);

  const filteredReports = reports.filter(r => {
    if (reportFilter === 'all') return true;
    return r.status === reportFilter;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-orange-500/30 selection:text-orange-200">
      
      {/* 1. Header 顶栏: 含有亮眼的【← 返回主页】按钮 */}
      <header className="bg-gradient-to-r from-purple-950 via-slate-900 to-indigo-950 border-b border-orange-500/20 px-6 py-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/chat')}
            className="px-4 py-2.5 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 active:scale-95 text-white font-bold text-sm rounded-2xl shadow-lg shadow-orange-950/40 border border-orange-300/30 transition flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>← 返回主页</span>
          </button>

          <div className="flex items-center gap-2.5 ml-2">
            <div className="bg-purple-500/20 p-2.5 rounded-2xl border border-purple-500/30 text-orange-400">
              <ShieldAlert className="w-7 h-7 animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight bg-gradient-to-r from-orange-200 via-purple-200 to-white bg-clip-text text-transparent">
                万物阁大一统超级管理面板
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                全站高防诊断、意见回复、作者审核、举报信箱及用户管辖控制台
              </p>
            </div>
          </div>
        </div>

        <button 
          onClick={() => {
            fetchReports();
            fetchAppStatus();
            fetchFeedbacks();
            fetchAuthorApps();
            fetchUsers();
            toast.success('超级管理面板全量数据已同步');
          }}
          className="px-4 py-2 bg-slate-800/80 hover:bg-slate-700/80 active:scale-95 transition-all rounded-xl border border-purple-500/20 flex items-center gap-2 text-xs font-semibold text-purple-200 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>全量数据同步</span>
        </button>
      </header>

      {/* 2. 大一统 5 大 Tab 导航 */}
      <div className="bg-slate-900/90 border-b border-purple-500/20 px-6 flex gap-2 overflow-x-auto scrollbar-none">
        {[
          { id: 'health', label: '📊 系统全面健康诊断', count: null },
          { id: 'reports', label: '🚩 举报管理邮件', count: reports.filter(r => r.status === 'pending').length },
          { id: 'feedback', label: '💡 意见与反馈管理', count: feedbacks.filter(f => f.status === 'pending').length },
          { id: 'novels', label: '📚 墨香阁小说/作者审核', count: authorApps.filter(a => a.status === 'pending').length },
          { id: 'users', label: '👥 用户/角色管理', count: null }
        ].map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`py-4 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'border-orange-500 text-orange-400 bg-orange-500/10'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && tab.count > 0 && (
                <span className="bg-rose-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full animate-bounce">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 3. 主面板视图区域 */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
        <AnimatePresence mode="wait">

          {/* TAB 1: 📊 系统全面健康诊断与高防防火墙 */}
          {activeTab === 'health' && (
            <motion.div
              key="health-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              {/* 体检区域 */}
              <div className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-6 shadow-xl space-y-6 backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-purple-500/10 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-orange-300 flex items-center gap-2">
                      <Activity className="w-5 h-5 text-orange-400" />
                      <span>接口与全站核心功能一键深度体检</span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">全面检验 API 路由分派、数据库读写响应、物理宿主机资源及服务稳定状态</p>
                  </div>
                  <button
                    onClick={runHealthCheck}
                    disabled={healthChecking}
                    className="py-2.5 px-5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 active:scale-95 text-white font-bold text-xs rounded-2xl shadow-lg shadow-teal-950/40 transition flex items-center gap-2 cursor-pointer"
                  >
                    {healthChecking ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-white" />
                    )}
                    <span>{healthChecking ? '体检进行中...' : '启动全量健康诊测'}</span>
                  </button>
                </div>

                {!healthChecking && !healthData && (
                  <div className="py-12 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
                    <Activity className="w-12 h-12 text-teal-500/30 animate-pulse" />
                    <p className="text-xs">点击右上角“启动全量健康诊测”查看实时报告</p>
                  </div>
                )}

                {healthData && (
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="p-4 bg-slate-950/60 rounded-2xl border border-purple-500/20 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-bold text-slate-200">🗄️ 数据库服务 (MongoDB)</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                          healthData.checks?.database?.status === 'ok' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}>
                          {healthData.checks?.database?.status === 'ok' ? '连接完美' : '连接异常'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{healthData.checks?.database?.message}</p>
                    </div>

                    <div className="p-4 bg-slate-950/60 rounded-2xl border border-purple-500/20 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-bold text-slate-200">🚀 Express 路由分发引擎</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-500/20 text-emerald-300">
                          正常
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{healthData.checks?.routing?.message}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* 高防防火墙 & IP 切断 */}
              <div className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-6 shadow-xl space-y-6 backdrop-blur-md">
                <div>
                  <h3 className="text-lg font-bold text-rose-400 flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-rose-500 animate-bounce" />
                    <span>高防安全防火墙：切断攻击连接 & 永久黑名单</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">如遇恶意攻击，下发黑名单指令可瞬间切断该 IP 的全部 Socket 及接口访问</p>
                </div>

                <div className="grid md:grid-cols-2 gap-6 items-start">
                  <div className="p-4 bg-rose-950/30 border border-rose-500/30 rounded-2xl space-y-3">
                    <h4 className="text-xs font-bold text-rose-300 uppercase flex items-center gap-1.5">
                      <Lock className="w-4 h-4" />
                      <span>下发黑名单拦截指令</span>
                    </h4>
                    <input
                      type="text"
                      value={ipToBlock}
                      onChange={(e) => setIpToBlock(e.target.value)}
                      placeholder="IP 地址 (如: 192.168.1.100)"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-800 bg-slate-950 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <textarea
                      rows={2}
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="拦截原因 (如: 恶意刷接口/暴力破解)"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-800 bg-slate-950 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                    />
                    <button
                      onClick={handleBlockIP}
                      className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-lg shadow-rose-950/50"
                    >
                      <ShieldAlert className="w-4 h-4" />
                      <span>立即切断连接并加入黑名单</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-slate-300 uppercase">
                      🛡️ 已拉黑高危 IP 列表 ({blacklist.length})
                    </h4>
                    {blacklist.length === 0 ? (
                      <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-2xl text-xs">
                        当前防护库干净，暂无拦截记录
                      </div>
                    ) : (
                      <div className="border border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-800">
                        {blacklist.map((item, idx) => (
                          <div key={idx} className="p-3 flex items-center justify-between text-xs bg-slate-950/40">
                            <div>
                              <p className="font-mono font-bold text-rose-400">{item.ip}</p>
                              <p className="text-slate-400 text-[11px] mt-0.5">{item.reason}</p>
                            </div>
                            <button
                              onClick={() => handleUnblockIP(item.ip)}
                              className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 rounded-lg text-[11px] border border-emerald-500/20 transition cursor-pointer"
                            >
                              解封
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* TAB 2: 🚩 举报管理邮件 */}
          {activeTab === 'reports' && (
            <motion.div
              key="reports-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              <div className="flex gap-2 bg-slate-900 p-1.5 rounded-2xl border border-purple-500/20 max-w-sm">
                {(['all', 'pending', 'resolved', 'rejected'] as const).map((filter) => {
                  const labels = { all: '全部举报', pending: '待处理', resolved: '已解决', rejected: '已驳回' };
                  return (
                    <button
                      key={filter}
                      onClick={() => setReportFilter(filter)}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        reportFilter === filter
                          ? 'bg-orange-500 text-white shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {labels[filter]}
                    </button>
                  );
                })}
              </div>

              {filteredReports.length === 0 ? (
                <div className="py-20 text-center text-slate-500 bg-slate-900/60 border border-slate-800 rounded-3xl">
                  🎉 暂无相关举报记录
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {filteredReports.map((report) => (
                    <div 
                      key={report._id}
                      className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-5 space-y-3 flex flex-col justify-between shadow-xl"
                    >
                      <div className="space-y-2">
                        <div className="flex justify-between items-center">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            report.status === 'pending' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' :
                            report.status === 'resolved' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' :
                            'bg-slate-800 text-slate-400'
                          }`}>
                            {report.status === 'pending' ? '待处理' : report.status === 'resolved' ? '已处理' : '已驳回'}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {new Date(report.createdAt).toLocaleString()}
                          </span>
                        </div>

                        <div>
                          <p className="text-xs font-bold text-orange-300">举报原因: {report.reason}</p>
                          <p className="text-xs text-slate-300 bg-slate-950 p-3 rounded-2xl border border-slate-800/80 mt-1.5">
                            {report.description}
                          </p>
                        </div>
                      </div>

                      {report.status === 'pending' && (
                        <button
                          onClick={() => {
                            setSelectedReport(report);
                            setAdminNotes(report.adminNotes || '');
                          }}
                          className="w-full py-2 bg-orange-500 hover:bg-orange-400 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>审批处置</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 3: 💡 意见与反馈管理 */}
          {activeTab === 'feedback' && (
            <motion.div
              key="feedback-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              <div className="flex justify-between items-center bg-slate-900/80 border border-purple-500/20 rounded-2xl p-3">
                <div className="flex gap-2">
                  {['all', 'pending', 'processing', 'resolved', 'rejected'].map(st => (
                    <button
                      key={st}
                      onClick={() => {
                        setFeedbackStatusFilter(st);
                        fetchFeedbacks();
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        feedbackStatusFilter === st
                          ? 'bg-purple-600 text-white'
                          : 'text-slate-400 hover:bg-white/5'
                      }`}
                    >
                      {st === 'all' ? '全部反馈' : st === 'pending' ? '待处理' : st === 'processing' ? '处理中' : st === 'resolved' ? '已采纳/解决' : '已驳回'}
                    </button>
                  ))}
                </div>
              </div>

              {feedbacks.length === 0 ? (
                <div className="py-16 text-center text-slate-500 bg-slate-900/60 border border-slate-800 rounded-3xl">
                  💡 暂无用户提交的意见与反馈
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {feedbacks.map(fb => (
                    <div key={fb._id} className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-5 space-y-3 shadow-xl">
                      <div className="flex justify-between items-center">
                        <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-purple-500/20 text-purple-300">
                          {fb.type || '意见建议'}
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {new Date(fb.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div>
                        <h4 className="font-bold text-sm text-slate-100">{fb.title || '反馈事件'}</h4>
                        <p className="text-xs text-slate-300 bg-slate-950 p-3 rounded-2xl border border-slate-800/80 mt-1.5">
                          {fb.content}
                        </p>
                      </div>

                      {fb.adminNotes && (
                        <div className="text-xs bg-amber-500/10 text-amber-300 p-2.5 rounded-xl border border-amber-500/20">
                          <strong>管理员回复邮件:</strong> {fb.adminNotes}
                        </div>
                      )}

                      <div className="pt-2 flex gap-2">
                        <button
                          onClick={() => {
                            setSelectedFeedback(fb);
                            setFeedbackReplyText(fb.adminNotes || '');
                          }}
                          className="flex-1 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:opacity-90 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>直接回复并邮件反馈</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 4: 📚 墨香阁小说/作者审核 */}
          {activeTab === 'novels' && (
            <motion.div
              key="novels-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              <div className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-5 shadow-xl space-y-4">
                <h3 className="text-base font-bold text-indigo-300 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-indigo-400" />
                  <span>墨香阁作者入驻资质审核</span>
                </h3>

                {authorApps.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-xs">
                    暂无待审核的创作者资质申请
                  </div>
                ) : (
                  <div className="space-y-3">
                    {authorApps.map(app => (
                      <div key={app._id} className="p-4 bg-slate-950/60 rounded-2xl border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <AvatarFrame
                            avatarUrl={app.applicantPersonaId?.avatar || ''}
                            frameName={app.applicantPersonaId?.avatarFrame}
                            size="sm"
                          />
                          <div>
                            <h4 className="font-bold text-sm text-slate-100">
                              {app.applicantPersonaId?.displayName || app.applicantPersonaId?.name || '申请人'}
                            </h4>
                            <p className="text-xs text-slate-400">账号: {app.applicantUserId?.username || '未知'}</p>
                            <p className="text-[10px] text-slate-500">申请时间: {new Date(app.appliedAt).toLocaleString()}</p>
                          </div>
                        </div>

                        {app.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              disabled={reviewingAppId === app._id}
                              onClick={() => handleReviewAuthorApp(app._id, 'approved')}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>通过审核</span>
                            </button>
                            <button
                              disabled={reviewingAppId === app._id}
                              onClick={() => handleReviewAuthorApp(app._id, 'rejected')}
                              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold border border-slate-700 transition flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>驳回</span>
                            </button>
                          </div>
                        ) : (
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                            app.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}>
                            {app.status === 'approved' ? '已批准' : '已驳回'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* TAB 5: 👥 用户/角色管理 */}
          {activeTab === 'users' && (
            <motion.div
              key="users-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              <div className="flex gap-3 bg-slate-900/80 p-3 rounded-2xl border border-purple-500/20">
                <div className="flex-1 flex items-center gap-2 bg-slate-950 px-3.5 py-2 rounded-xl border border-slate-800">
                  <Search className="w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    placeholder="按用户名或邮箱搜索用户..."
                    className="bg-transparent text-xs text-slate-100 focus:outline-none w-full"
                  />
                </div>
                <button
                  onClick={fetchUsers}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  搜索
                </button>
              </div>

              {usersList.length === 0 ? (
                <div className="py-16 text-center text-slate-500 bg-slate-900/60 border border-slate-800 rounded-3xl">
                  未查找到相关用户
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {usersList.map(u => (
                    <div key={u._id} className="bg-slate-900/80 border border-purple-500/20 rounded-3xl p-5 flex items-start justify-between gap-3 shadow-xl">
                      <div className="flex items-center gap-3">
                        <img 
                          src={u.avatar} 
                          alt="avatar" 
                          className="w-11 h-11 rounded-2xl border border-purple-500/30 object-cover"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-sm text-slate-100">{u.username}</h4>
                            <span className={`px-2 py-0.2 rounded-full text-[10px] font-bold uppercase ${
                              u.role === 'owner' || u.role === 'super_admin' ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30' : 'bg-slate-800 text-slate-400'
                            }`}>
                              {u.role}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400">{u.email}</p>
                          <p className="text-[10px] text-slate-500 mt-1">所属角色皮: {u.personaCount || 0} 个</p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5 items-end">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          u.status === 'banned' ? 'bg-rose-500/20 text-rose-300' :
                          u.status === 'muted' ? 'bg-amber-500/20 text-amber-300' :
                          'bg-emerald-500/20 text-emerald-300'
                        }`}>
                          {u.status === 'banned' ? '已封号' : u.status === 'muted' ? '禁言中' : '状态正常'}
                        </span>

                        <div className="flex items-center gap-1 mt-1">
                          {u.status !== 'banned' ? (
                            <button
                              onClick={() => handleToggleUserStatus(u._id, 'banned')}
                              className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[11px] rounded-lg border border-rose-500/20 transition cursor-pointer"
                            >
                              封号
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleUserStatus(u._id, 'active')}
                              className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[11px] rounded-lg border border-emerald-500/20 transition cursor-pointer"
                            >
                              解封
                            </button>
                          )}
                          <button
                            onClick={() => handleResetUserAvatar(u._id)}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] rounded-lg border border-slate-700 transition cursor-pointer"
                          >
                            重置头像
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      {/* 反馈回复 Modal */}
      <AnimatePresence>
        {selectedFeedback && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[10000] p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-slate-900 border border-purple-500/30 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="bg-gradient-to-r from-purple-900 to-indigo-900 px-6 py-4 flex items-center justify-between text-white border-b border-purple-500/20">
                <h3 className="font-bold text-sm">回复意见与反馈邮件</h3>
                <button onClick={() => setSelectedFeedback(null)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="text-xs space-y-1 bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <p className="font-bold text-purple-300">类型: {selectedFeedback.type}</p>
                  <p className="text-slate-300">{selectedFeedback.content}</p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">回复意见 (将直接作为反馈结果发给用户)</label>
                  <textarea
                    rows={3}
                    value={feedbackReplyText}
                    onChange={(e) => setFeedbackReplyText(e.target.value)}
                    placeholder="请输入回复处理意见..."
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-800 bg-slate-950 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    disabled={replyingFeedback}
                    onClick={() => handleReplyFeedback('rejected')}
                    className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    驳回
                  </button>
                  <button
                    disabled={replyingFeedback}
                    onClick={() => handleReplyFeedback('resolved')}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-xs font-bold rounded-xl transition shadow-lg cursor-pointer"
                  >
                    解决并回复
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 举报处置 Modal */}
      <AnimatePresence>
        {selectedReport && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[10000] p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-slate-900 border border-purple-500/30 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="bg-gradient-to-r from-orange-600 to-amber-600 px-6 py-4 flex items-center justify-between text-white">
                <h3 className="font-bold text-sm">审批处理举报事件</h3>
                <button onClick={() => setSelectedReport(null)} className="text-white/80 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="text-xs space-y-1 bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <p className="font-bold text-orange-300">举报原因: {selectedReport.reason}</p>
                  <p className="text-slate-300">{selectedReport.description}</p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">处置批注说明</label>
                  <textarea
                    rows={3}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="请输入对该案件的处置结果..."
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-800 bg-slate-950 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    disabled={updatingReport}
                    onClick={() => handleUpdateReportStatus('rejected')}
                    className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    驳回
                  </button>
                  <button
                    disabled={updatingReport}
                    onClick={() => handleUpdateReportStatus('resolved')}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-xs font-bold rounded-xl transition shadow-lg cursor-pointer"
                  >
                    确认核实并处理
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
