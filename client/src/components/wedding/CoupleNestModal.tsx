// client/src/components/wedding/CoupleNestModal.tsx
import React, { useState } from 'react';
import { Heart, Sparkles, X, Gift, Award, QrCode, Crown, Trophy, Send } from 'lucide-react';
import type { WeddingData } from '../../services/weddingApi';
import { weddingApi } from '../../services/weddingApi';
import { QRCodeGeneratorModal } from '../qrcode/QRCodeGeneratorModal';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  wedding?: WeddingData | null;
  currentUser?: any;
}

export const CoupleNestModal: React.FC<Props> = ({ isOpen, onClose, wedding: initialWedding, currentUser }) => {
  const [wedding, setWedding] = useState<WeddingData | null>(initialWedding || null);
  const [loadingWedding, setLoadingWedding] = useState(!initialWedding);
  const [showQRModal, setShowQRModal] = useState(false);
  const [giftMsg, setGiftMsg] = useState('愿你们白头偕老，幸福美满！');
  const [selectedGift, setSelectedGift] = useState<'blessing' | 'flower' | 'ring' | 'diamond'>('flower');
  const [isSending, setIsSending] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      if (initialWedding) {
        setWedding(initialWedding);
        setLoadingWedding(false);
      } else {
        setLoadingWedding(true);
        weddingApi.getWeddingDetail('latest').then((data) => {
          setWedding(data);
          setLoadingWedding(false);
        }).catch(() => {
          setLoadingWedding(false);
        });
      }
    }
  }, [isOpen, initialWedding]);

  if (!isOpen) return null;

  if (loadingWedding) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn">
        <div className="bg-slate-900 border border-pink-500/40 rounded-3xl p-8 text-center text-white space-y-3">
          <div className="text-3xl animate-bounce">💕</div>
          <p className="text-sm font-bold">正在进入情侣小窝...</p>
        </div>
      </div>
    );
  }

  if (!wedding) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn">
        <div className="bg-slate-900 border border-pink-500/40 rounded-3xl p-8 text-center text-white max-w-sm space-y-4">
          <div className="text-4xl">💍</div>
          <h3 className="text-lg font-bold text-pink-200">暂无关联的情侣小窝</h3>
          <p className="text-xs text-slate-400">您尚未发起或绑定 CP 小窝，可以用戒指与好友求婚，或者预订预约婚礼解锁！</p>
          <button onClick={onClose} className="px-6 py-2 rounded-full bg-pink-500 text-white font-bold text-xs hover:bg-pink-600">
            知道了
          </button>
        </div>
      </div>
    );
  }

  const groomName = wedding.groom?.displayName || wedding.groom?.username || '新郎';
  const brideName = wedding.bride?.displayName || wedding.bride?.username || '新娘';

  // 计算相恋天数 (基于创建时间/婚礼日期)
  const createdTimestamp = wedding.weddingDate ? new Date(wedding.weddingDate).getTime() : Date.now();
  const diffDays = Math.max(1, Math.floor((Date.now() - createdTimestamp) / (1000 * 60 * 60 * 24)) + 100);

  const handleSendGift = async () => {
    setIsSending(true);
    try {
      const res = await weddingApi.sendBlessing({
        weddingId: wedding._id,
        message: giftMsg,
        giftType: selectedGift
      });
      if (res.success) {
        toast.success('🎁 赠送礼物成功！CP 小窝甜蜜值上涨！');
      } else {
        toast.error(res.message || '送礼失败');
      }
    } catch (err) {
      toast.error('请求失败');
    } finally {
      setIsSending(false);
    }
  };

  const blessingsList = wedding.blessings || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-pink-500/40 rounded-3xl overflow-hidden shadow-2xl relative text-white">
        
        {/* 二次元动漫风双人 Header Banner */}
        <div className="relative h-48 sm:h-56 w-full bg-gradient-to-r from-pink-900 via-rose-900 to-indigo-950 p-6 flex items-end justify-between overflow-hidden">
          <img
            src="https://images.unsplash.com/photo-1518895949257-7621c3c786d7?w=1200&q=80"
            alt="Anime Banner"
            className="absolute inset-0 w-full h-full object-cover opacity-30 mix-blend-overlay"
          />
          <button onClick={onClose} className="absolute top-4 right-4 z-20 p-2 rounded-full bg-slate-900/60 hover:bg-slate-900 text-slate-300">
            <X className="w-5 h-5" />
          </button>

          {/* 新人双人特写 */}
          <div className="relative z-10 flex items-center gap-4">
            <div className="flex items-center -space-x-4">
              <div className="w-16 h-16 rounded-full border-2 border-pink-400 overflow-hidden shadow-xl bg-pink-950">
                <img src={wedding.groom?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=groom'} alt="" className="w-full h-full object-cover" />
              </div>
              <div className="w-16 h-16 rounded-full border-2 border-rose-400 overflow-hidden shadow-xl bg-rose-950 z-10">
                <img src={wedding.bride?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=bride'} alt="" className="w-full h-full object-cover" />
              </div>
            </div>

            <div>
              <h3 className="text-xl font-extrabold text-pink-100 flex items-center gap-2">
                {groomName} ❤️ {brideName}
              </h3>
              <p className="text-xs text-pink-200/90 font-bold mt-0.5">
                万物阁情侣小窝 · 甜蜜誓约
              </p>
            </div>
          </div>

          {/* 相恋天数打卡卡片 */}
          <div className="relative z-10 bg-black/50 border border-pink-500/40 backdrop-blur-md px-4 py-2 rounded-2xl text-center">
            <span className="text-[10px] text-pink-300 block">相恋打卡</span>
            <span className="text-lg font-extrabold text-amber-300 font-mono">第 {diffDays} 天</span>
          </div>
        </div>

        {/* 展台与排行榜区 */}
        <div className="p-6 space-y-6">
          {/* 1. 婚戒展台 (Pedestal) */}
          <div className="bg-slate-800/60 border border-pink-500/20 rounded-2xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-amber-200 p-0.5 shadow-lg shadow-amber-500/20">
                <div className="w-full h-full bg-slate-900 rounded-[14px] flex items-center justify-center text-xl">
                  💍
                </div>
              </div>
              <div>
                <span className="text-xs text-slate-400 block">信物展台</span>
                <span className="text-sm font-bold text-amber-200">{wedding.ringType || '草莓藤蔓戒指'}</span>
              </div>
            </div>

            <button
              onClick={() => setShowQRModal(true)}
              className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-pink-300 text-xs font-bold flex items-center gap-1.5 active:scale-95"
            >
              <QrCode className="w-4 h-4" />
              小窝二维码
            </button>
          </div>

          {/* 2. CP 礼物榜单排行榜 (皇冠 1/2/3) */}
          <div>
            <h4 className="text-xs font-bold text-pink-300 mb-3 flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-400" />
              CP 守护榜 (礼物贡献 Top 3)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[0, 1, 2].map((idx) => {
                const item = blessingsList[idx];
                const crowns = ['🥇', '🥈', '🥉'];
                const colors = ['border-amber-400 bg-amber-950/20', 'border-slate-400 bg-slate-900/40', 'border-amber-700 bg-amber-950/10'];

                return (
                  <div key={idx} className={`p-3 rounded-2xl border ${item ? colors[idx] : 'border-slate-800 bg-slate-800/30'} text-center`}>
                    <div className="text-xl mb-1">{crowns[idx]}</div>
                    <div className="text-xs font-bold text-pink-200 truncate">{item ? item.userName : '虚位以待'}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{item ? item.message : '奉献第一份祝福'}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. 送礼给 CP 窗口 */}
          <div className="bg-slate-800/80 border border-pink-500/30 rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-pink-300 flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-pink-400" />
              向 CP 送礼/献花打赏
            </h4>

            <div className="flex items-center gap-2">
              {[
                { type: 'blessing', label: '🌹 玫瑰', cost: '免费' },
                { type: 'flower', label: '🌸 花海', cost: '10 钻石' },
                { type: 'ring', label: '💍 戒指', cost: '52 钻石' },
                { type: 'diamond', label: '💎 皇冠', cost: '100 钻石' }
              ].map(g => (
                <button
                  key={g.type}
                  onClick={() => setSelectedGift(g.type as any)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all ${
                    selectedGift === g.type
                      ? 'bg-pink-500 text-white border-pink-300 shadow-md shadow-pink-500/30'
                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  <div>{g.label}</div>
                  <div className="text-[10px] opacity-80">{g.cost}</div>
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={giftMsg}
                onChange={e => setGiftMsg(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-pink-500/30 text-white text-xs focus:outline-none focus:border-pink-500"
                placeholder="附言祝福..."
              />
              <button
                onClick={handleSendGift}
                disabled={isSending}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white text-xs font-bold hover:scale-105 active:scale-95 transition-all flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" />
                送礼
              </button>
            </div>
          </div>
        </div>
      </div>

      <QRCodeGeneratorModal
        isOpen={showQRModal}
        onClose={() => setShowQRModal(false)}
        defaultType="WEDDING_HALL"
        targetId={wedding._id}
        title={`💕 【${groomName} & ${brideName}】的情侣小窝`}
        subtitle="扫码探访 CP 专属空间，打卡送礼记录甜蜜瞬间！"
      />
    </div>
  );
};
