// client/src/components/activity/ActivityCenterModal.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gamepad2,
  X,
  Sparkles,
  Gem,
  Award,
  Calendar,
  Play,
  CheckCircle2,
  Clock,
  Settings,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import { activityApi, type Activity } from '../../services/activityApi';
import { ActivityRunner } from './ActivityRunner';
import { ActivityAdmin } from '../admin/ActivityAdmin';
import toast from 'react-hot-toast';

interface ActivityCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: string;
}

export const ActivityCenterModal: React.FC<ActivityCenterModalProps> = ({
  isOpen,
  onClose,
  userRole = 'user',
}) => {
  const [activeActivities, setActiveActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);
  const [activeTab, setActiveTab] = useState<'activities' | 'admin'>('activities');

  const isAdmin = ['admin', 'super_admin', 'owner'].includes(userRole);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    if (isOpen) {
      setLoading(true);
      activityApi
        .getActiveActivities(controller.signal)
        .then((list) => {
          if (isMounted) {
            setActiveActivities(list);
          }
        })
        .catch((e: any) => {
          if (e.name === 'AbortError' || e.message === 'canceled') return;
          console.error('获取活动失败:', e);
          if (isMounted) {
            toast.error(e.message || '获取活动列表失败');
          }
        })
        .finally(() => {
          if (isMounted) {
            setLoading(false);
          }
        });
    }

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-950/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-5xl h-[92vh] sm:h-[88vh] bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="px-3.5 sm:px-6 py-3 sm:py-4 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between shrink-0 gap-2">
            <div className="flex items-center gap-2.5 sm:gap-3 truncate">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500 p-0.5 shadow-lg shadow-purple-500/20 shrink-0">
                <div className="w-full h-full bg-slate-950 rounded-[10px] sm:rounded-[14px] flex items-center justify-center">
                  <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
                </div>
              </div>
              <div className="truncate">
                <h2 className="text-sm sm:text-base md:text-lg font-bold text-white flex items-center gap-2 truncate">
                  万物阁 · 游乐场与活动中心
                  <span className="hidden sm:inline-flex text-xs px-2 py-0.5 rounded-full bg-gradient-to-r from-indigo-500/20 to-purple-500/20 text-indigo-300 border border-indigo-500/30">
                    通关拿大奖 💎
                  </span>
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                  玩游戏即刻赢取通用钻石与限定专属角色头像框
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* 管理员切换 Tab */}
              {isAdmin && (
                <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    onClick={() => setActiveTab('activities')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg transition-all ${
                      activeTab === 'activities'
                        ? 'bg-indigo-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    游戏大厅
                  </button>
                  <button
                    onClick={() => setActiveTab('admin')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg transition-all flex items-center gap-1 ${
                      activeTab === 'admin'
                        ? 'bg-indigo-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Settings className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">导入管理</span>
                    <span className="sm:hidden">管理</span>
                  </button>
                </div>
              )}

              <button
                onClick={onClose}
                className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
              >
                <X className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {/* Content Area */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-6 bg-slate-950/40">
            {activeTab === 'admin' && isAdmin ? (
              <ActivityAdmin />
            ) : (
              <div>
                {/* 顶部 Banner 宣传 */}
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 border border-indigo-500/30 p-4 sm:p-6 mb-4 sm:mb-6">
                  <div className="relative z-10 max-w-xl space-y-1.5 sm:space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-[11px] sm:text-xs font-medium">
                      <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-400" />
                      H5 小游戏无缝跨域对接
                    </div>
                    <h1 className="text-lg sm:text-xl md:text-2xl font-black text-white leading-snug">
                      挑战精选 H5 小游戏，通关自动领豪礼
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      游戏挑战成功后无需人工审核，系统将通过 safe postMessage 信号瞬间自动发放奖励！
                    </p>
                  </div>

                  <div className="absolute top-1/2 -right-8 -translate-y-1/2 opacity-15 sm:opacity-25 pointer-events-none">
                    <Gamepad2 className="w-48 h-48 sm:w-64 sm:h-64 text-indigo-400" />
                  </div>
                </div>

                {/* 刷新与数量列表 */}
                <div className="flex items-center justify-between mb-3 sm:mb-4">
                  <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                    当前可参与活动 ({activeActivities.length})
                  </h3>
                  <button
                    onClick={fetchActiveActivities}
                    className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新列表
                  </button>
                </div>

                {/* 活动列表 Card Grid */}
                {loading ? (
                  <div className="flex flex-col items-center justify-center py-16 sm:py-20">
                    <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mb-2" />
                    <p className="text-xs text-slate-400">正在获取最新精彩活动...</p>
                  </div>
                ) : activeActivities.length === 0 ? (
                  <div className="text-center py-16 sm:py-20 bg-slate-900/50 rounded-2xl border border-slate-800 p-6 sm:p-8">
                    <Gamepad2 className="w-10 h-10 sm:w-12 sm:h-12 text-slate-600 mx-auto mb-3" />
                    <p className="text-slate-300 font-medium text-xs sm:text-sm">暂无正在生效的活动</p>
                    <p className="text-xs text-slate-500 mt-1">管理员录入新活动后将在此展示</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {activeActivities.map((act) => {
                      const userClaims = act.userClaimCount || 0;
                      const isFullyClaimed = userClaims >= act.maxClaimsPerUser;
                      const frameObj = typeof act.rewardFrameId === 'object' ? act.rewardFrameId : null;

                      return (
                        <div
                          key={act._id}
                          className="group bg-slate-900/80 border border-slate-800 hover:border-indigo-500/50 rounded-2xl overflow-hidden shadow-xl transition-all duration-300 flex flex-col justify-between"
                        >
                          <div>
                            {/* 封面 */}
                            <div className="relative h-36 sm:h-44 bg-slate-950 overflow-hidden">
                              {act.coverUrl ? (
                                <img
                                  src={act.coverUrl}
                                  alt={act.title}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950">
                                  <Gamepad2 className="w-10 h-10 sm:w-12 sm:h-12 text-indigo-400/40" />
                                </div>
                              )}

                              {/* 已领奖 overlay */}
                              {isFullyClaimed && (
                                <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2">
                                  <div className="px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> 已领满上限 ({userClaims}/{act.maxClaimsPerUser})
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* 内容 */}
                            <div className="p-3.5 sm:p-4 space-y-2.5">
                              <h4 className="text-sm sm:text-base font-bold text-white group-hover:text-indigo-300 transition-colors line-clamp-1">
                                {act.title}
                              </h4>

                              {act.description && (
                                <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                                  {act.description}
                                </p>
                              )}

                              {/* 奖励徽章 */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {act.rewardDiamonds > 0 && (
                                  <div className="flex items-center gap-1 text-[11px] sm:text-xs px-2.5 py-1 rounded-lg bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 font-semibold">
                                    <Gem className="w-3.5 h-3.5 text-cyan-400" />
                                    <span>+{act.rewardDiamonds} 💎</span>
                                  </div>
                                )}

                                {frameObj && (
                                  <div className="flex items-center gap-1 text-[11px] sm:text-xs px-2.5 py-1 rounded-lg bg-purple-500/10 text-purple-300 border border-purple-500/20 font-semibold">
                                    <Award className="w-3.5 h-3.5 text-purple-400" />
                                    <span>{frameObj.name}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 底部按钮 */}
                          <div className="p-3.5 sm:p-4 bg-slate-950/50 border-t border-slate-800/80 flex items-center justify-between gap-2">
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
                              <Clock className="w-3 h-3 text-slate-600 shrink-0" />
                              <span className="truncate">截至 {new Date(act.endTime).toLocaleDateString()}</span>
                            </div>

                            <button
                              onClick={() => setSelectedActivity(act)}
                              className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white text-xs font-bold shadow-md shadow-indigo-500/20 hover:opacity-90 transition flex items-center gap-1.5 shrink-0 active:scale-95"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>开始游戏</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.div>

        {/* 游戏 Runner 弹出层 */}
        {selectedActivity && (
          <ActivityRunner
            activity={selectedActivity}
            onClose={() => setSelectedActivity(null)}
            onClaimedSuccess={() => {
              fetchActiveActivities();
            }}
          />
        )}
      </div>
    </AnimatePresence>
  );
};
