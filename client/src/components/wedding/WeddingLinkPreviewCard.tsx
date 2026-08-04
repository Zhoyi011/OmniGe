// client/src/components/wedding/WeddingLinkPreviewCard.tsx
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Heart, Sparkles, QrCode, Calendar, Clock } from 'lucide-react';
import type { WeddingData } from '../../services/weddingApi';
import { QRCodeGeneratorModal } from '../qrcode/QRCodeGeneratorModal';

interface Props {
  wedding?: WeddingData;
  weddingId?: string;
  weddingTitle?: string;
  groomName?: string;
  groomAvatar?: string;
  brideName?: string;
  brideAvatar?: string;
  ringType?: string;
  customVows?: string;
  scheduledTime?: string | Date;
  onEnterHall?: (weddingId: string) => void;
  currentUser?: any;
}

const RING_ICONS: Record<string, string> = {
  '草莓藤蔓戒指': '🍓',
  '星海永恒钻戒': '💎',
  '世纪真爱之冠戒指': '👑'
};

export const WeddingLinkPreviewCard: React.FC<Props> = ({
  wedding,
  weddingId: propWeddingId,
  weddingTitle: propTitle,
  groomName: propGroomName,
  groomAvatar: propGroomAvatar,
  brideName: propBrideName,
  brideAvatar: propBrideAvatar,
  ringType: propRingType,
  customVows: propVows,
  scheduledTime: propTime,
  onEnterHall,
  currentUser
}) => {
  const navigate = useNavigate();
  const [showQRModal, setShowQRModal] = useState(false);

  // 整理数据，兼容直接传入 wedding 对象或离散 props
  const wId = wedding?._id || propWeddingId || 'latest';
  const title = wedding?.weddingTitle || wedding?.title || propTitle || '盛大世纪婚礼';
  const groom = wedding?.groom?.displayName || wedding?.groom?.username || propGroomName || '新郎';
  const groomPic = wedding?.groom?.avatar || propGroomAvatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=groom';
  const bride = wedding?.bride?.displayName || wedding?.bride?.username || propBrideName || '新娘';
  const bridePic = wedding?.bride?.avatar || propBrideAvatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=bride';
  const ring = wedding?.ringType || propRingType || '草莓藤蔓戒指';
  const ringEmoji = RING_ICONS[ring] || '💍';
  const vows = wedding?.customVows || wedding?.vows || propVows || '无论贫穷富贵，生老病死，我都将执子之手，与子偕老。';
  
  const rawTime = wedding?.scheduledTime || wedding?.weddingDate || propTime;
  const formattedTime = rawTime
    ? new Date(rawTime).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '2026-05-21 20:00';

  const handleEnterClick = () => {
    // 优先单页无缝切换
    if (onEnterHall && wId) {
      onEnterHall(wId);
      return;
    }
    // useNavigate 无缝路由
    navigate(`/wedding/${wId}`);
  };

  return (
    <div className="w-full max-w-[300px] sm:w-[340px] my-2 select-none animate-fadeIn">
      {/* 银白色/淡粉色复古欧式雕花边框 + 半透明浪漫玻璃拟态背景 */}
      <div className="relative bg-gradient-to-b from-slate-900/90 via-pink-950/80 to-slate-950/90 border-2 border-slate-200/60 rounded-3xl p-4 shadow-[0_10px_30px_rgba(236,72,153,0.35)] backdrop-blur-md overflow-hidden text-white transition-all duration-300 hover:border-pink-300 hover:shadow-[0_15px_40px_rgba(236,72,153,0.5)]">
        
        {/* 四角精致雕花与流光 */}
        <div className="absolute top-1.5 left-2 text-[10px] text-slate-300 font-serif opacity-80 pointer-events-none">⚜️</div>
        <div className="absolute top-1.5 right-2 text-[10px] text-slate-300 font-serif opacity-80 pointer-events-none">⚜️</div>
        <div className="absolute bottom-1.5 left-2 text-[10px] text-slate-300 font-serif opacity-80 pointer-events-none">⚜️</div>
        <div className="absolute bottom-1.5 right-2 text-[10px] text-slate-300 font-serif opacity-80 pointer-events-none">⚜️</div>
        <div className="absolute top-0 right-0 w-40 h-40 bg-pink-500/10 rounded-full blur-2xl pointer-events-none" />

        {/* 1. 顶部 Header 徽章 */}
        <div className="flex items-center justify-between pb-2 mb-3 border-b border-pink-500/20">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pink-500/20 border border-pink-500/40 text-pink-200 text-[11px] font-bold shadow-sm">
            <Sparkles className="w-3 h-3 text-amber-300 animate-pulse" />
            💒 婚礼邀请函
          </div>

          <span className="text-[10px] text-pink-300/80 font-mono flex items-center gap-1">
            <Clock className="w-3 h-3 text-amber-300" />
            {formattedTime}
          </span>
        </div>

        {/* 2. 中央双人 C 位 + 闪烁定情信物 */}
        <div className="relative flex items-center justify-center my-3 py-1">
          {/* Groom Avatar */}
          <div className="flex flex-col items-center z-10">
            <div className="w-14 h-14 rounded-full border-2 border-pink-400 p-0.5 shadow-lg shadow-pink-500/30 overflow-hidden bg-pink-950">
              <img src={groomPic} alt={groom} className="w-full h-full object-cover rounded-full" />
            </div>
            <span className="text-[11px] font-extrabold text-pink-100 mt-1 max-w-[70px] truncate">{groom}</span>
          </div>

          {/* Center Floating Ring & Particles */}
          <div className="relative mx-3 z-20 flex flex-col items-center">
            <div className="absolute -inset-2 bg-gradient-to-r from-pink-500 to-amber-400 rounded-full blur-md opacity-40 animate-pulse" />
            <div className="w-10 h-10 rounded-full bg-slate-900 border border-amber-300/80 flex items-center justify-center text-lg shadow-md animate-bounce">
              {ringEmoji}
            </div>
            <span className="text-[9px] text-amber-300 font-bold mt-1 tracking-tight truncate max-w-[75px]">{ring}</span>
          </div>

          {/* Bride Avatar */}
          <div className="flex flex-col items-center z-10">
            <div className="w-14 h-14 rounded-full border-2 border-rose-400 p-0.5 shadow-lg shadow-rose-500/30 overflow-hidden bg-rose-950">
              <img src={bridePic} alt={bride} className="w-full h-full object-cover rounded-full" />
            </div>
            <span className="text-[11px] font-extrabold text-rose-100 mt-1 max-w-[70px] truncate">{bride}</span>
          </div>
        </div>

        {/* 3. 自定义标题 & 誓言 Preview */}
        <div className="text-center space-y-1.5 my-3">
          <h4 className="text-sm font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pink-200 via-rose-100 to-amber-200 line-clamp-1">
            {title}
          </h4>

          <div className="bg-black/40 border border-pink-500/20 rounded-xl p-2 text-[11px] text-pink-200/90 italic font-serif leading-relaxed line-clamp-2 text-left">
            “{vows}”
          </div>
        </div>

        {/* 4. 底部双按纽组 */}
        <div className="flex items-center gap-2 pt-2 border-t border-pink-500/20">
          <button
            onClick={handleEnterClick}
            className="flex-1 py-2 rounded-full bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-xs shadow-md shadow-pink-500/40 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-1.5 border border-pink-200/30"
          >
            <Heart className="w-3.5 h-3.5 fill-white" />
            💌 点击赴宴 / 进入婚礼
          </button>

          <button
            onClick={() => setShowQRModal(true)}
            className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-pink-300 hover:text-white border border-slate-700 transition-all active:scale-90"
            title="查看专属二维码"
          >
            <QrCode className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 二维码生成 Modal */}
      {showQRModal && (
        <QRCodeGeneratorModal
          isOpen={showQRModal}
          onClose={() => setShowQRModal(false)}
          defaultType="WEDDING_HALL"
          targetId={wId}
          title={`💒 ${title}`}
          subtitle="扫码进入万物阁婚礼大殿，现场观礼与送上喜糖祝贺！"
        />
      )}
    </div>
  );
};
