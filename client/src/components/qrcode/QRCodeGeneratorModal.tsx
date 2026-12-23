// client/src/components/qrcode/QRCodeGeneratorModal.tsx
import React, { useState, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  X,
  Download,
  Copy,
  Check,
  QrCode,
  Users,
  UserCheck,
  MessageSquare,
  Smartphone,
} from 'lucide-react';
import { generateQRUrl, type QRType } from '../../utils/qrProtocol';
import { copyTextWithPermission } from '../../utils/clipboard';
import toast from 'react-hot-toast';

export interface Props {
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
  logoUrl,
}) => {
  const [copied, setCopied] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const activeType = defaultType;
  const qrUrl = generateQRUrl(activeType, targetId);

  const handleCopyLink = async () => {
    const ok = await copyTextWithPermission(qrUrl);
    if (ok) {
      setCopied(true);
      toast.success('已复制专属二维码链接到剪贴板');
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error('复制失败，请手动复制');
    }
  };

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
      toast.success('二维码已保存到本地');
    } catch {
      toast.error('保存图片失败');
    }
  };

  const getTypeMeta = (type: QRType) => {
    switch (type) {
      case 'APP_SHARE':
        return { icon: <Smartphone className="w-4 h-4 text-sky-500" />, title: '万物阁·全平台通用二维码' };
      case 'ROOM_INVITE':
        return { icon: <Users className="w-4 h-4 text-cyan-500" />, title: '万物阁·群组极速加入通道' };
      case 'USER_PROFILE':
        return { icon: <UserCheck className="w-4 h-4 text-emerald-500" />, title: '万物阁·专属角色名片码' };
      case 'POST_DETAIL':
        return { icon: <MessageSquare className="w-4 h-4 text-amber-500" />, title: '万物阁·动态分享二维码' };
      default:
        return { icon: <QrCode className="w-4 h-4 text-sky-500" />, title: '万物阁·智能二维码' };
    }
  };

  const meta = getTypeMeta(activeType);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t sm:border border-sky-100/90 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-800 dark:text-slate-100"
      >
        {/* 顶栏 */}
        <div className="px-5 py-4 border-b border-sky-100/80 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-sky-50/80 to-cyan-50/70 dark:from-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white dark:bg-slate-800 border border-sky-100 dark:border-slate-700 flex items-center justify-center shadow-sm shrink-0">
              {meta.icon}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {title || meta.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {subtitle || '使用万物阁扫一扫即可直接跳转'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-sky-100/60 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭分享二维码"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 二维码展示区 */}
        <div className="p-6 flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-white to-sky-50/50 dark:from-slate-900 dark:to-slate-950">
          <div
            ref={qrRef}
            className="p-4 bg-white rounded-3xl shadow-xl border-2 border-sky-200/80 relative"
          >
            <QRCodeCanvas
              value={qrUrl}
              size={212}
              bgColor="#ffffff"
              fgColor="#0f172a"
              level="H"
              imageSettings={
                avatarUrl || logoUrl
                  ? {
                      src: avatarUrl || logoUrl || '',
                      height: 44,
                      width: 44,
                      excavate: true,
                    }
                  : undefined
              }
            />
            {!(avatarUrl || logoUrl) && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 border-2 border-white shadow-md flex items-center justify-center text-xs font-extrabold text-white">
                  万
                </div>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 text-center max-w-xs leading-relaxed">
            支持使用万物阁内置扫码器或保存图片发送给好友识别
          </p>
        </div>

        {/* 底部操作栏 */}
        <div className="p-4 border-t border-sky-100/80 dark:border-slate-800 grid grid-cols-2 gap-3 bg-white/90 dark:bg-slate-900">
          <button
            type="button"
            onClick={handleCopyLink}
            className="min-h-[44px] px-4 rounded-xl bg-sky-50 dark:bg-slate-800 border border-sky-200/80 dark:border-slate-700 hover:bg-sky-100/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4 text-sky-500" />}
            <span>{copied ? '已复制链接' : '复制专属链接'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadImage}
            className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-md shadow-sky-500/20 transition"
          >
            <Download className="w-4 h-4" />
            <span>保存二维码</span>
          </button>
        </div>
      </div>
    </div>
  );
};
