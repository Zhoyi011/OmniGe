// client/src/components/portal/PortalAdminModal.tsx

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, Trash2, Edit3, Save, RotateCcw, Users, Clock, Sparkles, Check } from 'lucide-react';
import { 
  getPortalConfig, 
  savePortalConfig, 
  DEFAULT_PORTAL_CONFIG,
  type PortalConfig,
  type TeamMember,
  type MilestoneItem
} from '../../services/portalConfig';
import toast from 'react-hot-toast';

interface PortalAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigSaved: (config: PortalConfig) => void;
}

export const PortalAdminModal: React.FC<PortalAdminModalProps> = ({
  isOpen,
  onClose,
  onConfigSaved
}) => {
  const [config, setConfig] = useState<PortalConfig>(() => getPortalConfig());
  const [activeTab, setActiveTab] = useState<'team' | 'timeline' | 'general'>('team');

  if (!isOpen) return null;

  const handleSave = () => {
    savePortalConfig(config);
    onConfigSaved(config);
    toast.success('🎉 Portal 门户配置更新成功！', {
      style: {
        borderRadius: '16px',
        background: '#0f172a',
        color: '#fff',
        fontSize: '13px'
      }
    });
    onClose();
  };

  const handleRestoreDefault = () => {
    if (window.confirm('确定要恢复 Portal 默认初始配置吗？')) {
      setConfig(DEFAULT_PORTAL_CONFIG);
      savePortalConfig(DEFAULT_PORTAL_CONFIG);
      onConfigSaved(DEFAULT_PORTAL_CONFIG);
      toast.success('已恢复默认配置');
    }
  };

  /* ----- Team Member Management Handlers ----- */
  const handleAddMember = () => {
    const newMember: TeamMember = {
      id: `member-${Date.now()}`,
      name: '新合伙人',
      roleTag: '前端工程师',
      avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=Member${Date.now()}`,
      joinDate: '2026-08',
      bio: '致力于为万物阁带来更加极致的产品体验。'
    };
    setConfig(prev => ({
      ...prev,
      team: [...prev.team, newMember]
    }));
  };

  const handleUpdateMember = (id: string, field: keyof TeamMember, value: string) => {
    setConfig(prev => ({
      ...prev,
      team: prev.team.map(m => m.id === id ? { ...m, [field]: value } : m)
    }));
  };

  const handleDeleteMember = (id: string) => {
    setConfig(prev => ({
      ...prev,
      team: prev.team.filter(m => m.id !== id)
    }));
  };

  /* ----- Timeline Milestone Management Handlers ----- */
  const handleAddMilestone = () => {
    const newM: MilestoneItem = {
      id: `m-${Date.now()}`,
      version: 'v1.1.0',
      date: '2026-09-01',
      title: '重大功能升级',
      description: '新增全新二次元互动场景与角色心动剧情。',
      badge: '规划中',
      highlight: false
    };
    setConfig(prev => ({
      ...prev,
      timeline: [...prev.timeline, newM]
    }));
  };

  const handleUpdateMilestone = (id: string, field: keyof MilestoneItem, value: any) => {
    setConfig(prev => ({
      ...prev,
      timeline: prev.timeline.map(m => m.id === id ? { ...m, [field]: value } : m)
    }));
  };

  const handleDeleteMilestone = (id: string) => {
    setConfig(prev => ({
      ...prev,
      timeline: prev.timeline.filter(m => m.id !== id)
    }));
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 20 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-800 rounded-3xl p-6 max-w-3xl w-full text-slate-800 dark:text-slate-100 shadow-2xl relative space-y-6 max-h-[85vh] flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 rounded-xl">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-800 dark:text-white">
                  👑 Portal 动态门户管理员后台
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  配置合伙人名片墙、创作里程碑时间轴及 Slogan 标语
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white transition rounded-xl"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Tabs */}
          <div className="flex gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
            <button
              onClick={() => setActiveTab('team')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'team'
                  ? 'bg-sky-500 text-white shadow-md'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>合伙人团队 ({config.team.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('timeline')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'timeline'
                  ? 'bg-sky-500 text-white shadow-md'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>创作经历时间轴 ({config.timeline.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('general')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'general'
                  ? 'bg-sky-500 text-white shadow-md'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>基础标语 & Slogan</span>
            </button>
          </div>

          {/* Tab Content (Scrollable) */}
          <div className="flex-1 overflow-y-auto pr-1 space-y-4">
            {activeTab === 'team' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    团队成员列表
                  </span>
                  <button
                    onClick={handleAddMember}
                    className="px-3 py-1.5 bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 rounded-xl text-xs font-bold hover:bg-sky-200 transition flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新增合伙人</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {config.team.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <img src={m.avatar} alt="Avatar" className="w-8 h-8 rounded-full border border-sky-300" />
                          <span className="text-xs font-bold text-slate-800 dark:text-white">{m.name}</span>
                        </div>
                        <button
                          onClick={() => handleDeleteMember(m.id)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition"
                          title="删除成员"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-[11px] text-slate-400">姓名/称呼</label>
                          <input
                            type="text"
                            value={m.name}
                            onChange={(e) => handleUpdateMember(m.id, 'name', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">分工/角色标签</label>
                          <input
                            type="text"
                            value={m.roleTag}
                            onChange={(e) => handleUpdateMember(m.id, 'roleTag', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">GitHub 链接</label>
                          <input
                            type="text"
                            value={m.githubUrl || ''}
                            onChange={(e) => handleUpdateMember(m.id, 'githubUrl', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">加入年月</label>
                          <input
                            type="text"
                            value={m.joinDate || ''}
                            onChange={(e) => handleUpdateMember(m.id, 'joinDate', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-400">个人介绍/简介</label>
                        <textarea
                          rows={2}
                          value={m.bio}
                          onChange={(e) => handleUpdateMember(m.id, 'bio', e.target.value)}
                          className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'timeline' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    里程碑时间轴
                  </span>
                  <button
                    onClick={handleAddMilestone}
                    className="px-3 py-1.5 bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 rounded-xl text-xs font-bold hover:bg-sky-200 transition flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新增里程碑</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {config.timeline.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold px-2 py-0.5 bg-sky-100 dark:bg-sky-900 text-sky-700 dark:text-sky-300 rounded-lg">
                            {m.version}
                          </span>
                          <span className="text-xs font-bold text-slate-800 dark:text-white">{m.title}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-[11px] text-amber-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!m.highlight}
                              onChange={(e) => handleUpdateMilestone(m.id, 'highlight', e.target.checked)}
                              className="rounded text-sky-500 focus:ring-sky-400"
                            />
                            <span>高亮节点</span>
                          </label>
                          <button
                            onClick={() => handleDeleteMilestone(m.id)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <label className="text-[11px] text-slate-400">版本号</label>
                          <input
                            type="text"
                            value={m.version}
                            onChange={(e) => handleUpdateMilestone(m.id, 'version', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">日期</label>
                          <input
                            type="text"
                            value={m.date}
                            onChange={(e) => handleUpdateMilestone(m.id, 'date', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">徽章标签</label>
                          <input
                            type="text"
                            value={m.badge || ''}
                            onChange={(e) => handleUpdateMilestone(m.id, 'badge', e.target.value)}
                            className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-400">事件名称</label>
                        <input
                          type="text"
                          value={m.title}
                          onChange={(e) => handleUpdateMilestone(m.id, 'title', e.target.value)}
                          className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-400">详细介绍</label>
                        <textarea
                          rows={2}
                          value={m.description}
                          onChange={(e) => handleUpdateMilestone(m.id, 'description', e.target.value)}
                          className="w-full mt-0.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'general' && (
              <div className="space-y-4 text-xs">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    版本号 (Version)
                  </label>
                  <input
                    type="text"
                    value={config.version}
                    onChange={(e) => setConfig({ ...config, version: e.target.value })}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    主标语 Slogan
                  </label>
                  <input
                    type="text"
                    value={config.slogan}
                    onChange={(e) => setConfig({ ...config, slogan: e.target.value })}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    副标语 Sub-Slogan
                  </label>
                  <textarea
                    rows={3}
                    value={config.subSlogan}
                    onChange={(e) => setConfig({ ...config, subSlogan: e.target.value })}
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={handleRestoreDefault}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>恢复默认设置</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold transition"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="px-5 py-2 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl text-xs font-bold shadow-md hover:opacity-95 transition flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>保存并发布配置</span>
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
