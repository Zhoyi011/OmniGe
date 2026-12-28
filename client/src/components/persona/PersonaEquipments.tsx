import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Loader2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import type { PersonaCosmeticUnlock } from '../../types/cosmetics';
import { COSMETIC_CATEGORY_LABELS } from '../../types/cosmetics';
import { cosmeticsApi } from '../../services/cosmeticsApi';
import { shopApi } from '../../services/shopApi';
import { getCosmeticAssetUrl } from '../../utils/cosmeticHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { useI18n } from '../../i18n/i18nContextShared';
import AvatarFrame from '../common/AvatarFrame';

interface Props {
  persona: Persona;
  isOwner: boolean;
  onUpdate?: () => void;
}

interface EquippedItemDisplay {
  name?: string;
  title?: string;
  image?: string;
  iconUrl?: string;
  url?: string;
}

export const PersonaEquipments: React.FC<Props> = ({ persona, isOwner, onUpdate }) => {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [equippedDict, setEquippedDict] = useState<Record<string, EquippedItemDisplay>>({});
  const [unlockedFrames, setUnlockedFrames] = useState<PersonaCosmeticUnlock[]>([]);
  const [equippedFrameId, setEquippedFrameId] = useState<string | null>(
    persona.equipped?.avatarFrameId || null
  );
  const [switchingFrameId, setSwitchingFrameId] = useState<string | null>(null);
  const [framesLoading, setFramesLoading] = useState(false);

  const loadCosmetics = useCallback(async () => {
    if (!persona._id) return;
    setFramesLoading(true);
    try {
      const res = await cosmeticsApi.getPersonaCosmetics(persona._id);
      const activeFrames = res.unlocks.filter(
        (u) => u.slot === 'frame' && u.cosmetic && u.cosmetic.isActive
      );
      setUnlockedFrames(activeFrames);
      setEquippedFrameId(res.equippedBySlot.frame?.cosmeticId || null);
    } catch {
      // 装扮表未就绪时静默兼容旧版 equipped 数据
    } finally {
      setFramesLoading(false);
    }
  }, [persona._id]);

  useEffect(() => {
    let isMounted = true;
    void Promise.resolve().then(() => {
      if (isMounted) void loadCosmetics();
    });
    if (isOwner) {
      shopApi
        .getMyEquipped()
        .then((res) => {
          if (isMounted && res) {
            setEquippedDict(res);
          }
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [isOwner, loadCosmetics, persona._id]);

  const handleEquipFrame = async (cosmeticId: string | null) => {
    if (!isOwner || switchingFrameId) return;
    setSwitchingFrameId(cosmeticId || '__unequip__');
    try {
      await cosmeticsApi.equipForPersona(persona._id, 'frame', cosmeticId);
      setEquippedFrameId(cosmeticId);
      toast.success(cosmeticId ? t('cosmetics.equipSuccess') : t('cosmetics.unequipSuccess'));
      onUpdate?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('cosmetics.equipFailed'));
    } finally {
      setSwitchingFrameId(null);
    }
  };

  const slots = [
    {
      key: 'avatarFrame',
      type: 'avatarFrame',
      label: '头像框',
      defaultIcon: '🖼️',
      colorBg: 'from-sky-500/10 to-cyan-500/10 border-sky-500/25',
      badgeColor: 'text-sky-600 dark:text-sky-300 bg-sky-500/10',
    },
    {
      key: 'ring',
      type: 'ring',
      label: '戒指（预留）',
      defaultIcon: '💍',
      colorBg: 'from-pink-500/10 to-rose-500/10 border-pink-500/20',
      badgeColor: 'text-pink-500 bg-pink-500/10',
    },
    {
      key: 'relationshipCard',
      type: 'relationshipCard',
      label: '关系卡',
      defaultIcon: '💌',
      colorBg: 'from-purple-500/10 to-fuchsia-500/10 border-purple-500/20',
      badgeColor: 'text-purple-500 bg-purple-500/10',
    },
  ];

  const getItemData = (slotKey: string): EquippedItemDisplay | null => {
    // 1. 角色独立装扮表优先
    if (slotKey === 'avatarFrame' && equippedFrameId) {
      const matched = unlockedFrames.find((u) => u.cosmeticId === equippedFrameId)?.cosmetic;
      if (matched && matched.isActive) {
        return {
          name: matched.name,
          image: getCosmeticAssetUrl(matched.imageUrl, 'md', matched.assetVersion),
        };
      }
    }
    // 2. 兼容旧版 persona.equipped 结构
    const pEquipped = persona.equipped?.[slotKey as keyof typeof persona.equipped];
    if (pEquipped) {
      if (typeof pEquipped === 'object') return pEquipped;
      if (typeof pEquipped === 'string') {
        const isUrl =
          pEquipped.includes('/') ||
          pEquipped.includes('http') ||
          pEquipped.endsWith('.png') ||
          pEquipped.endsWith('.svg');
        if (isUrl) {
          const nameFallback =
            slotKey === 'avatarFrame'
              ? '精选头像框'
              : slotKey === 'ring'
              ? '预留戒指槽位'
              : '心动契约卡';
          return { image: pEquipped, name: nameFallback };
        }
        return { name: pEquipped };
      }
    }
    // 3. 兼容直接属性与背包字典
    if (slotKey === 'avatarFrame' && persona.avatarFrame) {
      const isUrl = persona.avatarFrame.includes('/') || persona.avatarFrame.includes('http');
      return {
        image: isUrl ? persona.avatarFrame : undefined,
        name: isUrl ? '当前头像框' : persona.avatarFrame,
      };
    }
    if (equippedDict[slotKey]) {
      return equippedDict[slotKey];
    }
    return null;
  };

  return (
    <div className="bg-white/85 dark:bg-slate-800/85 backdrop-blur-md rounded-2xl shadow-lg border border-slate-100 dark:border-slate-700/60 p-5 space-y-5">
      <div className="flex justify-between items-center gap-2">
        <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-500" />
          <span>当前装扮</span>
        </h3>
        {isOwner && (
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition flex items-center gap-1 bg-sky-50 dark:bg-sky-950/40 px-3 py-1.5 rounded-full border border-sky-200/60 dark:border-sky-800/50 cursor-pointer"
          >
            <span>前往奇妙商城</span>
            <span>&rarr;</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {slots.map((slot) => {
          const item = getItemData(slot.key);
          const isEquipped = Boolean(item);
          const itemName =
            item?.name ||
            item?.title ||
            (slot.key === 'avatarFrame'
              ? '精美头像框'
              : slot.key === 'ring'
              ? '戒指槽位'
              : '关系卡');
          const itemImage = item?.image || item?.iconUrl || item?.url;

          return (
            <div key={slot.key} className="flex flex-col items-center text-center">
              {isEquipped ? (
                <div
                  className={`w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br ${slot.colorBg} rounded-2xl border flex items-center justify-center p-2 mb-2 shadow-md relative transition-transform hover:scale-105`}
                >
                  {slot.key === 'avatarFrame' ? (
                    <AvatarFrame
                      avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
                      frameName={equippedFrameId || itemImage || null}
                      pixelSize={52}
                      alt={itemName}
                    />
                  ) : itemImage ? (
                    <img
                      src={itemImage}
                      alt={itemName}
                      className="w-12 h-12 sm:w-14 sm:h-14 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <span className="text-3xl sm:text-4xl">{slot.defaultIcon}</span>
                  )}
                  <div className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-slate-800" />
                </div>
              ) : (
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-slate-50/70 dark:bg-slate-800/30 border-2 border-dashed border-slate-200 dark:border-slate-700/80 rounded-2xl flex flex-col items-center justify-center mb-2 text-slate-400/70">
                  <span className="text-2xl opacity-50">{slot.defaultIcon}</span>
                </div>
              )}

              <p
                className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate max-w-[100px] sm:max-w-[120px] mb-0.5"
                title={isEquipped ? itemName : slot.label}
              >
                {isEquipped ? itemName : slot.label}
              </p>

              {isEquipped ? (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${slot.badgeColor}`}>
                  ✓ 已佩戴
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                  未装备
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* 仅角色拥有者展示：本角色永久解锁头像框一键切换/卸下 */}
      {isOwner && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-700/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {t('cosmetics.unlockedSectionTitle')}（{unlockedFrames.length}）
            </span>
            {(equippedFrameId || persona.avatarFrame || persona.equipped?.avatarFrame) && (
              <button
                type="button"
                disabled={Boolean(switchingFrameId)}
                onClick={() => void handleEquipFrame(null)}
                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
              >
                {t('cosmetics.unequip')}
              </button>
            )}
          </div>

          {framesLoading ? (
            <div className="py-4 flex items-center justify-center text-xs text-slate-400 gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
              <span>{t('common.loading')}</span>
            </div>
          ) : unlockedFrames.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500">
              {t('cosmetics.emptyUnlocked')}
            </p>
          ) : (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-thin">
              {unlockedFrames.map((unlock) => {
                const c = unlock.cosmetic;
                if (!c) return null;
                const isWearing = equippedFrameId === c.id;
                return (
                  <button
                    key={unlock.id}
                    type="button"
                    disabled={Boolean(switchingFrameId)}
                    onClick={() => void handleEquipFrame(isWearing ? null : c.id)}
                    className={`shrink-0 w-24 p-2.5 rounded-2xl border flex flex-col items-center gap-1.5 transition cursor-pointer ${
                      isWearing
                        ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-400 text-sky-700 dark:text-sky-300'
                        : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-300'
                    }`}
                  >
                    <AvatarFrame
                      avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
                      frameName={getCosmeticAssetUrl(c.imageUrl, 'sm', c.assetVersion)}
                      calibrationOverride={c.calibration}
                      pixelSize={44}
                      alt={c.name}
                    />
                    <span className="text-[11px] font-semibold truncate w-full text-center">
                      {c.name}
                    </span>
                    <span className="text-[10px] text-slate-400 inline-flex items-center gap-0.5">
                      {switchingFrameId === c.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : isWearing ? (
                        <>
                          <Check className="w-3 h-3 text-sky-500" /> {t('cosmetics.wearing')}
                        </>
                      ) : (
                        COSMETIC_CATEGORY_LABELS[c.category]
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PersonaEquipments;
