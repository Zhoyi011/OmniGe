// client/src/components/voice/VoiceGiftModal.tsx
// 万物阁语音房送礼弹窗：支持选择麦上角色、挑选中意礼物、附带祝福语并全房广播

import React, { useEffect, useState } from 'react';
import { Gift, Loader2, Sparkles, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { shopApi, type ShopItem } from '../../services/shopApi';
import AvatarFrame from '../common/AvatarFrame';
import type { VoiceSeatPersona } from '../../services/voiceTypes';

export interface VoiceGiftTarget {
  userId: string;
  persona: VoiceSeatPersona;
  seatLabel: string;
}

interface VoiceGiftModalProps {
  isOpen: boolean;
  onClose: () => void;
  targets: VoiceGiftTarget[];
  currentDiamonds: number;
  senderPersonaId?: string;
  onGiftSent: (payload: {
    targetPersona: VoiceSeatPersona;
    gift: ShopItem;
    message: string;
  }) => Promise<void> | void;
}

export const VoiceGiftModal: React.FC<VoiceGiftModalProps> = ({
  isOpen,
  onClose,
  targets,
  currentDiamonds,
  senderPersonaId,
  onGiftSent,
}) => {
  const [gifts, setGifts] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [selectedGiftId, setSelectedGiftId] = useState<string>('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setLoading(true);
    });
    shopApi
      .getItems('gift')
      .then((items) => {
        if (cancelled) return;
        setGifts(items);
        if (items.length > 0) {
          setSelectedGiftId((prev) => prev || items[0]._id);
        }
      })
      .catch(() => {
        if (!cancelled) setGifts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const targetObj = targets.find((t) => t.persona._id === selectedTargetId) || targets[0] || null;
  const giftObj = gifts.find((g) => g._id === selectedGiftId) || null;

  const handleSend = async () => {
    if (!targetObj) {
      toast.error('当前麦上暂无可送礼的嘉宾');
      return;
    }
    if (!giftObj) {
      toast.error('请先选择一件礼物');
      return;
    }
    if (currentDiamonds < giftObj.price) {
      toast.error(`星钻余额不足（需要 ${giftObj.price} 钻）`);
      return;
    }

    try {
      setSending(true);
      await shopApi.gift({
        toPersonaId: targetObj.persona._id,
        itemId: giftObj._id,
        quantity: 1,
        message: message.trim() || `在语音房为你送上「${giftObj.name}」`,
        fromPersonaId: senderPersonaId,
      });
      await onGiftSent({
        targetPersona: targetObj.persona,
        gift: giftObj,
        message: message.trim(),
      });
      setMessage('');
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '送出礼物失败');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      data-unified-ui="true"
      className="fixed inset-0 z-[8700] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/50 backdrop-blur-sm animate-fade-in"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-700 shadow-2xl overflow-hidden safe-bottom">
        {/* 顶栏 */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-sky-50/60 dark:bg-slate-800/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-sm">
              <Gift className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">打赏礼物</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                当前星钻：{currentDiamonds} 💎
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[70dvh] overflow-y-auto">
          {/* 选择麦上接收者 */}
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              选择接收嘉宾
            </p>
            {targets.length === 0 ? (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 text-center">
                麦位上暂无在线嘉宾
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {targets.map((t) => {
                  const active = targetObj?.persona._id === t.persona._id;
                  return (
                    <button
                      key={t.persona._id}
                      type="button"
                      onClick={() => setSelectedTargetId(t.persona._id)}
                      className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-400 dark:border-sky-500 text-sky-700 dark:text-sky-200'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <AvatarFrame
                        avatarUrl={t.persona.avatar || ''}
                        frameName={t.persona.avatarFrame || null}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate max-w-[90px]">
                          {t.persona.displayName || t.persona.name}
                        </p>
                        <p className="text-[10px] text-slate-400">{t.seatLabel}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 礼物列表 */}
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              选择礼物道具
            </p>
            {loading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                <span>正在加载商城礼盒...</span>
              </div>
            ) : gifts.length === 0 ? (
              <div className="py-6 text-center rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-500">
                商城暂无可赠送的礼物道具
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                {gifts.map((item) => {
                  const selected = selectedGiftId === item._id;
                  return (
                    <button
                      key={item._id}
                      type="button"
                      onClick={() => setSelectedGiftId(item._id)}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 transition cursor-pointer ${
                        selected
                          ? 'bg-amber-50/90 dark:bg-amber-900/25 border-amber-400 dark:border-amber-500 shadow-sm'
                          : 'bg-slate-50/70 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                      }`}
                    >
                      {item.image && /^https?:\/\//i.test(item.image) ? (
                        <img
                          src={item.image}
                          alt={item.name}
                          className="w-10 h-10 object-contain rounded-lg"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center text-lg">
                          🎁
                        </div>
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate w-full text-center">
                        {item.name}
                      </span>
                      <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        {item.price} 💎
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 寄语 */}
          <div>
            <input
              type="text"
              maxLength={60}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="写一句附言祝福（选填）..."
              className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {/* 底部操作 */}
        <div className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/60 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={sending || !targetObj || !giftObj}
            onClick={handleSend}
            className="min-h-[44px] sm:min-h-[38px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{sending ? '送出中...' : '确认赠送'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default VoiceGiftModal;
