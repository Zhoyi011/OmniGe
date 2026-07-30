// client/src/components/admin/ActivityAdmin.tsx
import React, { useState, useEffect } from 'react';
import {
  Gamepad2,
  Plus,
  Edit2,
  Trash2,
  Calendar,
  Gem,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Eye,
  Sparkles,
  Award,
  RefreshCw,
  Globe,
  Clock,
  Layers
} from 'lucide-react';
import { activityApi, type Activity } from '../../services/activityApi';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface ShopFrame {
  _id: string;
  name: string;
  image?: string;
  previewImage?: string;
  rarity?: string;
}

export const ActivityAdmin: React.FC = () => {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [shopFrames, setShopFrames] = useState<ShopFrame[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);
  const [previewGameUrl, setPreviewGameUrl] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    coverUrl: '',
    embedUrl: '',
    githubUrl: '',
    rewardDiamonds: 10,
    rewardFrameId: '',
    startTime: new Date().toISOString().slice(0, 16),
    endTime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
    isActive: true,
    maxClaimsPerUser: 1,
  });

  const fetchActivities = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const data = await activityApi.getAllActivitiesAdmin(signal);
      setActivities(data);
    } catch (err: any) {
      if (err.name === 'AbortError' || err.message === 'canceled') return;
      toast.error(err.message || '获取活动列表失败');
    } finally {
      setLoading(false);
    }
  };

  const fetchShopFrames = async (signal?: AbortSignal) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/shop/items?type=avatarFrame`, {
        headers: { Authorization: `Bearer ${token}` },
        signal
      });
      if (res.ok) {
        const items = await res.json();
        setShopFrames(items);
      }
    } catch (e: any) {
      if (e.name === 'AbortError' || e.message === 'canceled') return;
      console.error('获取头像框失败', e);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchActivities(controller.signal);
    fetchShopFrames(controller.signal);

    return () => {
      controller.abort();
    };
  }, []);

  const handleOpenCreateModal = () => {
    setEditingActivity(null);
    setFormData({
      title: '',
      description: '',
      coverUrl: '',
      embedUrl: '',
      githubUrl: '',
      rewardDiamonds: 10,
      rewardFrameId: '',
      startTime: new Date().toISOString().slice(0, 16),
      endTime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
      isActive: true,
      maxClaimsPerUser: 1,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (act: Activity) => {
    setEditingActivity(act);
    setFormData({
      title: act.title,
      description: act.description || '',
      coverUrl: act.coverUrl || '',
      embedUrl: act.embedUrl,
      githubUrl: act.githubUrl || '',
      rewardDiamonds: act.rewardDiamonds || 0,
      rewardFrameId: typeof act.rewardFrameId === 'object' ? act.rewardFrameId?._id || '' : act.rewardFrameId || '',
      startTime: new Date(act.startTime).toISOString().slice(0, 16),
      endTime: new Date(act.endTime).toISOString().slice(0, 16),
      isActive: act.isActive,
      maxClaimsPerUser: act.maxClaimsPerUser || 1,
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string, title: string) => {
    if (!window.confirm(`确认要删除活动【${title}】吗？`)) return;
    try {
      await activityApi.deleteActivityAdmin(id);
      toast.success('活动已删除');
      fetchActivities();
    } catch (err: any) {
      toast.error(err.message || '删除失败');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.embedUrl.trim()) {
      toast.error('请输入活动名称与游戏 URL');
      return;
    }

    try {
      if (editingActivity) {
        await activityApi.updateActivityAdmin(editingActivity._id, formData);
        toast.success('更新活动成功');
      } else {
        await activityApi.createActivityAdmin(formData);
        toast.success('创建活动成功');
      }
      setIsModalOpen(false);
      fetchActivities();
    } catch (err: any) {
      toast.error(err.message || '保存活动失败');
    }
  };

  const toggleStatus = async (act: Activity) => {
    try {
      await activityApi.updateActivityAdmin(act._id, { isActive: !act.isActive });
      toast.success(act.isActive ? '活动已停用' : '活动已开启');
      fetchActivities();
    } catch (err: any) {
      toast.error('修改状态失败');
    }
  };

  return (
    <div className="p-3 sm:p-5 lg:p-6 max-w-7xl mx-auto space-y-4 sm:space-y-6">
      {/* 顶部标题与操作 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-slate-900/80 p-4 sm:p-5 rounded-2xl border border-slate-800/80 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-0.5 shadow-lg shadow-indigo-500/20 shrink-0">
            <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
              <Gamepad2 className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-400" />
            </div>
          </div>
          <div>
            <h1 className="text-base sm:text-lg lg:text-xl font-bold text-white flex flex-wrap items-center gap-2">
              活动与小游戏管理
              <span className="text-[10px] sm:text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-normal">
                PostMessage 跨域通关领奖
              </span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5 hidden sm:block">
              录入外部 H5 小游戏（GitHub Pages/Vercel），玩家通关后自动触发领发 💎 钻石与限定头像框
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
          <button
            onClick={fetchActivities}
            className="p-2 sm:p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            title="刷新"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleOpenCreateModal}
            className="flex items-center gap-1.5 px-3.5 py-2 sm:py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white text-xs sm:text-sm font-medium shadow-lg shadow-indigo-500/25 hover:opacity-90 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            导入小游戏
          </button>
        </div>
      </div>

      {/* 活动列表 */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 space-y-3">
          <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin" />
          <p className="text-xs sm:text-sm text-slate-400">正在加载活动与游戏数据...</p>
        </div>
      ) : activities.length === 0 ? (
        <div className="text-center py-12 sm:py-16 bg-slate-900/40 border border-slate-800 rounded-2xl p-6 sm:p-8">
          <Gamepad2 className="w-10 h-10 sm:w-12 sm:h-12 text-slate-600 mx-auto mb-3" />
          <p className="text-sm sm:text-base text-slate-300 font-medium">暂无录入的小游戏活动</p>
          <p className="text-xs text-slate-500 mt-1 mb-4">点击上方按钮录入 GitHub Pages 或 H5 游戏网址</p>
          <button
            onClick={handleOpenCreateModal}
            className="px-4 py-2 text-xs rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 transition"
          >
            立即录入活动
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {activities.map((act) => {
            const isExpired = new Date() > new Date(act.endTime);
            const frameObj = typeof act.rewardFrameId === 'object' ? act.rewardFrameId : null;

            return (
              <div
                key={act._id}
                className="group relative bg-slate-900/80 border border-slate-800 hover:border-indigo-500/40 rounded-2xl overflow-hidden shadow-xl transition-all duration-300 flex flex-col justify-between"
              >
                <div>
                  {/* 封面图 & 状态 Badge */}
                  <div className="relative h-36 sm:h-40 bg-slate-950 overflow-hidden">
                    {act.coverUrl ? (
                      <img
                        src={act.coverUrl}
                        alt={act.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950">
                        <Gamepad2 className="w-10 h-10 text-indigo-400/40" />
                      </div>
                    )}

                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <button
                        onClick={() => toggleStatus(act)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md border flex items-center gap-1 transition-all ${
                          act.isActive && !isExpired
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-slate-800/80 text-slate-400 border-slate-700'
                        }`}
                      >
                        {act.isActive && !isExpired ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" /> 进行中
                          </>
                        ) : isExpired ? (
                          <>
                            <XCircle className="w-3 h-3 text-red-400" /> 已过期
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3 text-slate-400" /> 已关闭
                          </>
                        )}
                      </button>
                    </div>

                    <div className="absolute top-2.5 right-2.5">
                      <button
                        onClick={() => setPreviewGameUrl(act.embedUrl)}
                        className="p-1.5 rounded-xl bg-slate-950/70 border border-white/10 text-white backdrop-blur-md hover:bg-indigo-600 transition"
                        title="预览小游戏"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 信息区域 */}
                  <div className="p-3.5 sm:p-4 space-y-2.5">
                    <h3 className="text-sm sm:text-base font-bold text-white group-hover:text-indigo-300 transition-colors line-clamp-1">
                      {act.title}
                    </h3>

                    {act.description && (
                      <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        {act.description}
                      </p>
                    )}

                    {/* 游戏 URL */}
                    <div className="text-[11px] bg-slate-950/80 border border-slate-800 rounded-lg p-2 font-mono text-slate-400 truncate flex items-center justify-between">
                      <span className="truncate">{act.embedUrl}</span>
                      <a
                        href={act.embedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-400 hover:text-indigo-300 ml-1.5 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>

                    {/* 奖励图标 */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {act.rewardDiamonds > 0 && (
                        <div className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 font-medium">
                          <Gem className="w-3 h-3 text-cyan-400" />
                          <span>+{act.rewardDiamonds} 💎</span>
                        </div>
                      )}

                      {frameObj && (
                        <div className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg bg-purple-500/10 text-purple-300 border border-purple-500/20 font-medium">
                          <Award className="w-3 h-3 text-purple-400" />
                          <span>{frameObj.name}</span>
                        </div>
                      )}

                      <div className="text-[11px] px-2 py-0.5 rounded-lg bg-slate-800 text-slate-400 ml-auto">
                        限领 {act.maxClaimsPerUser} 次
                      </div>
                    </div>

                    {/* 起止时间 */}
                    <div className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-600" />
                      <span>
                        {new Date(act.startTime).toLocaleDateString()} - {new Date(act.endTime).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 操作按钮栏 */}
                <div className="px-3.5 sm:px-4 py-2.5 bg-slate-950/50 border-t border-slate-800/80 flex items-center justify-between">
                  <span className="text-[10px] text-slate-500">
                    ID: {act._id.slice(-6)}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleOpenEditModal(act)}
                      className="px-2.5 py-1 text-xs rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition flex items-center gap-1"
                    >
                      <Edit2 className="w-3 h-3 text-indigo-400" /> 编辑
                    </button>
                    <button
                      onClick={() => handleDelete(act._id, act.title)}
                      className="p-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition"
                      title="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 新建/编辑活动弹窗 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] sm:max-h-[88vh] flex flex-col">
            <div className="px-4 sm:px-6 py-3.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
                {editingActivity ? '编辑活动配置' : '导入新小游戏活动'}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white text-base font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-3.5 sm:space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    活动 / 小游戏名称 <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="如：赛博贪吃蛇大冒险"
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    嵌入游戏 URL (iframe embedUrl) <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="url"
                    required
                    value={formData.embedUrl}
                    onChange={(e) => setFormData({ ...formData, embedUrl: e.target.value })}
                    placeholder="https://yourgame.github.io/mygame/"
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  活动介绍 / 玩法说明
                </label>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="游戏通关规则、操作指南等..."
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    封面图片 URL (Cover Image)
                  </label>
                  <input
                    type="url"
                    value={formData.coverUrl}
                    onChange={(e) => setFormData({ ...formData, coverUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    GitHub 仓库地址 (选填)
                  </label>
                  <input
                    type="url"
                    value={formData.githubUrl}
                    onChange={(e) => setFormData({ ...formData, githubUrl: e.target.value })}
                    placeholder="https://github.com/..."
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* 奖励设置 */}
              <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl space-y-3">
                <h3 className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-indigo-400" /> 通关奖励设置
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      通关赠送钻石数 (💎)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.rewardDiamonds}
                      onChange={(e) => setFormData({ ...formData, rewardDiamonds: parseInt(e.target.value) || 0 })}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-900 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      通关赠送限定头像框
                    </label>
                    <select
                      value={formData.rewardFrameId}
                      onChange={(e) => setFormData({ ...formData, rewardFrameId: e.target.value })}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-900 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">-- 无头像框奖励 --</option>
                      {shopFrames.map((frame) => (
                        <option key={frame._id} value={frame._id}>
                          {frame.name} ({frame.rarity || 'common'})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    单用户允许最多领奖次数
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={formData.maxClaimsPerUser}
                    onChange={(e) => setFormData({ ...formData, maxClaimsPerUser: parseInt(e.target.value) || 1 })}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-900 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* 时间与状态 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    开始时间
                  </label>
                  <input
                    type="datetime-local"
                    value={formData.startTime}
                    onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    结束时间 <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formData.endTime}
                    onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 rounded text-indigo-600 bg-slate-950 border-slate-800 focus:ring-indigo-500"
                />
                <label htmlFor="isActive" className="text-xs sm:text-sm font-medium text-slate-300 cursor-pointer">
                  即刻上架启用活动
                </label>
              </div>

              {/* 暗号说明 */}
              <div className="p-3 bg-indigo-950/40 border border-indigo-500/20 rounded-xl text-xs text-indigo-200/90 leading-relaxed">
                💡 <b>游戏对接协议说明：</b> 通关时 H5 调用：
                <code className="block mt-1 p-2 rounded bg-slate-950 text-emerald-400 font-mono text-[10px] sm:text-[11px] overflow-x-auto">
                  window.parent.postMessage(&#123; type: 'OMNIGE_GAME_OVER', pass: true, score: 100 &#125;, '*');
                </code>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs sm:text-sm rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs sm:text-sm rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 hover:opacity-90 text-white font-medium shadow-lg transition"
                >
                  {editingActivity ? '保存修改' : '确认创建'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 预览小游戏 Modal */}
      {previewGameUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="relative w-full max-w-4xl h-[85vh] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="px-3.5 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-2 truncate">
                <Gamepad2 className="w-4 h-4 text-indigo-400 shrink-0" />
                测试预览: <span className="truncate text-slate-400">{previewGameUrl}</span>
              </span>
              <button
                onClick={() => setPreviewGameUrl(null)}
                className="text-slate-400 hover:text-white px-2 font-bold"
              >
                ✕
              </button>
            </div>
            <iframe
              src={previewGameUrl}
              sandbox="allow-scripts allow-same-origin allow-popups"
              className="w-full h-full border-0 bg-black/50"
              title="Mini Game Preview"
            />
          </div>
        </div>
      )}
    </div>
  );
};
