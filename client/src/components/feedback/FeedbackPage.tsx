import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  MessageSquare, AlertTriangle, CheckCircle, Clock, Trash2, 
  Filter, ShieldAlert, Send, History, ChevronDown, ChevronUp, RefreshCw, Mail
} from 'lucide-react';
import { feedbackApi, type Feedback } from '../../services/api';
import toast from 'react-hot-toast';
import { usePermissions } from '../../hooks/usePermissions';
import SmartBackButton from '../common/SmartBackButton';

export const FeedbackPage: React.FC = () => {
  const { isAdmin, isOwner } = usePermissions();
  const hasAdminAccess = isAdmin || isOwner;

  // Tabs
  const [activeTab, setActiveTab] = useState<'submit' | 'history' | 'admin'>('submit');

  // Form State
  const [type, setType] = useState<'bug' | 'suggestion' | 'complaint' | 'other'>('suggestion');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [contact, setContact] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // History & Admin State
  const [myFeedbacks, setMyFeedbacks] = useState<Feedback[]>([]);
  const [allFeedbacks, setAllFeedbacks] = useState<Feedback[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Admin Filter States
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');
  const [adminPage, setAdminPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);

  // Admin Reply States
  const [adminReplyTexts, setAdminReplyTexts] = useState<Record<string, string>>({});
  const [adminStatusChanges, setAdminStatusChanges] = useState<Record<string, 'pending' | 'processing' | 'resolved' | 'rejected'>>({});
  const [updatingFeedbackId, setUpdatingFeedbackId] = useState<string | null>(null);

  // Load User feedback history
  const loadMyHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await feedbackApi.getMyFeedbacks();
      if (res.success) {
        setMyFeedbacks(res.feedbacks);
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : '加载历史反馈失败');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  // Load all feedback for Admins
  const loadAllFeedbacks = useCallback(async () => {
    setLoadingAdmin(true);
    try {
      const res = await feedbackApi.adminGetFeedbacks({
        status: filterStatus || undefined,
        type: filterType || undefined,
        page: adminPage,
        limit: 15
      });
      if (res.success) {
        setAllFeedbacks(res.feedbacks);
        setTotalPages(res.pagination.pages);
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : '加载全部反馈失败');
    } finally {
      setLoadingAdmin(false);
    }
  }, [filterStatus, filterType, adminPage]);

  // Handle Tab changes
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (activeTab === 'history') {
        void loadMyHistory();
      } else if (activeTab === 'admin' && hasAdminAccess) {
        void loadAllFeedbacks();
      }
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadMyHistory, loadAllFeedbacks, hasAdminAccess]);

  // Submit form
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || content.trim().length < 5) {
      toast.error('反馈内容太短，请至少输入5个字符');
      return;
    }

    setSubmitting(true);
    try {
      const res = await feedbackApi.submitFeedback({
        type,
        title: title.trim() || undefined,
        content: content.trim(),
        severity,
        contact: contact.trim() || undefined
      });

      if (res.success) {
        toast.success(res.message || '反馈提交成功，非常感谢您的协助！');
        // Reset Form
        setTitle('');
        setContent('');
        setContact('');
        setType('suggestion');
        setSeverity('medium');
        // Switch to history
        setActiveTab('history');
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  // Toggle feedback expand details
  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  // Admin reply / status save
  const handleAdminUpdate = async (id: string) => {
    const status = adminStatusChanges[id];
    const adminNotes = adminReplyTexts[id];

    setUpdatingFeedbackId(id);
    try {
      const res = await feedbackApi.adminUpdateFeedback(id, {
        status,
        adminNotes
      });

      if (res.success) {
        toast.success('反馈记录更新成功');
        loadAllFeedbacks();
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : '更新反馈失败');
    } finally {
      setUpdatingFeedbackId(null);
    }
  };

  // Admin Delete feedback
  const handleAdminDelete = async (id: string) => {
    try {
      const res = await feedbackApi.adminDeleteFeedback(id);
      if (res.success) {
        toast.success('删除成功');
        loadAllFeedbacks();
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : '删除反馈失败');
    }
  };

  // Helper translations and styles
  const getTypeBadge = (type: string) => {
    const map: Record<string, { label: string; style: string }> = {
      bug: { label: '缺陷/Bug', style: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-850' },
      suggestion: { label: '建议', style: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-850' },
      complaint: { label: '吐槽/投诉', style: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-850' },
      other: { label: '其他', style: 'bg-slate-50 text-slate-700 dark:bg-slate-950/40 dark:text-slate-300 border-slate-200 dark:border-slate-850' }
    };
    const info = map[type] || { label: type, style: 'bg-gray-150 text-gray-700' };
    return <span className={`text-xs px-2 py-0.5 font-medium rounded-full border ${info.style}`}>{info.label}</span>;
  };

  const getStatusBadge = (status: string) => {
    const map: Record<string, { label: string; style: string; icon: React.ComponentType<{ className?: string }> }> = {
      pending: { label: '待处理', style: 'bg-yellow-50 text-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-300 border-yellow-200 dark:border-yellow-850', icon: Clock },
      processing: { label: '处理中', style: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border-blue-200 dark:border-blue-850', icon: RefreshCw },
      resolved: { label: '已解决', style: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-850', icon: CheckCircle },
      rejected: { label: '已驳回', style: 'bg-gray-100 text-gray-600 dark:bg-gray-850 dark:text-gray-400 border-gray-200 dark:border-gray-750', icon: AlertTriangle }
    };
    const info = map[status] || { label: status, style: 'bg-gray-150 text-gray-700', icon: Clock };
    const IconComponent = info.icon;
    return (
      <span className={`text-xs px-2 py-0.5 font-medium rounded-full border flex items-center gap-1 w-fit ${info.style}`}>
        <IconComponent className="w-3.5 h-3.5" />
        {info.label}
      </span>
    );
  };

  const getSeverityBadge = (severity: string) => {
    const map: Record<string, { label: string; style: string }> = {
      low: { label: '一般', style: 'text-gray-500' },
      medium: { label: '中等', style: 'text-orange-500' },
      high: { label: '紧急', style: 'text-rose-500 font-bold' }
    };
    const info = map[severity] || { label: severity, style: 'text-gray-500' };
    return <span className={`text-xs ${info.style}`}>• {info.label}</span>;
  };

  // Populate state edit hooks for expanded admin items
  const prepareAdminInputs = (fb: Feedback) => {
    if (!adminStatusChanges[fb._id]) {
      setAdminStatusChanges(prev => ({ ...prev, [fb._id]: fb.status }));
    }
    if (adminReplyTexts[fb._id] === undefined) {
      setAdminReplyTexts(prev => ({ ...prev, [fb._id]: fb.adminNotes || '' }));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-4xl mx-auto w-full">
      <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-400 dark:to-cyan-400 bg-clip-text text-transparent flex items-center gap-2">
            <MessageSquare className="w-6 h-6" />
            意见与反馈中心
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            吐槽Bug、提供建议或发表您的不满，我们将全力改进！您的每一次发声都是我们前进的动力。
          </p>
        </div>

        {/* Back Button */}
        <SmartBackButton
          fallback="/chat"
          variant="outline"
          showLabel
          label="返回上一页"
          className="w-fit text-xs"
        />
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 dark:border-gray-800 mb-6 gap-2">
        <button
          onClick={() => setActiveTab('submit')}
          className={`px-4 py-2.5 font-medium text-sm border-b-2 transition flex items-center gap-2 ${
            activeTab === 'submit'
              ? 'border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <Send className="w-4 h-4" />
          填写反馈
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`px-4 py-2.5 font-medium text-sm border-b-2 transition flex items-center gap-2 ${
            activeTab === 'history'
              ? 'border-blue-500 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          <History className="w-4 h-4" />
          我的反馈历史
          {myFeedbacks.length > 0 && (
            <span className="bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
              {myFeedbacks.length}
            </span>
          )}
        </button>
        {hasAdminAccess && (
          <button
            onClick={() => setActiveTab('admin')}
            className={`px-4 py-2.5 font-medium text-sm border-b-2 transition flex items-center gap-2 ${
              activeTab === 'admin'
                ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            后台反馈管理
          </button>
        )}
      </div>

      {/* Tab Panels */}
      <AnimatePresence mode="wait">
        {/* SUBMIT FORM */}
        {activeTab === 'submit' && (
          <motion.div
            key="submit"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-white dark:bg-gray-850 p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800"
          >
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Type Selection */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  反馈类型 <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(['suggestion', 'bug', 'complaint', 'other'] as const).map((t) => {
                    const labelMap = { suggestion: '💡 意见建议', bug: '🐛 Bug/缺陷', complaint: '🔥 吐槽/不满', other: '💬 其他' };
                    return (
                      <button
                        type="button"
                        key={t}
                        onClick={() => setType(t)}
                        className={`py-3 px-4 rounded-xl border-2 text-center text-sm font-medium transition flex flex-col items-center justify-center gap-1 ${
                          type === t
                            ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 text-blue-600 dark:text-blue-400'
                            : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 text-gray-600 dark:text-gray-450'
                        }`}
                      >
                        <span>{labelMap[t]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title Input */}
              <div>
                <label htmlFor="title-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  主题/标题 <span className="text-xs text-gray-400">(选填)</span>
                </label>
                <input
                  id="title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="用一句话总结您的问题 (例如: 聊天室加载缓慢 / 头像框显示错误)"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-transparent text-gray-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Severity Selector */}
                <div>
                  <label htmlFor="severity-select" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                    紧急程度
                  </label>
                  <select
                    id="severity-select"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 text-gray-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-sm"
                  >
                    <option value="low">🟡 一般 (功能优化、小毛病)</option>
                    <option value="medium">🟠 中等 (某些功能异常、无法使用)</option>
                    <option value="high">🔴 紧急 (严重崩溃、无法加载、数据异常)</option>
                  </select>
                </div>

                {/* Contact Info */}
                <div>
                  <label htmlFor="contact-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                    联系方式 <span className="text-xs text-gray-400">(方便我们核对及答复，选填)</span>
                  </label>
                  <input
                    id="contact-input"
                    type="text"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="QQ / 微信号 / Email 等"
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-transparent text-gray-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-sm"
                  />
                </div>
              </div>

              {/* Content Description */}
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label htmlFor="content-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    反馈详情描述 <span className="text-red-500">*</span>
                  </label>
                  <span className={`text-xs ${content.length >= 5 ? 'text-gray-400' : 'text-rose-500'}`}>
                    {content.length}/1000 字
                  </span>
                </div>
                <textarea
                  id="content-input"
                  value={content}
                  onChange={(e) => setContent(e.target.value.slice(0, 1000))}
                  placeholder="请尽可能详细描述您遇到的问题或您的建议内容。如果是Bug，最好能说明是在什么操作下出现的，非常感谢！"
                  rows={6}
                  required
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-transparent text-gray-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-sm leading-relaxed"
                />
              </div>

              {/* Alert Tips */}
              <div className="bg-amber-50/50 dark:bg-amber-950/10 border border-amber-100 dark:border-amber-900/30 p-4 rounded-xl text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                <p className="font-bold mb-1 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> 温馨提示:
                </p>
                如果您遇到页面异常、显示错乱等阻碍体验的问题，欢迎随时通过本页提交详情，我们将定期统一梳理优化。
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={submitting || content.trim().length < 5}
                className="w-full bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 disabled:from-gray-300 disabled:to-gray-300 dark:disabled:from-gray-800 dark:disabled:to-gray-800 text-white font-medium py-3 rounded-xl transition flex items-center justify-center gap-2 shadow-sm text-sm"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    正在提交中...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    提交反馈意见
                  </>
                )}
              </button>
            </form>
          </motion.div>
        )}

        {/* PERSONAL HISTORY */}
        {activeTab === 'history' && (
          <motion.div
            key="history"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4"
          >
            {loadingHistory ? (
              <div className="py-20 text-center text-gray-400 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-8 h-8 animate-spin text-blue-500" />
                <p>正在获取您的提交记录...</p>
              </div>
            ) : myFeedbacks.length === 0 ? (
              <div className="bg-white dark:bg-gray-850 p-12 rounded-2xl text-center border border-gray-150 dark:border-gray-800 text-gray-450">
                <MessageSquare className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p className="font-medium text-gray-700 dark:text-gray-300">暂无反馈记录</p>
                <p className="text-xs text-gray-400 mt-1">您当前尚未提交过任何意见与Bug。如果有任何不适，欢迎告诉我们！</p>
                <button
                  onClick={() => setActiveTab('submit')}
                  className="mt-4 text-xs px-4 py-2 bg-blue-500 text-white font-medium rounded-xl hover:bg-blue-600 transition"
                >
                  去提交第一个反馈
                </button>
              </div>
            ) : (
              myFeedbacks.map((fb) => {
                const isExpanded = expandedId === fb._id;
                return (
                  <div
                    key={fb._id}
                    className="bg-white dark:bg-gray-850 rounded-2xl border border-gray-150 dark:border-gray-800 overflow-hidden shadow-sm transition hover:shadow"
                  >
                    {/* Header Summary */}
                    <div
                      onClick={() => toggleExpand(fb._id)}
                      className="p-4 md:p-5 flex items-start justify-between gap-4 cursor-pointer select-none"
                    >
                      <div className="space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {getTypeBadge(fb.type)}
                          {getStatusBadge(fb.status)}
                          {getSeverityBadge(fb.severity)}
                        </div>
                        <h3 className="font-semibold text-gray-800 dark:text-gray-200 text-sm md:text-base line-clamp-1">
                          {fb.title}
                        </h3>
                        <p className="text-xs text-gray-400 dark:text-gray-500">
                          提交于 {new Date(fb.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="text-gray-400 mt-1">
                        {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                      </div>
                    </div>

                    {/* Expand Details */}
                    {isExpanded && (
                      <div className="px-5 pb-5 pt-1 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/30 space-y-4">
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">反馈详情描述：</p>
                          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap bg-white dark:bg-gray-800 p-4 rounded-xl border border-gray-100 dark:border-gray-750">
                            {fb.content}
                          </p>
                        </div>

                        {fb.contact && (
                          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-450">
                            <Mail className="w-3.5 h-3.5 text-gray-400" />
                            <span>留下的联系方式: <strong className="text-gray-700 dark:text-gray-300">{fb.contact}</strong></span>
                          </div>
                        )}

                        {/* Admin Notes / Official Reply */}
                        <div className="pt-2">
                          {fb.adminNotes ? (
                            <div className="bg-emerald-50/50 dark:bg-emerald-950/10 border border-emerald-100 dark:border-emerald-900/30 p-4 rounded-xl space-y-1.5">
                              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                <CheckCircle className="w-4 h-4 text-emerald-500" />
                                官方答复与处理：
                              </p>
                              <p className="text-sm text-emerald-950 dark:text-emerald-200 leading-relaxed whitespace-pre-wrap">
                                {fb.adminNotes}
                              </p>
                            </div>
                          ) : (
                            <div className="bg-gray-100/50 dark:bg-gray-800/50 border border-gray-200/50 dark:border-gray-700/50 p-4 rounded-xl text-xs text-gray-400 dark:text-gray-500">
                              💬 该反馈正在排队等待处理中，有最新进展或回复时我们将在此处给您做出正面答复。
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </motion.div>
        )}

        {/* ADMIN MANAGEMENT */}
        {activeTab === 'admin' && hasAdminAccess && (
          <motion.div
            key="admin"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4"
          >
            {/* Filters */}
            <div className="bg-white dark:bg-gray-850 p-4 rounded-2xl border border-gray-150 dark:border-gray-800 shadow-sm flex flex-wrap gap-4 items-center justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 text-xs font-bold text-gray-500">
                  <Filter className="w-3.5 h-3.5" />
                  筛选：
                </div>
                {/* Type Filter */}
                <select
                  value={filterType}
                  onChange={(e) => { setFilterType(e.target.value); setAdminPage(1); }}
                  className="px-3 py-1.5 rounded-lg border border-gray-250 dark:border-gray-750 bg-transparent text-xs text-gray-700 dark:text-gray-300 focus:outline-none"
                >
                  <option value="">全部类型</option>
                  <option value="bug">缺陷/Bug</option>
                  <option value="suggestion">意见建议</option>
                  <option value="complaint">吐槽吐槽</option>
                  <option value="other">其他</option>
                </select>

                {/* Status Filter */}
                <select
                  value={filterStatus}
                  onChange={(e) => { setFilterStatus(e.target.value); setAdminPage(1); }}
                  className="px-3 py-1.5 rounded-lg border border-gray-250 dark:border-gray-750 bg-transparent text-xs text-gray-700 dark:text-gray-300 focus:outline-none"
                >
                  <option value="">全部状态</option>
                  <option value="pending">待处理</option>
                  <option value="processing">处理中</option>
                  <option value="resolved">已解决</option>
                  <option value="rejected">已驳回</option>
                </select>
              </div>

              <button
                onClick={loadAllFeedbacks}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition text-gray-500"
                title="刷新列表"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {loadingAdmin ? (
              <div className="py-20 text-center text-gray-400 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-8 h-8 animate-spin text-purple-500" />
                <p>加载后台反馈列表中...</p>
              </div>
            ) : allFeedbacks.length === 0 ? (
              <div className="bg-white dark:bg-gray-850 p-12 rounded-2xl text-center border border-gray-150 dark:border-gray-800 text-gray-450">
                <ShieldAlert className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p className="font-medium text-gray-700 dark:text-gray-300">没有符合筛选条件的反馈</p>
              </div>
            ) : (
              <div className="space-y-4">
                {allFeedbacks.map((fb) => {
                  const isExpanded = expandedId === fb._id;
                  if (isExpanded) {
                    prepareAdminInputs(fb);
                  }

                  return (
                    <div
                      key={fb._id}
                      className="bg-white dark:bg-gray-850 rounded-2xl border border-gray-150 dark:border-gray-800 overflow-hidden shadow-sm transition hover:shadow-md"
                    >
                      {/* Admin Header Item */}
                      <div
                        onClick={() => toggleExpand(fb._id)}
                        className="p-4 md:p-5 flex items-start justify-between gap-4 cursor-pointer select-none"
                      >
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {getTypeBadge(fb.type)}
                            {getStatusBadge(fb.status)}
                            {getSeverityBadge(fb.severity)}
                            <span className="text-xs bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded text-gray-500 dark:text-gray-400">
                              👤 用户: {fb.username || '匿名'}
                            </span>
                          </div>
                          <h3 className="font-semibold text-gray-800 dark:text-gray-200 text-sm md:text-base line-clamp-1">
                            {fb.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-450">
                            <span>提交时间: {new Date(fb.createdAt).toLocaleString()}</span>
                            {fb.ip && <span>IP: {fb.ip}</span>}
                          </div>
                        </div>
                        <div className="text-gray-400 mt-1 flex items-center gap-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAdminDelete(fb._id);
                            }}
                            className="p-1 text-gray-450 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition"
                            title="删除反馈"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                        </div>
                      </div>

                      {/* Expand Admin View */}
                      {isExpanded && (
                        <div className="px-5 pb-5 pt-1 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/30 space-y-4">
                          {/* User Content */}
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">反馈描述详情：</p>
                            <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap bg-white dark:bg-gray-800 p-4 rounded-xl border border-gray-100 dark:border-gray-750">
                              {fb.content}
                            </p>
                          </div>

                          {/* Contact */}
                          {fb.contact && (
                            <div className="text-xs bg-gray-100/60 dark:bg-gray-800/60 p-2.5 rounded-lg flex items-center gap-2">
                              <span className="font-bold text-gray-600 dark:text-gray-400">提供联系方式:</span>
                              <span className="text-gray-800 dark:text-gray-200 select-all font-mono">{fb.contact}</span>
                            </div>
                          )}

                          {/* User Agent */}
                          <div className="text-[10px] text-gray-400 leading-tight">
                            <strong>用户代理 (User Agent):</strong> {fb.userAgent || '无'}
                          </div>

                          {/* Admin Controls */}
                          <div className="pt-4 border-t border-gray-200/50 dark:border-gray-750/50 space-y-4">
                            <h4 className="text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                              <ShieldAlert className="w-4 h-4" />
                              管理员操作面板
                            </h4>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              {/* Status Select */}
                              <div>
                                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                                  状态修改
                                </label>
                                <select
                                  value={adminStatusChanges[fb._id] || fb.status}
                                  onChange={(e) => setAdminStatusChanges(prev => ({ ...prev, [fb._id]: e.target.value as 'pending' | 'processing' | 'resolved' | 'rejected' }))}
                                  className="w-full px-3 py-2 rounded-xl border border-gray-250 dark:border-gray-750 bg-white dark:bg-gray-800 text-xs text-gray-800 dark:text-gray-250 focus:outline-none"
                                >
                                  <option value="pending">待处理</option>
                                  <option value="processing">处理中</option>
                                  <option value="resolved">已解决</option>
                                  <option value="rejected">已驳回</option>
                                </select>
                              </div>

                              {/* Action Buttons */}
                              <div className="md:col-span-2 flex flex-col justify-end">
                                <span className="text-[10px] text-gray-400 mb-1.5">快捷改变状态，让用户在前台掌握最新修正进度。</span>
                              </div>
                            </div>

                            {/* Reply Input */}
                            <div className="space-y-1.5">
                              <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400">
                                官方答复 / 处理备注 (用户可见)
                              </label>
                              <textarea
                                value={adminReplyTexts[fb._id] === undefined ? (fb.adminNotes || '') : adminReplyTexts[fb._id]}
                                onChange={(e) => setAdminReplyTexts(prev => ({ ...prev, [fb._id]: e.target.value }))}
                                placeholder="输入解决进展、解决结果或者驳回原因... 用户将在他们的历史列表中同步看到您的回复。"
                                rows={3}
                                className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-850 text-xs text-gray-950 dark:text-white focus:outline-none leading-relaxed"
                              />
                            </div>

                            {/* Submit Save */}
                            <div className="flex justify-end gap-3 pt-1">
                              <button
                                type="button"
                                disabled={updatingFeedbackId === fb._id}
                                onClick={() => handleAdminUpdate(fb._id)}
                                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm"
                              >
                                {updatingFeedbackId === fb._id ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    正在保存...
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    保存处理方案
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Admin Pagination */}
            {!loadingAdmin && totalPages > 1 && (
              <div className="flex justify-center items-center gap-3 pt-4">
                <button
                  disabled={adminPage <= 1}
                  onClick={() => setAdminPage(p => Math.max(1, p - 1))}
                  className="px-3 py-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-750 text-xs rounded-lg disabled:opacity-50"
                >
                  上一页
                </button>
                <span className="text-xs text-gray-500">
                  {adminPage} / {totalPages} 页
                </span>
                <button
                  disabled={adminPage >= totalPages}
                  onClick={() => setAdminPage(p => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-750 text-xs rounded-lg disabled:opacity-50"
                >
                  下一页
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default FeedbackPage;
