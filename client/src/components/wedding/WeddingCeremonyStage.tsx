// client/src/components/wedding/WeddingCeremonyStage.tsx
import React from 'react';
import Countdown from 'react-countdown';
import { Heart, Gift, Sparkles, Music, Award, Flame, Play } from 'lucide-react';
import { weddingApi } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  weddingId: string;
  stage: 'waiting_for_couple' | 'welcome' | 'vows' | 'rings' | 'candy_drop' | 'afterparty';
  groomConfirmed?: boolean;
  brideConfirmed?: boolean;
  groomName?: string;
  brideName?: string;
  isGroomOrBride?: boolean;
  weddingDate?: string;
  vows?: string;
  customVows?: string;
  isCoupleOrAdmin?: boolean;
  onDropCandyClick?: () => void;
  onStageChanged?: (stage: string) => void;
  onConfirmStartClick?: () => void;
}

const STAGES = [
  { key: 'waiting_for_couple', label: '双新人就绪', icon: '🔒', desc: '新郎与新娘确认就绪后开启大殿' },
  { key: 'welcome', label: '迎宾开场', icon: '🌹', desc: '宾客就座 · 奏婚礼进行曲' },
  { key: 'vows', label: '庄严誓言', icon: '📜', desc: '新郎新娘宣读执子之手誓词' },
  { key: 'rings', label: '交换戒指', icon: '💍', desc: '戴上定情信物，神圣定情' },
  { key: 'candy_drop', label: '天降喜糖', icon: '🍬', desc: '喜撒糖果与全屏福气红包' },
  { key: 'afterparty', label: '狂欢派对', icon: '🎉', desc: '欢歌笑语，全场浪漫畅聊' },
];

