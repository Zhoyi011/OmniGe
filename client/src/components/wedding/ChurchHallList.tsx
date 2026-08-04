// client/src/components/wedding/ChurchHallList.tsx
import React, { useEffect, useState } from 'react';
import { Heart, Sparkles, Plus, Calendar, Award, User, Clock, QrCode } from 'lucide-react';
import { weddingApi, type WeddingData } from '../../services/weddingApi';
import { WeddingRegistryModal } from './WeddingRegistryModal';
import { WeddingInviteCard } from './WeddingInviteCard';
import { WeddingHallModal } from './WeddingHallModal';

interface Props {
  currentUser?: any;
}

export const ChurchHallList: React.FC<Props> = ({ currentUser }) => {
  const [weddings, setWeddings] = useState<WeddingData[]>([]);
  const [activeTab, setActiveTab] = useState<'today' | 'my'>('today');
  const [isLoading, setIsLoading] = useState(true);

  // Modals
  const [showRegistryModal, setShowRegistryModal] = useState(false);
  const [selectedWeddingForInvite, setSelectedWeddingForInvite] = useState<WeddingData | null>(null);
  const [selectedWeddingForHall, setSelectedWeddingForHall] = useState<WeddingData | null>(null);

  const loadWeddings = async () => {
    setIsLoading(true);
    const list = await weddingApi.getWeddingList();
    setWeddings(list);
    setIsLoading(false);
  };

  useEffect(() => {
    loadWeddings();
  }, []);

  const filteredWeddings = weddings.filter(w => {
    if (activeTab === 'my') {
      const uId = currentUser?._id;
      return w.groom?._id === uId || w.bride?._id === uId;
    }
    return true;
  });

  const getStageBadge = (stage: string) => {
    switch (stage) {
      case 'waiting_for_couple':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">⏳ 等待双新人就绪</span>;
      case 'welcome':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-pink-500/20 text-pink-300 border border-pink-500/30 animate-pulse">🌹 迎宾开场</span>;
      case 'vows':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">📜 庄严誓言</span>;
      case 'rings':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">💍 交换戒指</span>;
      case 'candy_drop':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 animate-bounce">🍬 天降喜糖</span>;
      case 'afterparty':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">🎉 狂欢派对</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-400">进行中</span>;
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 text-white space-y-6">
      {/* 1. 顶部 Hero Banner & 控制面板 */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-pink-950 via-slate-900 to-rose-950 p-6 sm:p-8 border border-pink-500/30 shadow-2xl">
        <div className="absolute top-0 right-0 w-96 h-96 bg-pink-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-pink-500/20 border border-pink-500/40 text-pink-300 text-xs font-bold mb-3">
              <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-spin" />
              万物阁 · 世纪婚典中心
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pink-300 via-rose-200 to-amber-200 flex items-center gap-2">
              教堂婚礼大厅
              <Heart className="w-6 h-6 text-pink-500 fill-pink-500 animate-pulse" />
            </h1>
            <p className="text-xs sm:text-sm text-pink-200/80 mt-1">
              见证佳偶天成，体验 AI 司仪开场、手写签到、电子喜帖与天降喜糖！
            </p>
          </div>

          <button
            onClick={() => setShowRegistryModal(true)}
            className="w-full sm:w-auto px-6 py-3 rounded-full bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-sm shadow-xl shadow-pink-500/30 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 border border-pink-300/40"
          >
            <Plus className="w-4 h-4" />
            💖 预约世纪婚礼
          </button>
        </div>

        {/* Tab 切换 */}
        <div className="flex items-center gap-2 mt-6 border-t border-pink-500/20 pt-4">
          <button
            onClick={() => setActiveTab('today')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'today'
                ? 'bg-pink-500 text-white shadow-lg shadow-pink-500/30'
                : 'bg-slate-800/80 text-slate-400 hover:text-white'
            }`}
          >
            今日婚礼 ({weddings.length})
          </button>
          <button
            onClick={() => setActiveTab('my')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'my'
                ? 'bg-pink-500 text-white shadow-lg shadow-pink-500/30'
                : 'bg-slate-800/80 text-slate-400 hover:text-white'
            }`}
          >
            我的婚礼
          </button>
        </div>
      </div>

      {/* 2. 婚礼卡片列表 (3端响应式: 手机1列, 平板2列, 电脑3列) */}
      {isLoading ? (
        <div className="py-16 text-center text-pink-300">
          <Sparkles className="w-8 h-8 animate-spin mx-auto mb-2" />
          <p className="text-xs">正在调取婚礼大殿列表...</p>
        </div>
      ) : filteredWeddings.length === 0 ? (
        <div className="py-16 text-center bg-slate-900/60 rounded-3xl border border-pink-500/20 p-8">
          <Heart className="w-12 h-12 text-pink-500/40 mx-auto mb-3" />
          <p className="text-sm font-bold text-pink-200">暂无相关婚礼举行中</p>
          <p className="text-xs text-slate-400 mt-1 mb-4">快来预约专属于你与挚爱的浪漫婚礼吧！</p>
          <button
            onClick={() => setShowRegistryModal(true)}
            className="px-5 py-2 rounded-full bg-pink-500 text-white font-bold text-xs hover:scale-105 transition-all"
          >
            立刻预约婚礼
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredWeddings.map((w) => {
            const groomName = w.groom?.displayName || w.groom?.username || '新郎';
            const brideName = w.bride?.displayName || w.bride?.username || '新娘';

            return (
              <div
                key={w._id}
                className="group relative bg-slate-900/80 rounded-2xl border border-pink-500/30 hover:border-pink-500/70 p-5 shadow-xl transition-all duration-300 hover:-translate-y-1 flex flex-col justify-between"
              >
                <div>
                  {/* 新人双头像 */}
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center -space-x-3">
                      <div className="w-12 h-12 rounded-full border-2 border-pink-400 overflow-hidden bg-pink-950 shadow-md">
                        <img src={w.groom?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=groom'} alt="" className="w-full h-full object-cover" />
                      </div>
                      <div className="w-12 h-12 rounded-full border-2 border-rose-400 overflow-hidden bg-rose-950 shadow-md">
                        <img src={w.bride?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=bride'} alt="" className="w-full h-full object-cover" />
                      </div>
                    </div>

                    {getStageBadge(w.ceremonyStage)}
                  </div>

                  {/* 标题 & 场地 */}
                  <h3 className="text-base font-extrabold text-pink-100 group-hover:text-pink-300 transition-colors line-clamp-1 mb-1">
                    {w.title}
                  </h3>
                  <p className="text-xs text-pink-300/80 mb-3 flex items-center gap-2">
                    <span>佳偶: {groomName} ❤️ {brideName}</span>
                  </p>

                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-slate-300">
                      🏛️ {w.venueTheme || '梦幻粉色圣殿'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-amber-300">
                      💍 {w.ringType || '草莓藤蔓戒指'}
                    </span>
                  </div>
                </div>

                {/* 底部按钮 */}
                <div className="pt-3 border-t border-pink-500/20 flex items-center gap-2">
                  <button
                    onClick={() => setSelectedWeddingForHall(w)}
                    className="flex-1 py-2 rounded-xl bg-pink-500/20 hover:bg-pink-500 text-pink-300 hover:text-white font-bold text-xs transition-all text-center border border-pink-500/30"
                  >
                    进入婚礼大殿
                  </button>
                  <button
                    onClick={() => setSelectedWeddingForInvite(w)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-pink-300 transition-all border border-slate-700"
                    title="查看电子喜帖"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. 模态框组 */}
      <WeddingRegistryModal
        isOpen={showRegistryModal}
        onClose={() => setShowRegistryModal(false)}
        currentUser={currentUser}
        onSuccess={() => {
          setShowRegistryModal(false);
          loadWeddings();
        }}
      />

      {selectedWeddingForInvite && (
        <WeddingInviteCard
          isOpen={!!selectedWeddingForInvite}
          onClose={() => setSelectedWeddingForInvite(null)}
          wedding={selectedWeddingForInvite}
          onEnterHall={(id) => {
            const found = weddings.find(w => w._id === id) || selectedWeddingForInvite;
            setSelectedWeddingForInvite(null);
            setSelectedWeddingForHall(found);
          }}
        />
      )}

      {selectedWeddingForHall && (
        <WeddingHallModal
          isOpen={!!selectedWeddingForHall}
          onClose={() => setSelectedWeddingForHall(null)}
          currentUser={currentUser}
        />
      )}
    </div>
  );
};
