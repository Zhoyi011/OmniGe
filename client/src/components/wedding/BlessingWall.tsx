// client/src/components/wedding/BlessingWall.tsx
import React, { useState } from 'react';
import { Send, Heart, Gift, Sparkles, Flower2, CircleDollarSign } from 'lucide-react';
import { weddingApi, type BlessingItem } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  weddingId: string;
  blessings: BlessingItem[];
  onBlessingAdded?: (blessing: BlessingItem) => void;
  userDiamonds?: number;
  onDiamondsUpdated?: (newDiamonds: number) => void;
}

const GIFTS = [
  { type: 'blessing', name: '诚挚贺词', cost: 0, icon: '💌', color: 'text-pink-300' },
  { type: 'flower', name: '鲜花捧花', cost: 10, icon: '💐', color: 'text-rose-400' },
  { type: 'ring', name: '誓言真爱戒', cost: 99, icon: '💍', color: 'text-amber-300' },
  { type: 'diamond', name: '世纪真爱海', cost: 520, icon: '💎', color: 'text-cyan-300' },
];

export const BlessingWall: React.FC<Props> = ({
  weddingId,
  blessings,
  onBlessingAdded,
  userDiamonds = 0,
  onDiamondsUpdated
}) => {
  const [message, setMessage] = useState('');
  const [selectedGift, setSelectedGift] = useState<'blessing' | 'flower' | 'ring' | 'diamond'>('blessing');
  const [isSending, setIsSending] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) {
      toast.error('请输入祝福贺词');
      return;
    }

    const currentGift = GIFTS.find(g => g.type === selectedGift);
    if (currentGift && currentGift.cost > userDiamonds) {
      toast.error(`钻石不足！赠送 ${currentGift.name} 需要 ${currentGift.cost} 钻石`);
      return;
    }

    setIsSending(true);
    try {
      const res = await weddingApi.sendBlessing({
        weddingId,
        message: message.trim(),
        giftType: selectedGift
      });

      if (res.success && res.blessing) {
        toast.success('🎉 祝福送达，愿新人白头偕老！');
        setMessage('');
        if (onBlessingAdded) onBlessingAdded(res.blessing);
        if (res.remainingDiamonds !== undefined && onDiamondsUpdated) {
          onDiamondsUpdated(res.remainingDiamonds);
        }
      } else {
        toast.error(res.message || '发送失败，请稍后重试');
      }
    } catch (err) {
      toast.error('发送祝福出错');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="w-full bg-slate-900/80 border border-pink-500/30 rounded-2xl p-4 backdrop-blur-md shadow-xl text-white flex flex-col h-[400px] sm:h-[450px]">
      <div className="flex items-center justify-between pb-3 border-b border-pink-500/20 mb-3">
        <h4 className="text-sm font-bold text-pink-300 flex items-center gap-1.5">
          <Heart className="w-4 h-4 text-pink-500 fill-pink-500 animate-pulse" />
          婚礼实时弹幕祝福墙
        </h4>
        <div className="text-xs text-amber-300 font-semibold flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/30">
          <CircleDollarSign className="w-3.5 h-3.5" />
          <span>我的钻石: {userDiamonds}</span>
        </div>
      </div>

      {/* 祝福列表区域 */}
      <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 scrollbar-thin scrollbar-thumb-pink-500/30">
        {blessings.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs">
            <Sparkles className="w-8 h-8 text-pink-400/50 mb-1 animate-bounce" />
            <span>首位发送祝福的嘉宾将获新人福气好运！</span>
          </div>
        ) : (
          blessings.map((b, idx) => {
            const giftInfo = GIFTS.find(g => g.type === b.giftType);
            return (
              <div
                key={b._id || idx}
                className="bg-slate-800/60 border border-pink-500/20 rounded-xl p-2.5 flex items-start gap-2.5 hover:border-pink-500/40 transition-all animate-fadeIn"
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-pink-500 to-rose-400 flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden text-white shadow-md">
                  {b.userAvatar ? (
                    <img src={b.userAvatar} alt="" className="w-full h-full object-cover" />
                  ) : (
                    (b.userName || '宾')[0]
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-xs font-semibold text-pink-200 truncate">
                      {b.userName || '热心嘉宾'}
                    </span>
                    {giftInfo && giftInfo.cost > 0 && (
                      <span className={`text-[10px] px-2 py-0.5 rounded-full bg-pink-500/20 font-bold border border-pink-500/30 ${giftInfo.color}`}>
                        赠送了 {giftInfo.icon} {giftInfo.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-200 break-words leading-relaxed">
                    {b.message}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 选择打赏礼物 */}
      <div className="grid grid-cols-4 gap-1.5 py-2.5 border-t border-pink-500/20 my-1">
        {GIFTS.map(g => (
          <button
            key={g.type}
            type="button"
            onClick={() => setSelectedGift(g.type as any)}
            className={`py-1.5 px-1 rounded-xl text-center transition-all ${
              selectedGift === g.type
                ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold shadow-md scale-105 border border-pink-200'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span className="text-sm block">{g.icon}</span>
            <span className="text-[10px] block line-clamp-1">{g.name}</span>
            <span className="text-[9px] text-amber-300/90 block">
              {g.cost === 0 ? '免费' : `${g.cost}💎`}
            </span>
          </button>
        ))}
      </div>

      {/* 发送框 */}
      <form onSubmit={handleSend} className="flex items-center gap-2">
        <input
          type="text"
          placeholder="给新人送上百年好合的佳话祝福..."
          value={message}
          onChange={e => setMessage(e.target.value)}
          className="flex-1 px-3 py-2 text-xs rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-pink-500"
          maxLength={80}
        />
        <button
          type="submit"
          disabled={isSending}
          className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg hover:brightness-110 active:scale-95 transition-all flex items-center gap-1 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>送祝福</span>
        </button>
      </form>
    </div>
  );
};
