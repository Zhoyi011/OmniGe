import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Shield, Activity, Users, FileText, CheckCircle, AlertTriangle, 
  Trash2, Play, Lock, Unlock, Clock, ShieldAlert, Check, X, RefreshCw
} from 'lucide-react';
import toast from 'react-hot-toast';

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

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<'reports' | 'health' | 'firewall'>('reports');
  
  // 报告状态
  const [reports, setReports] = useState<Report[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'pending' | 'resolved' | 'rejected'>('all');
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [updatingReport, setUpdatingReport] = useState(false);

  // 健康检查状态
  const [healthData, setHealthData] = useState<any>(null);
  const [healthChecking, setHealthChecking] = useState(false);

  // 应用情况与防火墙状态
  const [behaviors, setBehaviors] = useState<UserBehavior[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistItem[]>([]);
  const [firewallLoading, setFirewallLoading] = useState(false);
  const [ipToBlock, setIpToBlock] = useState('');
  const [blockReason, setBlockReason] = useState('');

  // 1. 获取举报列表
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
      } else {
        toast.error('加载举报失败');
      }
    } catch (err) {
      console.error(err);
      toast.error('加载举报失败');
    } finally {
      setReportsLoading(false);
    }
  };

  // 2. 更改举报状态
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
        body: JSON.stringify({
          status,
          adminNotes
        })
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
      console.error(err);
      toast.error('网络错误');
    } finally {
      setUpdatingReport(false);
    }
  };

  // 3. 全面健康检查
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
      } else if (data.status === 'WARNING') {
        toast.error('系统完成检查，发现一些潜在问题！');
      } else {
        toast.error('健康检查状态异常，请查看详情');
      }
    } catch (err) {
      console.error(err);
      toast.error('诊断接口异常');
    } finally {
      setHealthChecking(false);
    }
  };

  // 4. 获取应用情况 & 防火墙黑名单
  const fetchAppStatus = async () => {
    setFirewallLoading(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/app-status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        // 如果有 pageStats 则优先使用 pageStats 来展示各页面的累计停留时长
        const behaviorsData = (data.pageStats || data.userBehaviors || data.behaviors || []).map((item: any) => ({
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
          blockedAt: item.blockedAt || item.bannedAt || new Date().toISOString(),
          blockedBy: item.blockedBy || 'System/Admin'
        }));
        setBlacklist(blacklistData);
      } else {
        toast.error('加载统计数据失败');
      }
    } catch (err) {
      console.error(err);
      toast.error('加载统计数据失败');
    } finally {
      setFirewallLoading(false);
    }
  };

  // 5. 黑名单IP / 切断攻击者
  const handleBlockIP = async (ipOverride?: string) => {
    const ip = ipOverride || ipToBlock;
    if (!ip) {
      toast.error('请输入IP地址');
      return;
    }
    const reason = blockReason || '管理员手动切断攻击连接并加入黑名单';
    
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/firewall/blacklist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ ip, reason, action: 'block' })
      });

      if (response.ok) {
        toast.success(`成功切断并黑名单 IP: ${ip}`);
        setIpToBlock('');
        setBlockReason('');
        fetchAppStatus();
      } else {
        const d = await response.json();
        toast.error(d.error || '操作失败');
      }
    } catch (err) {
      console.error(err);
      toast.error('操作失败');
    }
  };

  // 6. 移出黑名单
  const handleUnblockIP = async (ip: string) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/admin/firewall/blacklist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ ip, action: 'unblock' })
      });

      if (response.ok) {
        toast.success(`已移出黑名单 IP: ${ip}`);
        fetchAppStatus();
      } else {
        const d = await response.json();
        toast.error(d.error || '操作失败');
      }
    } catch (err) {
      console.error(err);
      toast.error('操作失败');
    }
  };

  useEffect(() => {
    fetchReports();
    fetchAppStatus();
  }, []);

  const filteredReports = reports.filter(r => {
    if (reportFilter === 'all') return true;
    return r.status === reportFilter;
  });

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-800 dark:text-gray-100 flex flex-col font-sans">
      {/* 头部条 */}
      <header className="bg-gradient-to-r from-amber-600 to-orange-600 px-6 py-6 text-white flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-3">
          <div className="bg-white/20 p-2.5 rounded-2xl backdrop-blur-md">
            <ShieldAlert className="w-8 h-8 text-white animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">万物阁超级管理面板</h1>
            <p className="text-xs text-white/80 mt-0.5">负责举报查阅、系统全面诊断、高防黑客防火墙、安全防护与切断连接</p>
          </div>
        </div>
        <button 
          onClick={() => {
            fetchReports();
            fetchAppStatus();
            toast.success('管理面板已同步最新数据');
          }}
          className="p-2 bg-white/10 hover:bg-white/20 active:scale-95 transition-all rounded-xl border border-white/10 flex items-center gap-2 text-sm font-semibold"
        >
          <RefreshCw className="w-4 h-4" />
          <span>同步最新</span>
        </button>
      </header>

      {/* 选项卡导航 */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 flex gap-2">
        <button
          onClick={() => setActiveTab('reports')}
          className={`py-4 px-4 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'reports'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>举报管理邮件</span>
          {reports.filter(r => r.status === 'pending').length > 0 && (
            <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full">
              {reports.filter(r => r.status === 'pending').length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('health')}
          className={`py-4 px-4 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'health'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>全面系统健康检查</span>
        </button>
        <button
          onClick={() => setActiveTab('firewall')}
          className={`py-4 px-4 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'firewall'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>应用行为 & 防火墙拦截</span>
        </button>
      </div>

      {/* 主面板容器 */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
        <AnimatePresence mode="wait">
          {/* TAB 1: 举报信箱 */}
          {activeTab === 'reports' && (
            <motion.div
              key="reports-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              {/* 报告过滤器 */}
              <div className="flex gap-2 bg-white dark:bg-gray-900 p-1.5 rounded-2xl border border-gray-100 dark:border-gray-800/80 shadow-sm max-w-sm">
                {(['all', 'pending', 'resolved', 'rejected'] as const).map((filter) => {
                  const labels = { all: '全部举报', pending: '待处理', resolved: '已解决', rejected: '已驳回' };
                  return (
                    <button
                      key={filter}
                      onClick={() => setReportFilter(filter)}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                        reportFilter === filter
                          ? 'bg-amber-500 text-white shadow-sm'
                          : 'text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      {labels[filter]}
                    </button>
                  );
                })}
              </div>

              {reportsLoading ? (
                <div className="py-20 text-center text-gray-400">正在查阅安全信箱...</div>
              ) : filteredReports.length === 0 ? (
                <div className="py-20 text-center text-gray-400 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/50 rounded-3xl">
                  🎉 安全信箱干净无尘，没有需要处理的举报！
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {filteredReports.map((report) => (
                    <div 
                      key={report._id}
                      className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800/50 shadow-sm space-y-4 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex justify-between items-start">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            report.status === 'pending' ? 'bg-red-500/10 text-red-500 border border-red-500/20' :
                            report.status === 'resolved' ? 'bg-green-500/10 text-green-500 border border-green-500/20' :
                            'bg-gray-500/10 text-gray-400 border border-gray-500/20'
                          }`}>
                            {report.status === 'pending' ? '🔴 待处理' :
                             report.status === 'resolved' ? '🟢 已处理' : '⚪ 已驳回'}
                          </span>
                          <span className="text-[10px] text-gray-400 font-mono">
                            {new Date(report.createdAt).toLocaleString()}
                          </span>
                        </div>

                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded text-gray-500">
                              {report.targetType === 'room' ? '房间' :
                               report.targetType === 'persona' ? '角色' :
                               report.targetType === 'post' ? '动态' : '评论'}
                            </span>
                            <h4 className="font-bold text-sm text-gray-800 dark:text-gray-100 truncate">
                              目标: {report.targetName || report.targetId}
                            </h4>
                          </div>
                          <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold mt-1">
                            原因: {report.reason}
                          </p>
                          <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 bg-gray-50 dark:bg-gray-950/40 p-3 rounded-2xl border border-gray-50 dark:border-gray-800/20 whitespace-pre-wrap">
                            {report.description}
                          </p>
                        </div>

                        <div className="text-[10px] space-y-0.5 bg-gray-50/50 dark:bg-gray-950/20 p-2.5 rounded-xl border border-gray-100 dark:border-gray-800/40">
                          <p className="text-gray-400">
                            举报人: <span className="text-gray-600 dark:text-gray-300 font-medium">{report.reporterUserId?.username || '系统'}</span>
                          </p>
                          <p className="text-gray-400">
                            举报皮: <span className="text-gray-600 dark:text-gray-300 font-medium">{report.reporterPersonaId?.displayName || report.reporterPersonaId?.name || '未知'}</span>
                          </p>
                        </div>
                      </div>

                      {report.adminNotes && (
                        <div className="mt-2 text-xs bg-amber-500/5 text-amber-500 p-2.5 rounded-xl border border-amber-500/10">
                          <strong className="block text-[10px] text-amber-600/80 uppercase">管理员批注:</strong>
                          {report.adminNotes}
                        </div>
                      )}

                      {report.status === 'pending' && (
                        <div className="pt-3 flex gap-2">
                          <button
                            onClick={() => {
                              setSelectedReport(report);
                              setAdminNotes(report.adminNotes || '');
                            }}
                            className="flex-1 py-2 px-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/10"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>审批处置</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 2: 全面系统健康检查 */}
          {activeTab === 'health' && (
            <motion.div
              key="health-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-3xl p-6 shadow-sm space-y-6"
            >
              <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800/80 pb-4">
                <div>
                  <h3 className="text-lg font-bold">接口与系统一键体检</h3>
                  <p className="text-xs text-gray-400 mt-1">全面分析接口路由响应、数据库健康、应用依赖、静态资源及安全配置</p>
                </div>
                <button
                  onClick={runHealthCheck}
                  disabled={healthChecking}
                  className="py-3 px-6 bg-gradient-to-r from-teal-500 to-emerald-500 text-white font-bold text-sm rounded-2xl shadow-lg hover:shadow-emerald-500/20 active:scale-95 transition-all disabled:opacity-50 flex items-center gap-2"
                >
                  {healthChecking ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-white" />
                  )}
                  <span>{healthChecking ? '体检诊断中...' : '开始全面健康检查'}</span>
                </button>
              </div>

              {!healthChecking && !healthData && (
                <div className="py-20 text-center text-gray-400 flex flex-col items-center justify-center gap-3">
                  <Activity className="w-16 h-16 text-emerald-500/30 animate-pulse" />
                  <p className="text-sm">点击上方 “开始全面健康检查” 按钮，立即针对应用运行态和接口实施深度全面体检！</p>
                </div>
              )}

              {healthData && (
                <div className="space-y-6">
                  {/* 体检状态总结 */}
                  <div className={`p-5 rounded-3xl border flex items-center gap-4 ${
                    healthData.status === 'ok' 
                      ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                      : 'bg-red-500/5 border-red-500/20 text-red-600 dark:text-red-400'
                  }`}>
                    <div className="p-3 bg-white dark:bg-gray-950 rounded-2xl shadow-sm">
                      {healthData.status === 'ok' ? (
                        <CheckCircle className="w-8 h-8 text-emerald-500" />
                      ) : (
                        <AlertTriangle className="w-8 h-8 text-red-500" />
                      )}
                    </div>
                    <div>
                      <h4 className="font-bold text-lg">
                        {healthData.status === 'ok' ? '体检结果: 全模块正常 (Perfect)' : '体检结果: 检测到系统异常 (Warning)'}
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        诊断时间: {new Date(healthData.timestamp).toLocaleString()} · 响应延迟: {healthData.responseTimeMs}ms
                      </p>
                    </div>
                  </div>

                  {/* 详细诊断项目 */}
                  <div className="grid md:grid-cols-2 gap-4">
                    {/* 项目 1: 数据库 */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-2xl border border-gray-100 dark:border-gray-800/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">🗄️ 数据库连接 (Database Connection)</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                          healthData.checks?.database?.status === 'ok' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {healthData.checks?.database?.status === 'ok' ? '正常' : '异常'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">
                        检查详情: {healthData.checks?.database?.message || '未知状态'}
                      </p>
                    </div>

                    {/* 项目 2: 接口与路由 */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-2xl border border-gray-100 dark:border-gray-800/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">🚀 接口服务 & 路由分发 (Routes Engine)</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                          healthData.checks?.routing?.status === 'ok' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {healthData.checks?.routing?.status === 'ok' ? '正常' : '异常'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">
                        检查详情: {healthData.checks?.routing?.message || '路由器正常响应所有接口分派'}
                      </p>
                    </div>

                    {/* 项目 3: API/外部三方组件 */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-2xl border border-gray-100 dark:border-gray-800/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">⚡ API & 三方集成 (External APIs)</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                          healthData.checks?.apis?.status === 'ok' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {healthData.checks?.apis?.status === 'ok' ? '正常' : '异常'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">
                        检查详情: {healthData.checks?.apis?.message || '外部API与存储资源状态健康'}
                      </p>
                    </div>

                    {/* 项目 4: 系统整体运行指标 */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-950 rounded-2xl border border-gray-100 dark:border-gray-800/40 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">🖥️ 系统性能运行资源 (System Host Metrics)</span>
                        <span className="text-xs text-emerald-600 font-bold">在线</span>
                      </div>
                      <div className="text-xs text-gray-400 space-y-1">
                        <p>CPU占用率: {healthData.checks?.host?.cpu || '正常'}</p>
                        <p>内存剩余量: {healthData.checks?.host?.memoryFree || '充足'}</p>
                        <p>应用版本: RP-CHAT v1.0 Production</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 3: 行为情况与高防防火墙 */}
          {activeTab === 'firewall' && (
            <motion.div
              key="firewall-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              {/* 用户行为热图与最长驻留分析 */}
              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-3xl p-6 shadow-sm space-y-4">
                <div>
                  <h3 className="text-lg font-bold flex items-center gap-2 text-cyan-600 dark:text-cyan-400">
                    <Clock className="w-5 h-5 animate-pulse" />
                    <span>应用运行情况：用户高频页面驻留时间分析</span>
                  </h3>
                  <p className="text-xs text-gray-400 mt-1">分析用户行为热点，找出用户在哪一个页面（如 /chat）待得时间最久</p>
                </div>

                {behaviors.length === 0 ? (
                  <div className="py-10 text-center text-gray-400 text-xs">暂无用户行为热点数据。</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {behaviors.slice(0, 6).map((item, idx) => (
                      <div key={idx} className="p-4 bg-gradient-to-br from-cyan-50 to-blue-50 dark:from-cyan-950/20 dark:to-blue-950/20 border border-cyan-100 dark:border-cyan-900/30 rounded-2xl flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center text-xs font-mono font-bold border border-cyan-500/20">
                          #{idx + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">页面路径</p>
                          <p className="text-sm font-bold text-gray-800 dark:text-gray-200 truncate">{item.page}</p>
                          <p className="text-xs text-cyan-600 dark:text-cyan-400 font-medium mt-1">
                            累计驻留: {Math.round(item.duration)} 秒
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 高防高危防火墙：切断黑客连接与拉黑IP */}
              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-3xl p-6 shadow-sm space-y-6">
                <div>
                  <h3 className="text-lg font-bold flex items-center gap-2 text-red-500">
                    <ShieldAlert className="w-5 h-5 text-red-500 animate-bounce" />
                    <span>安全防火墙：直接切断攻击连接 & 黑名单</span>
                  </h3>
                  <p className="text-xs text-gray-400 mt-1">如遇黑客入侵、DDOS或越权攻击，使用该功能直接切断该IP的TCP及Socket通信连接并永久拉黑</p>
                </div>

                <div className="grid md:grid-cols-2 gap-6 items-start">
                  {/* IP手动拦截表单 */}
                  <div className="p-5 bg-red-500/5 border border-red-500/20 rounded-3xl space-y-4">
                    <h4 className="text-sm font-bold text-red-600 dark:text-red-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Lock className="w-4 h-4" />
                      <span>手动下发高防黑名单指令</span>
                    </h4>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">攻击者 IP 地址 (Attacker IP)</label>
                        <input
                          type="text"
                          value={ipToBlock}
                          onChange={(e) => setIpToBlock(e.target.value)}
                          placeholder="e.g. 192.168.1.100"
                          className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">拦截拉黑原因 (Reason)</label>
                        <textarea
                          rows={2}
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="e.g. 恶意利用脚本扫描接口 / 非法越权注入"
                          className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 text-xs text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
                        />
                      </div>

                      <button
                        onClick={() => handleBlockIP()}
                        className="w-full py-3 bg-red-600 hover:bg-red-700 active:scale-95 text-white rounded-xl text-xs font-bold transition shadow-md shadow-red-500/20 flex items-center justify-center gap-2"
                      >
                        <ShieldAlert className="w-4 h-4" />
                        <span>立即切断连接并永久黑名单</span>
                      </button>
                    </div>
                  </div>

                  {/* 拦截列表 */}
                  <div className="space-y-3">
                    <h4 className="text-sm font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                      🛡️ 当前高防黑名单过滤库 ({blacklist.length})
                    </h4>

                    {blacklist.length === 0 ? (
                      <div className="p-8 text-center text-gray-400 border border-dashed border-gray-200 dark:border-gray-800 rounded-3xl text-xs">
                        暂无黑客IP在拦截拦截库中。
                      </div>
                    ) : (
                      <div className="border border-gray-100 dark:border-gray-800/80 rounded-2xl overflow-hidden divide-y divide-gray-100 dark:divide-gray-800">
                        {blacklist.map((item, idx) => (
                          <div key={idx} className="p-3 flex items-center justify-between text-xs bg-gray-50/50 dark:bg-gray-950/20">
                            <div>
                              <p className="font-mono font-bold text-red-500">{item.ip}</p>
                              <p className="text-gray-500 mt-0.5">{item.reason}</p>
                              <p className="text-[10px] text-gray-400 mt-1">封禁于: {new Date(item.blockedAt).toLocaleString()}</p>
                            </div>
                            <button
                              onClick={() => handleUnblockIP(item.ip)}
                              className="p-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 rounded-xl transition border border-emerald-500/20 flex items-center gap-1 font-semibold"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>解除</span>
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
        </AnimatePresence>
      </main>

      {/* 审批与处置 Modal */}
      <AnimatePresence>
        {selectedReport && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[10000] p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-gray-900 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-gray-100 dark:border-gray-800"
            >
              <div className="bg-gradient-to-r from-amber-500 to-orange-600 px-6 py-5 flex items-center justify-between text-white">
                <div className="flex items-center gap-2">
                  <Shield className="w-5 h-5" />
                  <h3 className="font-bold text-lg">审批处理举报事件</h3>
                </div>
                <button 
                  onClick={() => setSelectedReport(null)}
                  className="text-white/80 hover:text-white transition-colors p-1 hover:bg-white/10 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5 text-xs text-gray-500">
                  <p><strong>举报类型:</strong> {selectedReport.targetType.toUpperCase()}</p>
                  <p className="truncate"><strong>目标名称/ID:</strong> {selectedReport.targetName || selectedReport.targetId}</p>
                  <p><strong>举报理由:</strong> <span className="text-red-500 font-semibold">{selectedReport.reason}</span></p>
                  <p className="bg-gray-50 dark:bg-gray-950 p-2.5 rounded-xl border border-gray-100 dark:border-gray-800 whitespace-pre-wrap leading-relaxed">
                    {selectedReport.description}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1 uppercase tracking-wider">
                    批注 / 封禁等处置说明
                  </label>
                  <textarea
                    rows={3}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="请输入对该举报案件的审批意见或处罚结果（如：封禁该角色3天）..."
                    className="w-full px-4 py-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    disabled={updatingReport}
                    onClick={() => handleUpdateReportStatus('rejected')}
                    className="flex-1 py-3 px-4 border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 rounded-2xl text-xs font-bold hover:bg-gray-50 dark:hover:bg-gray-800 transition-all flex items-center justify-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>驳回举报</span>
                  </button>
                  <button
                    disabled={updatingReport}
                    onClick={() => handleUpdateReportStatus('resolved')}
                    className="flex-1 py-3 px-4 bg-gradient-to-r from-emerald-500 to-green-600 text-white rounded-2xl text-xs font-bold shadow-lg hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>确认核实并处理</span>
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
