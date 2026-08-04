// client/src/components/wedding/WeddingInviteCard.tsx
import React, { useState } from 'react';
import { Heart, Sparkles, X, QrCode, Share2, Calendar, MapPin, Gift, Copy, Check } from 'lucide-react';
import type { WeddingData } from '../../services/weddingApi';
import { QRCodeGeneratorModal } from '../qrcode/QRCodeGeneratorModal';
import { WeddingLinkPreviewCard } from './WeddingLinkPreviewCard';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  wedding: WeddingData;
  onEnterHall?: (id: string) => void;
}

export const WeddingInviteCard: React.FC<Props> = ({ isOpen, onClose, wedding, onEnterHall }) => {
  const [showQRModal, setShowQRModal] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen || !wedding) return null;

  const groomName = wedding.groom?.displayName || wedding.groom?.username || '新郎';
  const brideName = wedding.bride?.displayName || wedding.bride?.username || '新娘';
  const displayTitle = wedding.weddingTitle || wedding.title || `【${groomName} & ${brideName}】的婚礼`;
  const vowsStr = wedding.customVows || wedding.vows || '无论贫穷富贵，生老病死，我都将执子之手，与子偕老。';
  
  const inviteUrl = `${window.location.origin}/wedding/${wedding._id}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(`💒 收到来自 ${groomName} ❤️ ${brideName} 的婚礼邀请函！\n【${displayTitle}】\n链接：${inviteUrl}`);
    setCopied(true);
    toast.success('💌 婚礼请柬卡片链接已复制到剪贴板！可直接发送在聊天室或动态里');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-lg p-4 animate-fadeIn overflow-y-auto">
      <div className="w-full max-w-lg relative">
        {/* 复古银边雕花流光画框 */}
        <div className="relative bg-gradient-to-b from-slate-900 via-pink-950 to-slate-900 border-4 border-slate-300/80 rounded-3xl p-6 shadow-[0_0_50px_rgba(236,72,153,0.3)] text-center text-white overflow-hidden flex flex-col items-center">
          {/* 雕花四角图案 */}
          <div className="absolute top-2 left-2 text-slate-300 text-xs tracking-widest pointer-events-none font-serif">⚜️</div>
          <div className="absolute top-2 right-2 text-slate-300 text-xs tracking-widest pointer-events-none font-serif">⚜️</div>
          <div className="absolute bottom-2 left-2 text-slate-300 text-xs tracking-widest pointer-events-none font-serif">⚜️</div>
          <div className="absolute bottom-2 right-2 text-slate-300 text-xs tracking-widest pointer-events-none font-serif">⚜️</div>

          <button onClick={onClose} className="absolute top-4 right-4 p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white z-20">
            <X className="w-4 h-4" />
          </button>

          {/* 顶部复古徽章 */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-400/50 text-pink-300 text-xs font-serif mb-4 shadow-md">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            万物阁 · 世纪婚典精美请柬
          </div>

          <h2 className="text-xl sm:text-2xl font-serif font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pink-200 via-rose-100 to-amber-200 mb-4">
            {displayTitle}
          </h2>

          {/* 请柬卡片 Real-time Card Preview */}
          <div className="w-full flex justify-center my-2">
            <WeddingLinkPreviewCard
              wedding={wedding}
              onEnterHall={onEnterHall}
            />
          </div>

          {/* 操作控制组 */}
          <div className="w-full grid grid-cols-2 gap-3 mt-4">
            <button
              onClick={handleCopyLink}
              className="py-2.5 rounded-full bg-slate-800 border border-pink-500/30 hover:bg-slate-700 text-pink-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-pink-400" />}
              {copied ? '已复制请柬' : '复制请柬卡片'}
            </button>

            <button
              onClick={() => setShowQRModal(true)}
              className="py-2.5 rounded-full bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-xs shadow-lg shadow-pink-500/30 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-1.5 border border-pink-200/40"
            >
              <QrCode className="w-4 h-4" />
              生成二维码喜帖
            </button>
          </div>
        </div>
      </div>

      <QRCodeGeneratorModal
        isOpen={showQRModal}
        onClose={() => setShowQRModal(false)}
        defaultType="WEDDING_HALL"
        targetId={wedding._id}
        title={`💒 ${displayTitle}`}
        subtitle="扫码进入万物阁婚礼大殿，现场观礼与送上喜糖祝贺！"
      />
    </div>
  );
};
