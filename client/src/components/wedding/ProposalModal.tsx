// client/src/components/wedding/ProposalModal.tsx
import React, { useState, useEffect } from 'react';
import { Heart, Sparkles, X, Send, UserCheck } from 'lucide-react';
import { request } from '../../services/api';
import { weddingApi } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  ringItem?: {
    _id?: string;
    itemName?: string;
    name?: string;
    itemImage?: string;
    image?: string;
  } | null;
  targetPersona?: {
    _id: string;
    name?: string;
    displayName?: string;
    avatar?: string;
  } | null;
  onSuccess?: () => void;
}

export const ProposalModal: React.FC<Props> = ({
  isOpen,
  onClose,
  ringItem,
  targetPersona: initialTarget,
  onSuccess
}) => {
  const [friends, setFriends] = useState<any[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string>(initialTarget?._id || '');
  const [proposalMsg, setProposalMsg] = useState('从今往后，愿与你共赴星海，执子之手，与子偕老。');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (initialTarget?._id) {
        setSelectedTargetId(initialTarget._id);
      }
      loadFriendsAndPersonas();
    }
  }, [isOpen, initialTarget]);

  const loadFriendsAndPersonas = async () => {
    try {
      const res = await request<any[]>('/persona/my');
      // Fetch friends or related personas
      const friendList = await request<any>('/friend/list', { silent: true } as any);
      let list: any[] = [];
      if (Array.isArray(friendList)) {
        list = friendList;
      } else if (friendList && Array.isArray(friendList.friends)) {
        list = friendList.friends;
      } else if (Array.isArray(res)) {
        list = res;
      }
      setFriends(list);
      if (!selectedTargetId && list.length > 0) {
        setSelectedTargetId(list[0]._id || list[0].id || '');
      }
    } catch (error) {
      console.warn('加载好友列表失败:', error);
    }
  };

  if (!isOpen) return null;

  const ringName = ringItem?.itemName || ringItem?.name || '草莓藤蔓戒指';
  const ringImg = ringItem?.itemImage || ringItem?.image || 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=200&q=80';

  const handleConfirmProposal = async () => {
    setIsSubmitting(true);
    try {
      let targetId = selectedTargetId || initialTarget?._id;
      if (!targetId && friends.length > 0) {
        targetId = friends[0]._id || friends[0].id;
      }

      // Add CP relationship via persona relationship API or wedding API
      if (targetId) {
        await request<any>(`/persona/${targetId}/relationship`, {
          method: 'POST',
          body: {
            type: 'cp',
            relationshipName: '情侣 CP',
            customNote: proposalMsg
          },
          silent: true
        } as any);
      }

      // Create wedding / Couple Space entry
      const res = await weddingApi.createWedding({
        title: `【万物为证】浪漫 CP 情侣小窝`,
        weddingTitle: `【万物为证】浪漫 CP 情侣小窝`,
        vows: proposalMsg,
        ringType: ringName,
        brideId: targetId || undefined
      });

      if (res.success || res.wedding) {
        toast.success(`💍 求婚成功！与对方成功结为 CP，情侣小窝已开启！`);
        if (onSuccess) onSuccess();
        onClose();
      } else {
        toast.error(res.message || '求婚创建失败');
      }
    } catch (err: any) {
      toast.error(err?.message || '求婚请求失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn">
      <div className="w-full max-w-md bg-slate-900 border border-pink-500/50 rounded-3xl p-6 shadow-2xl relative text-white space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-pink-500/30">
          <div className="flex items-center gap-2">
            <Heart className="w-5 h-5 text-pink-500 fill-pink-500 animate-pulse" />
            <h3 className="text-base font-bold text-pink-200">使用戒指求婚 · 绑定 CP</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-full text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Ring Preview */}
        <div className="bg-slate-800/80 border border-pink-500/30 rounded-2xl p-4 flex items-center gap-4">
          <img src={ringImg} alt={ringName} className="w-16 h-16 object-cover rounded-2xl border border-pink-400/50 shadow-lg" />
          <div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 font-bold border border-pink-500/30">
              定情信物
            </span>
            <h4 className="text-sm font-bold text-pink-100 mt-1">{ringName}</h4>
            <p className="text-[11px] text-slate-400">使用该戒指作为信物向对方求婚绑定 CP</p>
          </div>
        </div>

        {/* Select Target */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-pink-300 flex items-center gap-1">
            <UserCheck className="w-4 h-4" /> 选择求婚对象
          </label>
          {initialTarget ? (
            <div className="bg-slate-800/80 p-3 rounded-xl border border-pink-500/30 flex items-center gap-3">
              <img src={initialTarget.avatar || 'https://api.dicebear.com/7.x/adventurer/svg?seed=Target'} alt="" className="w-9 h-9 rounded-full object-cover border border-pink-400" />
              <div>
                <div className="text-xs font-bold text-pink-100">{initialTarget.displayName || initialTarget.name || '目标好友'}</div>
                <div className="text-[10px] text-slate-400">将向该位阁友发起真爱求婚</div>
              </div>
            </div>
          ) : friends.length > 0 ? (
            <select
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-xs focus:outline-none focus:border-pink-500"
            >
              {friends.map((f) => (
                <option key={f._id || f.id} value={f._id || f.id}>
                  {f.displayName || f.name || f.username || '好友'}
                </option>
              ))}
            </select>
          ) : (
            <div className="p-3 bg-slate-800/50 rounded-xl text-xs text-slate-400 text-center">
              暂无已选择对象，求婚成功后将自动开启情侣空间！
            </div>
          )}
        </div>

        {/* Proposal Vow Message */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-pink-300">求婚誓言宣言</label>
          <textarea
            rows={3}
            value={proposalMsg}
            onChange={(e) => setProposalMsg(e.target.value)}
            className="w-full p-3 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-xs focus:outline-none focus:border-pink-500 leading-relaxed resize-none"
            placeholder="撰写求婚真心话..."
          />
        </div>

        {/* Confirm Button */}
        <div className="pt-2">
          <button
            onClick={handleConfirmProposal}
            disabled={isSubmitting}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 text-white font-extrabold text-xs shadow-lg shadow-pink-500/30 hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {isSubmitting ? '发起求婚中...' : '💍 确认向对方求婚 (解锁 CP 小窝)'}
          </button>
        </div>
      </div>
    </div>
  );
};
