// client/src/components/wedding/GuestSignatureModal.tsx
import React, { useRef, useState } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { PenTool, RotateCcw, Check, MessageSquare, X } from 'lucide-react';
import { weddingApi, type GuestBookEntry } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  weddingId: string;
  isOpen: boolean;
  onClose: () => void;
  onSignedSuccess: (entry: GuestBookEntry) => void;
}

export const GuestSignatureModal: React.FC<Props> = ({ weddingId, isOpen, onClose, onSignedSuccess }) => {
  const sigCanvas = useRef<SignatureCanvas | null>(null);
  const [guestName, setGuestName] = useState('');
  const [message, setMessage] = useState('祝两位新人永结同心，百年好合！');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleClear = () => {
    sigCanvas.current?.clear();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    let signatureImg = '';
    if (sigCanvas.current && !sigCanvas.current.isEmpty()) {
      signatureImg = sigCanvas.current.getTrimmedCanvas().toDataURL('image/png');
    }

    setIsSubmitting(true);
    try {
      const res = await weddingApi.signGuestbook({
        weddingId,
        name: guestName.trim() || '嘉宾',
        signatureImg,
        message: message.trim()
      });

      if (res.success && res.entry) {
        toast.success('✍️ 婚礼电子名册手写签到成功！');
        onSignedSuccess(res.entry);
        onClose();
      } else {
        toast.error(res.message || '签到失败，请稍后重试');
      }
    } catch (err) {
      toast.error('签到出错，请稍重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-lg bg-slate-900/95 border border-pink-500/40 rounded-2xl p-5 sm:p-6 shadow-2xl text-white relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <h3 className="text-xl font-bold text-pink-400 mb-1 flex items-center gap-2">
          <PenTool className="w-5 h-5 text-pink-500" />
          婚礼嘉宾手写电子签到
        </h3>
        <p className="text-xs text-slate-400 mb-4">请留下您的手写真迹与真挚誓言祝福</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-pink-200 mb-1">您的贵姓大名</label>
            <input
              type="text"
              placeholder="请输入您的名字（如：张三）"
              value={guestName}
              onChange={e => setGuestName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-800/80 border border-slate-700 text-white focus:outline-none focus:border-pink-500"
              maxLength={20}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-pink-200">电子手写板 (签名)</label>
              <button
                type="button"
                onClick={handleClear}
                className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重写
              </button>
            </div>
            <div className="w-full h-36 bg-white rounded-xl overflow-hidden border-2 border-pink-300/50 shadow-inner relative cursor-crosshair">
              <SignatureCanvas
                ref={sigCanvas}
                penColor="#ec4899"
                canvasProps={{
                  className: 'w-full h-full signature-canvas'
                }}
              />
              <span className="absolute bottom-1 right-2 text-[10px] text-slate-400 pointer-events-none">
                在此处使用手势/鼠标手写
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-pink-200 mb-1 flex items-center gap-1">
              <MessageSquare className="w-3.5 h-3.5 text-pink-400" />
              贺词寄语
            </label>
            <textarea
              rows={2}
              placeholder="对新人的祝福名言..."
              value={message}
              onChange={e => setMessage(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl bg-slate-800/80 border border-slate-700 text-white focus:outline-none focus:border-pink-500 resize-none"
              maxLength={100}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-semibold rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg shadow-pink-500/25 hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              {isSubmitting ? '保存中...' : '盖章入册'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
