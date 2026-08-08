import React, { useState, useEffect } from 'react';
import type { Persona } from '../../services/api';
import { shopApi } from '../../services/shopApi';
import { useNavigate } from 'react-router-dom';

interface Props {
  persona: Persona;
  isOwner: boolean;
  onUpdate?: () => void;
}

export const PersonaEquipments: React.FC<Props> = ({ persona, isOwner, onUpdate }) => {
  const navigate = useNavigate();
  const [equippedDict, setEquippedDict] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let isMounted = true;
    if (isOwner) {
      setLoading(true);
      shopApi.getMyEquipped()
        .then((res) => {
          if (isMounted && res) {
            setEquippedDict(res);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (isMounted) setLoading(false);
        });
    }
    return () => { isMounted = false; };
  }, [isOwner, persona._id]);

  const slots = [
    {
      key: 'avatarFrame',
      type: 'avatarFrame',
      label: '头像框',
      defaultIcon: '🖼️',
      colorBg: 'from-blue-500/10 to-indigo-500/10 border-blue-500/20',
      badgeColor: 'text-blue-500 bg-blue-500/10'
    },
    {
      key: 'ring',
      type: 'ring',
      label: '戒指',
      defaultIcon: '💍',
      colorBg: 'from-pink-500/10 to-rose-500/10 border-pink-500/20',
      badgeColor: 'text-pink-500 bg-pink-500/10'
    },
    {
      key: 'relationshipCard',
      type: 'relationshipCard',
      label: '关系卡',
      defaultIcon: '💌',
      colorBg: 'from-purple-500/10 to-fuchsia-500/10 border-purple-500/20',
      badgeColor: 'text-purple-500 bg-purple-500/10'
    }
  ];

  const getItemData = (slotKey: string) => {
    // 1. 优先使用 API 拿到的字典数据
    if (equippedDict[slotKey]) {
      return equippedDict[slotKey];
    }
    // 2. 检查 persona 自身的 equipped 结构
    const pEquipped = persona.equipped?.[slotKey as keyof typeof persona.equipped];
    if (pEquipped) {
      if (typeof pEquipped === 'object') return pEquipped;
      if (typeof pEquipped === 'string') {
        const isUrl = pEquipped.includes('/') || pEquipped.includes('http') || pEquipped.endsWith('.png') || pEquipped.endsWith('.svg');
        if (isUrl) {
          const nameFallback = slotKey === 'avatarFrame' ? '精选动态头像框' : slotKey === 'ring' ? '星海永恒钻戒' : '心动浪漫契约卡';
          return { image: pEquipped, name: nameFallback };
        }
        return { name: pEquipped };
      }
    }

    // 3. 检查直接属性
    if (slotKey === 'avatarFrame' && persona.avatarFrame) {
      const isUrl = persona.avatarFrame.includes('/') || persona.avatarFrame.includes('http');
      return { image: isUrl ? persona.avatarFrame : undefined, name: isUrl ? '猫咪专属头像框' : persona.avatarFrame };
    }

    return null;
  };

  return (
    <div className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-md rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700/60 p-5">
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2">
          <span className="text-xl">🎒</span>
          <span>当前装备</span>
        </h3>
        {isOwner && (
          <button 
            onClick={() => navigate('/shop')}
            className="text-xs font-semibold text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 transition flex items-center gap-1 bg-purple-50 dark:bg-purple-950/40 px-3 py-1.5 rounded-full border border-purple-200/50 dark:border-purple-800/50"
          >
            <span>前往奇妙商城</span>
            <span>&rarr;</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {slots.map(slot => {
          const item = getItemData(slot.key);
          const isEquipped = Boolean(item);
          const itemName = item?.name || item?.title || (slot.key === 'avatarFrame' ? '精美头像框' : slot.key === 'ring' ? '闪耀钻戒' : '真爱契约卡');
          const itemImage = item?.image || item?.iconUrl || item?.url;

          return (
            <div key={slot.key} className="flex flex-col items-center text-center">
              {isEquipped ? (
                <div className={`w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br ${slot.colorBg} rounded-2xl border flex items-center justify-center p-2 mb-2 shadow-md relative transition-transform hover:scale-105`}>
                  {itemImage ? (
                    <img 
                      src={itemImage} 
                      alt={itemName} 
                      className="w-12 h-12 sm:w-14 sm:h-14 object-contain filter drop-shadow-md"
                      onError={(e) => {
                        // 报错回退至 Emoji 图标
                        e.currentTarget.style.display = 'none';
                        const parent = e.currentTarget.parentElement;
                        if (parent) {
                          const span = document.createElement('span');
                          span.className = 'text-3xl';
                          span.innerText = slot.defaultIcon;
                          parent.appendChild(span);
                        }
                      }}
                    />
                  ) : (
                    <span className="text-3xl sm:text-4xl filter drop-shadow">{slot.defaultIcon}</span>
                  )}
                  <div className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-gray-800 animate-pulse" />
                </div>
              ) : (
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gray-50/50 dark:bg-gray-800/20 border-2 border-dashed border-gray-200 dark:border-gray-700/80 rounded-2xl flex flex-col items-center justify-center mb-2 text-gray-400/60 dark:text-gray-500/60">
                  <span className="text-2xl opacity-40">{slot.defaultIcon}</span>
                </div>
              )}

              {/* 道具真实名称 */}
              <p className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate max-w-[100px] sm:max-w-[120px] mb-0.5" title={isEquipped ? itemName : slot.label}>
                {isEquipped ? itemName : slot.label}
              </p>

              {/* 佩戴状态 */}
              {isEquipped ? (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${slot.badgeColor}`}>
                  ✓ 已佩戴
                </span>
              ) : (
                <span className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">
                  未装备
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PersonaEquipments;