export const WeddingCeremonyStage: React.FC<Props> = ({
  weddingId,
  stage,
  groomConfirmed = false,
  brideConfirmed = false,
  groomName = '新郎',
  brideName = '新娘',
  isGroomOrBride = false,
  weddingDate,
  vows,
  customVows,
  isCoupleOrAdmin,
  onDropCandyClick,
  onStageChanged,
  onConfirmStartClick
}) => {
  const targetTime = weddingDate ? new Date(weddingDate).getTime() : Date.now() + 3600000;

  const handleStageSelect = async (newStage: string) => {
    if (!isCoupleOrAdmin) return;
    const res = await weddingApi.updateStage(weddingId, newStage);
    if (res.success && onStageChanged) {
      onStageChanged(newStage);
      toast.success(`婚礼仪式阶段已切换为：${STAGES.find(s => s.key === newStage)?.label}`);
    }
  };

  const currentStageInfo = STAGES.find(s => s.key === stage) || STAGES[0];

  return (
    <div className="w-full bg-slate-900/80 border border-pink-500/30 rounded-2xl p-4 sm:p-5 backdrop-blur-md shadow-xl text-white">
      {/* 仪式进度条 */}
      <div className="flex items-center justify-between gap-1 overflow-x-auto pb-3 scrollbar-none mb-4">
        {STAGES.map((s, idx) => {
          const isActive = stage === s.key;
          return (
            <button
              key={s.key}
              onClick={() => handleStageSelect(s.key)}
              disabled={!isCoupleOrAdmin}
              className={`flex-1 min-w-[80px] sm:min-w-[100px] py-2 px-2 rounded-xl text-center transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg shadow-pink-500/30 scale-105 font-bold border border-pink-300'
                  : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              } ${isCoupleOrAdmin ? 'cursor-pointer active:scale-95' : 'cursor-default'}`}
            >
              <span className="text-base block mb-0.5">{s.icon}</span>
              <span className="text-xs block line-clamp-1">{s.label}</span>
            </button>
          );
        })}
      </div>

      {/* 舞台中央主展示区 */}
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-pink-950/60 via-slate-900/90 to-rose-950/60 p-5 border border-pink-500/20 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-pink-500/20 border border-pink-500/40 text-pink-300 text-xs font-semibold mb-3">
          <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-spin" />
          当前环节：{currentStageInfo.label} {currentStageInfo.icon}
        </div>

        <p className="text-sm sm:text-base text-pink-100 font-medium mb-4">
          {currentStageInfo.desc}
        </p>

        {/* 阶段 0: 双新人就绪确认锁 */}
        {stage === 'waiting_for_couple' && (
          <div className="my-2 p-4 bg-slate-900/80 rounded-2xl border border-pink-500/40 shadow-xl max-w-md mx-auto">
            <h4 className="text-sm font-bold text-pink-300 mb-3 flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300 animate-pulse" />
              双新人就绪确认锁 (Dual Confirmation Lock)
            </h4>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className={`p-3 rounded-xl border text-center transition-all ${groomConfirmed ? 'bg-pink-950/60 border-pink-500 text-pink-200' : 'bg-slate-800/60 border-slate-700 text-slate-400'}`}>
                <div className="text-xs font-semibold mb-1">新郎: {groomName}</div>
                <div className="text-xs font-bold">
                  {groomConfirmed ? '✅ 已准备就绪' : '⏳ 等待点亮确认'}
                </div>
              </div>
              <div className={`p-3 rounded-xl border text-center transition-all ${brideConfirmed ? 'bg-pink-950/60 border-pink-500 text-pink-200' : 'bg-slate-800/60 border-slate-700 text-slate-400'}`}>
                <div className="text-xs font-semibold mb-1">新娘: {brideName}</div>
                <div className="text-xs font-bold">
                  {brideConfirmed ? '✅ 已准备就绪' : '⏳ 等待点亮确认'}
                </div>
              </div>
            </div>
            {isGroomOrBride && onConfirmStartClick && (
              <button
                onClick={onConfirmStartClick}
                className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-xs sm:text-sm shadow-lg shadow-pink-500/40 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                <Heart className="w-4 h-4 text-white fill-white animate-pulse" />
                💖 我已准备就绪 (开启婚礼大殿)
              </button>
            )}
            {!isGroomOrBride && (
              <p className="text-xs text-slate-400">正在等待新郎新娘双双点亮准备就绪，开启世纪婚礼全场盛宴...</p>
            )}
          </div>
        )}

        {/* 阶段 1: 开场倒计时 */}
        {stage === 'welcome' && (
          <div className="my-2 p-3 bg-black/40 rounded-xl inline-block border border-pink-500/30">
            <span className="text-xs text-slate-300 block mb-1">距离仪式开始倒计时</span>
            <Countdown
              date={targetTime}
              renderer={({ hours, minutes, seconds, completed }) => {
                if (completed) {
                  return <span className="text-pink-400 font-bold text-sm">吉时已到！仪式正式隆重开启！</span>;
                }
                return (
                  <div className="flex items-center gap-2 justify-center font-mono text-lg font-bold text-amber-300">
                    <span className="px-2 py-1 bg-slate-800 rounded">{String(hours).padStart(2, '0')}</span>:
                    <span className="px-2 py-1 bg-slate-800 rounded">{String(minutes).padStart(2, '0')}</span>:
                    <span className="px-2 py-1 bg-slate-800 rounded">{String(seconds).padStart(2, '0')}</span>
                  </div>
                );
              }}
            />
          </div>
        )}

        {/* 阶段 2: 誓言宣读 */}
        {stage === 'vows' && (
          <div className="my-2 p-4 bg-pink-900/30 rounded-xl border border-pink-400/30 italic text-xs sm:text-sm text-pink-200 leading-relaxed font-serif text-left">
            <span className="text-pink-300 font-bold block not-italic mb-1">📜 执子之手 · 浪漫誓词：</span>
            “{customVows || vows || '无论顺境还是逆境，贫穷还是富有，健康还是疾病，我将永远爱你、珍惜你，直至生命的尽头。'}”
          </div>
        )}

        {/* 阶段 3: 交换戒指 */}
        {stage === 'rings' && (
          <div className="my-2 flex justify-center items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-amber-400 to-amber-200 flex items-center justify-center text-2xl shadow-lg shadow-amber-500/30 animate-bounce">
              💍
            </div>
            <p className="text-xs text-amber-200 text-left font-semibold">
              钻石恒久远，一颗永流传<br />
              请全场贵宾为新人掌声祝福！
            </p>
          </div>
        )}

        {/* 阶段 4: 天降喜糖 */}
        {stage === 'candy_drop' && (
          <div className="my-2 flex flex-col items-center">
            <div className="flex items-center gap-2 mb-3">
              <Gift className="w-6 h-6 text-amber-300 animate-bounce" />
              <span className="text-sm font-bold text-amber-200">新人天降蜜糖喜气散福！</span>
            </div>
            {onDropCandyClick && (
              <button
                onClick={onDropCandyClick}
                className="px-6 py-2.5 text-xs font-bold rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-rose-500 text-white shadow-xl shadow-pink-500/40 hover:scale-105 active:scale-95 transition-all flex items-center gap-2"
              >
                <Flame className="w-4 h-4 text-amber-200 fill-amber-200" />
                抢福气喜糖红包
              </button>
            )}
          </div>
        )}

        {/* 阶段 5: 狂欢派对 */}
        {stage === 'afterparty' && (
          <div className="my-2 flex items-center justify-center gap-2 text-xs text-pink-200">
            <Music className="w-4 h-4 text-pink-400 animate-spin" />
            <span>婚礼派对进行中！可在右侧祝福墙畅聊互动并打赏佳偶！</span>
          </div>
        )}

        {/* 管理员/新人操控按钮 */}
        {isCoupleOrAdmin && (
          <div className="mt-4 pt-3 border-t border-pink-500/20 flex flex-wrap items-center justify-center gap-2">
            <span className="text-[11px] text-pink-300/80 mr-2">新人操控面板:</span>
            {onDropCandyClick && (
              <button
                onClick={onDropCandyClick}
                className="px-3 py-1 text-xs font-semibold rounded-lg bg-pink-600 hover:bg-pink-500 text-white active:scale-95"
              >
                🍬 撒喜糖雨
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
