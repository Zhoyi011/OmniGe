// client/src/components/wedding/WeddingInviteQRCode.tsx
import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Share2, Copy, Check, Heart, Sparkles, X } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props {
  weddingId: string;
  groomName: string;
  brideName: string;
  isOpen: boolean;
  onClose: () => void;
}

export const WeddingInviteQRCode: React.FC<Props> = ({
  weddingId,
  groomName,
  brideName,
  isOpen,
  onClose
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const inviteUrl = `${window.location.origin}/?weddingId=${weddingId}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    toast.success('请柬链接已成功复制到剪贴板！');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-sm bg-gradient-to-b from-rose-900/90 via-slate-900 to-slate-950 border-2 border-pink-500/50 rounded-3xl p-6 shadow-2xl text-white relative text-center">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-pink-200/70 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-pink-500/20 text-pink-400 mb-3 border border-pink-500/40 animate-pulse">
          <Heart className="w-6 h-6 fill-pink-500" />
        </div>

        <h3 className="text-xl font-extrabold tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-pink-300 via-rose-200 to-amber-200 mb-1">
          婚礼喜帖 · 诚挚请柬
        </h3>
        <p className="text-xs text-pink-200/80 mb-6 flex items-center justify-center gap-1">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          诚邀您参加 {groomName} ❤️ {brideName} 的结婚大典
        </p>

        {/* 二维码卡片 */}
        <div className="bg-white p-4 rounded-2xl shadow-xl inline-block mb-6 border-4 border-pink-300/80">
          <QRCodeSVG
            value={inviteUrl}
            size={160}
            fgColor="#9d174d"
            bgColor="#ffffff"
            level="H"
            includeMargin={true}
          />
          <p className="text-[10px] text-pink-800 font-semibold mt-1">扫码同赴婚礼殿堂</p>
        </div>

        <div className="space-y-3">
          <button
            onClick={handleCopyLink}
            className="w-full py-2.5 px-4 text-xs font-bold rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg shadow-pink-500/30 hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-green-300" /> : <Copy className="w-4 h-4" />}
            {copied ? '链接已复制' : '复制专属婚礼请柬链接'}
          </button>

          <p className="text-[10px] text-slate-400">
            发送给亲朋好友，分享新人幸福喜悦！
          </p>
        </div>
      </div>
    </div>
  );
};
