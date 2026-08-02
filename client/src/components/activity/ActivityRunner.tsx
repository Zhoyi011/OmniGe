// client/src/components/activity/ActivityRunner.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gamepad2, X, Gem, Award, Sparkles, Trophy, CheckCircle2, RefreshCw } from 'lucide-react';
import { activityApi, type Activity, type ClaimRewardResult } from '../../services/activityApi';
import toast from 'react-hot-toast';

interface ActivityRunnerProps {
  activity: Activity;
  onClose: () => void;
  onClaimedSuccess?: () => void;
}

export const ActivityRunner: React.FC<ActivityRunnerProps> = ({
  activity,
  onClose,
  onClaimedSuccess,
}) => {
  const [claiming, setClaiming] = useState(false);
  const [claimResult, setClaimResult] = useState<ClaimRewardResult | null>(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const [gameLoaded, setGameLoaded] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 触发领奖逻辑
  const handleClaimReward = useCallback(
    async (score?: number) => {
      if (claiming) return;
      setClaiming(true);
      const loadingToast = toast.loading('正在通过跨域安全暗号向服务器请求发奖...');

      try {
        const result = await activityApi.claimReward(activity._id, { score });
        toast.dismiss(loadingToast);

        if (!isMountedRef.current) return;

        if (result.alreadyClaimed) {
          toast.success('🎉 您已成功通关过本活动！');
        } else {
          toast.success('🏆 恭喜通关！奖励已实时发放到您的背包账户');
        }

        setClaimResult(result);
        setShowResultModal(true);

        if (onClaimedSuccess) {
          onClaimedSuccess();
        }
      } catch (err: any) {
        toast.dismiss(loadingToast);
        if (isMountedRef.current) {
          toast.error(err.message || '领奖失败，请稍后重试');
        }
      } finally {
        if (isMountedRef.current) {
          setClaiming(false);
        }
      }
    },
    [activity._id, claiming, onClaimedSuccess]
  );

  // postMessage 跨域与来源安全校验
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;

      // 源与窗口安全校验：要求消息来源于关联的嵌入 iframe 内部窗口，防止跨域或页面外部伪造
      if (iframeRef.current && event.source && event.source !== iframeRef.current.contentWindow) {
        return;
      }

      if (data.type === 'OMNIGE_GAME_OVER' || data.type === 'GAME_OVER') {
        if (data.pass) {
          console.log('✅ [ActivityRunner] 收到来自合法 iframe 窗口的通关信号:', data);
          handleClaimReward(data.score);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [handleClaimReward]);


  const frameObj = typeof activity.rewardFrameId === 'object' ? activity.rewardFrameId : null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col overflow-hidden">
      {/* 顶部控制导航栏 */}
      <div className="h-14 sm:h-16 px-3 sm:px-6 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0 z-10 shadow-lg">
        <div className="flex items-center gap-2.5 sm:gap-3 truncate">
          <div className="p-1.5 sm:p-2 rounded-xl bg-gradient-to-tr from-indigo-500 to-purple-500 text-white shrink-0">
            <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="truncate">
            <h2 className="text-xs sm:text-sm md:text-base font-bold text-white line-clamp-1">
              {activity.title}
            </h2>
            <p className="text-[10px] sm:text-xs text-slate-400 hidden sm:block">
              提示：游戏中完成通关后将自动触发 postMessage 发奖暗号
            </p>
          </div>
        </div>

        {/* 顶部奖励 & 操作 */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-2 px-3 py-1 bg-slate-950 rounded-xl border border-slate-800 text-xs">
            {activity.rewardDiamonds > 0 && (
              <span className="text-cyan-400 flex items-center gap-1 font-semibold">
                <Gem className="w-3.5 h-3.5" /> +{activity.rewardDiamonds} 💎
              </span>
            )}
            {frameObj && (
              <span className="text-purple-400 flex items-center gap-1 font-semibold">
                <Award className="w-3.5 h-3.5" /> {frameObj.name}
              </span>
            )}
          </div>

          {/* 调试/测试手动领奖按钮 */}
          <button
            onClick={() => handleClaimReward(100)}
            disabled={claiming}
            className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] sm:text-xs font-medium border border-slate-700 transition flex items-center gap-1"
            title="测试 postMessage 领奖请求"
          >
            <Sparkles className="w-3 h-3 text-amber-400" />
            <span className="hidden sm:inline">模拟通关领奖</span>
            <span className="sm:hidden">测试领奖</span>
          </button>

          <button
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            title="退出游戏"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>

      {/* 游戏 Iframe 视口 */}
      <div className="relative flex-1 w-full h-full bg-black overflow-hidden">
        {!gameLoaded && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 text-slate-400 space-y-3 z-10">
            <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin" />
            <p className="text-xs sm:text-sm">正在安全加载小游戏环境...</p>
          </div>
        )}

        <iframe
          ref={iframeRef}
          src={activity.embedUrl}
          title={activity.title}
          sandbox="allow-scripts allow-same-origin allow-popups"
          onLoad={() => setGameLoaded(true)}
          className="w-full h-full border-0"
        />
      </div>

      {/* 通关领奖结算 Modal */}
      <AnimatePresence>
        {showResultModal && claimResult && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="relative w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 text-center shadow-2xl space-y-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 mx-auto rounded-3xl bg-gradient-to-tr from-amber-400 via-purple-500 to-indigo-500 p-1 shadow-xl shadow-purple-500/30">
                <div className="w-full h-full bg-slate-950 rounded-[20px] flex items-center justify-center">
                  <Trophy className="w-8 h-8 sm:w-10 sm:h-10 text-amber-400 animate-bounce" />
                </div>
              </div>

              <div>
                <h3 className="text-lg sm:text-xl font-black text-white flex items-center justify-center gap-1.5">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                  {claimResult.alreadyClaimed ? '您已获得过奖励' : '游戏通关，奖励到账！'}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  感谢体验【{activity.title}】，已为您实时发放到背包
                </p>
              </div>

              {/* 得到的奖励展示 */}
              <div className="p-3.5 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                {((claimResult.claimedDiamonds ?? claimResult.rewardDiamonds) || 0) > 0 && (
                  <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-cyan-300">
                    <span className="flex items-center gap-1.5">
                      <Gem className="w-4 h-4 text-cyan-400" /> 钻石奖励
                    </span>
                    <span>+{(claimResult.claimedDiamonds ?? claimResult.rewardDiamonds)} 💎</span>
                  </div>
                )}

                {(claimResult.claimedFrame || claimResult.rewardFrame) && (
                  <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-purple-300 pt-1 border-t border-slate-900">
                    <span className="flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-purple-400" /> 限定头像框
                    </span>
                    <span>{(claimResult.claimedFrame || claimResult.rewardFrame)?.name}</span>
                  </div>
                )}

                <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-900">
                  当前个人钻石数: {claimResult.newDiamondBalance ?? claimResult.totalDiamonds}
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  onClick={() => setShowResultModal(false)}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white font-bold text-xs sm:text-sm shadow-lg hover:opacity-90 transition active:scale-95"
                >
                  太棒了，继续游戏
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
