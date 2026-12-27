// client/src/components/onboarding/OnboardingRoom.tsx
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { Crown } from 'lucide-react';
import { roomApi } from '../../services/api';
import { useAppData } from '../../contexts/appDataContextShared';
import {
  filterEligibleRoomOwnerPersonas,
  pickDefaultRoomOwnerPersonaId,
} from '../../utils/personaIdentityHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';

interface OnboardingRoomProps {
  onComplete: () => void;
}

const OnboardingRoom: React.FC<OnboardingRoomProps> = ({ onComplete }) => {
  const navigate = useNavigate();
  const { personas, currentPersona, refreshRooms } = useAppData();
  const eligiblePersonas = useMemo(
    () => filterEligibleRoomOwnerPersonas(personas),
    [personas]
  );
  const [selectedOwnerPersonaId, setSelectedOwnerPersonaId] = useState<string>('');
  const ownerPersonaId = useMemo(
    () =>
      selectedOwnerPersonaId && eligiblePersonas.some((p) => p._id === selectedOwnerPersonaId)
        ? selectedOwnerPersonaId
        : pickDefaultRoomOwnerPersonaId(eligiblePersonas, currentPersona?._id),
    [selectedOwnerPersonaId, eligiblePersonas, currentPersona?._id]
  );
  const [loading, setLoading] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');

  // 创建群聊（强制绑定群主角色，绝不使用账号名）
  const handleCreateRoom = async () => {
    if (!roomName.trim()) {
      toast.error('请填写群聊名称');
      return;
    }
    if (!ownerPersonaId) {
      toast.error('请先创建并选择已审核的扮演角色作为群主');
      return;
    }

    setLoading(true);
    try {
      await roomApi.createRoom(roomName.trim(), roomDesc.trim(), '', {
        ownerPersonaId,
      });
      await refreshRooms().catch(() => {});
      toast.success('群聊创建成功！');
      onComplete();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '创建群聊失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md"
      >
        <div className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 overflow-hidden">
          <div className="bg-gradient-to-r from-purple-500 to-pink-500 px-6 py-4">
            <h1 className="text-xl font-bold text-white text-center">
              💬 创建或加入群聊
            </h1>
            <p className="text-white/80 text-sm text-center mt-1">
              和其他角色一起互动吧！
            </p>
          </div>

          <div className="p-6">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-white mb-1.5 flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-amber-300" />
                  <span>选择群主角色 <span className="text-red-300">*</span></span>
                </label>
                {eligiblePersonas.length === 0 ? (
                  <div className="p-3 rounded-xl bg-white/15 border border-white/20 text-xs text-white/90 space-y-2">
                    <p>暂无已通过审核的扮演角色，需先创建或激活角色后方可担任群主。</p>
                    <button
                      type="button"
                      onClick={() => navigate('/persona/create')}
                      className="px-3 py-1.5 rounded-lg bg-white/25 hover:bg-white/35 text-white font-semibold transition"
                    >
                      前往创建角色
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {eligiblePersonas.map((p) => {
                      const active = ownerPersonaId === p._id;
                      const label = p.displayName || p.name;
                      return (
                        <button
                          key={p._id}
                          type="button"
                          onClick={() => setSelectedOwnerPersonaId(p._id)}
                          className={`p-2 rounded-xl border text-left flex items-center gap-2 transition ${
                            active
                              ? 'bg-white/25 border-white text-white'
                              : 'bg-white/10 border-white/20 text-white/80 hover:bg-white/15'
                          }`}
                        >
                          <img
                            src={p.avatar || DEFAULT_AVATAR_URL}
                            alt={label}
                            className="w-7 h-7 rounded-full object-cover shrink-0"
                          />
                          <span className="text-xs font-medium truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-white mb-1">
                  群聊名称 <span className="text-red-300">*</span>
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="例如：奇幻冒险公会"
                  className="w-full px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white/50 transition"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-white mb-1">
                  群聊简介
                </label>
                <textarea
                  value={roomDesc}
                  onChange={(e) => setRoomDesc(e.target.value)}
                  placeholder="简单介绍一下这个群聊..."
                  rows={2}
                  className="w-full px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-white/50 transition resize-none"
                />
              </div>

              <button
                onClick={handleCreateRoom}
                disabled={loading || !roomName.trim() || !ownerPersonaId}
                className="w-full py-3 bg-gradient-to-r from-purple-500 to-pink-500 text-white font-semibold rounded-xl hover:from-purple-600 hover:to-pink-600 transition disabled:opacity-50 shadow-lg"
              >
                {loading ? '创建中...' : '✨ 创建群聊'}
              </button>

              <button
                onClick={onComplete}
                className="w-full py-2 text-white/50 text-sm hover:text-white/70 transition"
              >
                跳过，进入主页
              </button>
            </div>
          </div>

          <div className="bg-white/5 px-6 py-3">
            <p className="text-white/60 text-xs text-center">
              💡 提示：稍后也可以在聊天页面搜索或加入更多群聊
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default OnboardingRoom;