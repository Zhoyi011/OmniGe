import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { personaApi } from '../../services/api';
import toast from 'react-hot-toast';

interface Guardian {
  userId?: { _id: string; username?: string; avatar?: string };
  personaId?: string | { _id: string; name?: string; displayName?: string; avatar?: string };
  name?: string;
  avatar?: string;
  amount?: number;
  totalAmount?: number;
  createdAt?: string;
  lastGiftAt?: string;
}

interface Props {
  personaId: string;
  guardians: Guardian[];
  totalAmount: number;
  isOwner: boolean;
  onUpdate: () => void;
}

const PersonaGuardianList: React.FC<Props> = ({ personaId, guardians, totalAmount, isOwner, onUpdate }) => {
  const [donateAmount, setDonateAmount] = useState(100);
  const [donating, setDonating] = useState(false);
  const navigate = useNavigate();

  const handleDonate = async () => {
    if (!isOwner) {
      setDonating(true);
      try {
        await personaApi.addGuardian(personaId, donateAmount);
        toast.success(`成功守护！捐赠 ${donateAmount} 金币`);
        onUpdate();
      } catch {
        toast.error('守护失败');
      } finally {
        setDonating(false);
      }
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
      <div className="flex justify-between items-center mb-4">
        <div>
          <h3 className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
            <span>🛡️</span> 守护榜
          </h3>
          {totalAmount > 0 && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">总守护值: {totalAmount}</p>
          )}
        </div>
        {!isOwner && (
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={donateAmount}
              onChange={(e) => setDonateAmount(Number(e.target.value))}
              min={10}
              step={10}
              className="w-24 px-2 py-1.5 border dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={handleDonate}
              disabled={donating}
              className="bg-gradient-to-r from-yellow-500 to-amber-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:from-yellow-600 hover:to-amber-700 transition disabled:opacity-50 shadow-md"
            >
              {donating ? '守护中...' : '守护 ✨'}
            </button>
          </div>
        )}
      </div>

      {guardians.length === 0 ? (
        <div className="text-center py-12 text-gray-400 dark:text-gray-500">
          {isOwner ? '还没有人守护这个角色' : '成为第一个守护者吧 ✨'}
        </div>
      ) : (
        <div className="space-y-3">
          {guardians.slice(0, 10).map((guardian, index) => {
            const pObj = typeof guardian.personaId === 'object' && guardian.personaId ? guardian.personaId : null;
            const targetPersonaId =
              pObj?._id ||
              (typeof guardian.personaId === 'string' && !guardian.personaId.startsWith('anon-')
                ? guardian.personaId
                : '');
            const displayName =
              guardian.name || pObj?.displayName || pObj?.name || '神秘守护者';
            const avatarUrl = guardian.avatar || pObj?.avatar || '';
            const amount = guardian.totalAmount ?? guardian.amount ?? 0;
            const dateStr = guardian.lastGiftAt || guardian.createdAt || new Date().toISOString();

            return (
              <motion.div
                key={targetPersonaId || guardian.userId?._id || `guardian-${index}`}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }}
                className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl hover:shadow-sm transition"
              >
                <div
                  className={`w-8 text-center font-bold ${
                    index === 0 ? 'text-yellow-500' : index === 1 ? 'text-gray-400' : index === 2 ? 'text-amber-600' : 'text-gray-400'
                  }`}
                >
                  #{index + 1}
                </div>
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    onClick={() => targetPersonaId && navigate(`/persona/${targetPersonaId}`)}
                    className={`w-10 h-10 rounded-full object-cover shadow-md ${targetPersonaId ? 'cursor-pointer hover:scale-105 transition' : ''}`}
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div
                    onClick={() => targetPersonaId && navigate(`/persona/${targetPersonaId}`)}
                    className={`w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-bold shadow-md ${targetPersonaId ? 'cursor-pointer hover:scale-105 transition' : ''}`}
                  >
                    {displayName.charAt(0).toUpperCase() || '?'}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">
                    {displayName}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">
                    {new Date(dateStr).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-yellow-600 dark:text-yellow-400">{amount}</p>
                  <p className="text-xs text-gray-400">金币</p>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PersonaGuardianList;