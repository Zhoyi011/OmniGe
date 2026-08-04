// client/src/components/qrcode/QRCodeGeneratorModal.tsx
import React, { useState, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { 
  X, 
  Download, 
  Copy, 
  Share2, 
  Check, 
  Sparkles, 
  QrCode, 
  Users, 
  UserCheck, 
  Heart, 
  MessageSquare,
  Smartphone
} from 'lucide-react';
import { generateQRUrl, type QRType } from '../../utils/qrProtocol';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  defaultType?: QRType;
  targetId?: string;
  title?: string;
  subtitle?: string;
  avatarUrl?: string;
  logoUrl?: string;
}

export const QRCodeGeneratorModal: React.FC<Props> = ({
  isOpen,
  onClose,
  defaultType = 'APP_SHARE',
  targetId,
  title,
  subtitle,
  avatarUrl,
  logoUrl
}) => {
  const [copied, setCopied] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  // 根据传入的 defaultType 与 targetId 计算生成的链接
  const activeType = defaultType;
  const qrUrl = generateQRUrl(activeType, targetId);

  // 复制链接
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopied(true);
      toast.success('已复制专属二维码链接到剪贴板！');
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error('复制失败，请手动复制');
    }
  };

  // 下载二维码 PNG 图片
  const handleDownloadImage = () => {
    if (!qrRef.current) return;
    const canvas = qrRef.current.querySelector('canvas');
    if (!canvas) {
      toast.error('二维码未正常渲染');
      return;
    }

    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `omnige-qr-${activeType.toLowerCase()}-${targetId || 'code'}.png`;
      a.click();
      toast.success('二维码已保存到本地相册/下载文件');
    } catch (err) {
      toast.error('保存图片失败');
    }
  };

  // 获取图标与默认标题
  const getTypeMeta = (type: QRType) => {
    switch (type) {
      case 'APP_SHARE':
        return { icon: <Smartphone className="w-4 h-4 text-cyan-400" />, label: '分享应用', title: '万物阁·全平台通用客户端' };
      case 'ROOM_INVITE':
        return { icon: <Users className="w-4 h-4 text-purple-400" />, label: '群聊邀请', title: '万物阁·群组极速加入通道' };
      case 'USER_PROFILE':
        return { icon: <UserCheck className="w-4 h-4 text-emerald-400" />, label: '好友名片', title: '万物阁·个人专属二维码名片' };
      case 'POST_DETAIL':
        return { icon: <MessageSquare className="w-4 h-4 text-amber-400" />, label: '动态分享', title: '万物阁·精彩社交圈动态' };
      case 'WEDDING_HALL':
        return { icon: <Heart className="w-4 h-4 text-pink-500 fill-pink-500" />, label: '婚礼喜帖', title: '万物阁·世纪婚礼邀请函' };
      default:
        return { icon: <QrCode className="w-4 h-4 text-blue-400" />, label: '通用码', title: '万物阁·智能二维码' };
    }
  };

  const meta = getTypeMeta(activeType);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md animate-fadeIn p-0 sm:p-4">
      {/* 📱 移动端 Bottom Sheet / 💻 Desktop 居中高颜值 Modal */}
      <div className="w-full max-w-md bg-slate-900 border-t sm:border border-slate-700/60 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-white transform transition-all duration-300">
        
        {/* 1. Modal 顶部标题栏 */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-slate-800 border border-slate-700">
              {meta.icon}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                {title || meta.title}
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </h3>
              <p className="text-[11px] text-slate-400">
                {subtitle || '扫描下方二维码极速跳转至相应页面'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 二维码海报展台 */}
        <div className="p-6 flex flex-col items-center justify-center bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950">
          
          {/* 高精 Canvas 二维码卡片 */}
          <div 
            ref={qrRef}
            className="p-4 bg-white rounded-2xl shadow-2xl border-4 border-purple-500/30 relative group transform transition hover:scale-105 duration-300"
          >
            <QRCodeCanvas
              value={qrUrl}
              size={220}
              bgColor="#ffffff"
              fgColor="#0f172a"
              level="H" // 高纠错等级以支持中心 Logo Overlay
              imageSettings={
                avatarUrl || logoUrl ? {
                  src: avatarUrl || logoUrl || '',
                  height: 48,
                  width: 48,
                  excavate: true
                } : undefined
              }
            />

            {/* 二维码中心极客 Emblem Overlay */}
            {!(avatarUrl || logoUrl) && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-10 h-10 rounded-xl bg-slate-900 border-2 border-purple-400 shadow-lg flex items-center justify-center text-xs font-extrabold text-purple-300">
                  万
                </div>
              </div>
            )}
          </div>

          <p className="mt-4 text-xs text-slate-400 text-center max-w-xs leading-relaxed">
            支持微信、浏览器、iOS / Android 相机或万物阁扫码器直接扫描识别
          </p>
        </div>

        {/* 4. 底部动作按钮区 */}
        <div className="p-4 bg-slate-900/90 border-t border-slate-800 grid grid-cols-2 gap-3">
          <button
            onClick={handleCopyLink}
            className="py-2.5 px-4 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-750 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-purple-400" />}
            <span>{copied ? '链接已复制' : '复制专属链接'}</span>
          </button>

          <button
            onClick={handleDownloadImage}
            className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-purple-600/30 active:scale-95 transition-all"
          >
            <Download className="w-4 h-4" />
            <span>保存二维码</span>
          </button>
        </div>

      </div>
    </div>
  );
};
