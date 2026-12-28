// client/src/components/persona/PersonaCosmeticModal.tsx
// 角色维度头像框快速切换弹窗（单选互斥、不可叠加，支持一键卸下恢复默认无框）

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import type { PersonaCosmeticUnlock } from '../../types/cosmetics';
import { COSMETIC_CATEGORY_LABELS, COSMETIC_RARITY_LABELS } from '../../types/cosmetics';
import { cosmeticsApi } from '../../services/cosmeticsApi';
import { getCosmeticAssetUrl } from '../../utils/cosmeticHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { useI18n } from '../../i18n/i18nContextShared';
import AvatarFrame from '../common/AvatarFrame';

interface PersonaCosmeticModalProps {
  isOpen: boolean;
  persona: Persona | null;
  onClose: () => void;
  onUpdated?: (nextFrameUrl: string | null) => void;
}

export const PersonaCosmeticModal: React.FC<PersonaCosmeticModalProps> = ({
  isOpen,
  persona,
  onClose,
  onUpdated,
}) => {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unlocks, setUnlocks] = useState<PersonaCosmeticUnlock[]>([]);
  const [equippedCosmeticId, setEquippedCosmeticId] = useState<string | null>(null);

  const personaId = persona?._id ?? null;

  const loadData = useCallback(async () => {
    if (!personaId) return;
    setLoading(true);
    try {
      const res = await cosmeticsApi.getPersonaCosmetics(personaId);
      const frameUnlocks = res.unlocks.filter(
        (u) => u.slot === 'frame' && u.cosmetic && u.cosmetic.isActive
      );
      setUnlocks(frameUnlocks);
      setEquippedCosmeticId(res.equippedBySlot.frame?.cosmeticId || null);
    } catch {
      toast.error(t('cosmetics.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [personaId, t]);

  useEffect(() => {
    if (!isOpen || !personaId) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [isOpen, loadData, personaId]);

  if (!isOpen || !persona) return null;

  const currentFrameRef =
    persona.equipped?.avatarFrameId ||
    persona.avatarFrame ||
    persona.equipped?.avatarFrame ||
    null;

  const handleEquip = async (cosmeticId: string | null, imageUrl: string | null) => {
    if (busyId) return;
    setBusyId(cosmeticId || '__unequip__');
    try {
      await cosmeticsApi.equipForPersona(persona._id, 'frame', cosmeticId);
      setEquippedCosmeticId(cosmeticId);
      toast.success(cosmeticId ? t('cosmetics.equipSuccess') : t('cosmetics.unequipSuccess'));
      onUpdated?.(imageUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('cosmetics.equipFailed'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10000] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[85dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
              <span className="truncate">
                {persona.displayName || persona.name} · {t('cosmetics.avatarFramesTitle')}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('cosmetics.personaScopeHint')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {/* 默认无框选项 */}
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void handleEquip(null, null)}
                  className={`p-3 rounded-2xl border flex flex-col items-center gap-2 transition cursor-pointer ${
                    !equippedCosmeticId && !currentFrameRef
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-400 text-sky-700 dark:text-sky-300'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-300'
                  }`}
                >
                  <AvatarFrame
                    avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
                    frameName={null}
                    pixelSize={56}
                    alt={t('cosmetics.defaultNoFrame')}
                  />
                  <span className="text-xs font-semibold truncate w-full text-center">
                    {t('cosmetics.defaultNoFrame')}
                  </span>
                  {busyId === '__unequip__' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                  ) : !equippedCosmeticId && !currentFrameRef ? (
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 inline-flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> {t('cosmetics.wearing')}
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400">{t('cosmetics.unequip')}</span>
                  )}
                </button>

                {unlocks.map((unlock) => {
                  const c = unlock.cosmetic;
                  if (!c) return null;
                  const isWearing = equippedCosmeticId === c.id;
                  return (
                    <button
                      key={unlock.id}
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleEquip(c.id, c.imageUrl)}
                      className={`p-3 rounded-2xl border flex flex-col items-center gap-2 transition cursor-pointer ${
                        isWearing
                          ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-400 text-sky-700 dark:text-sky-300 shadow-sm'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-300'
                      }`}
                    >
                      <AvatarFrame
                        avatarUrl={persona.avatar || DEFAULT_AVATAR_URL}
                        frameName={getCosmeticAssetUrl(c.imageUrl, 'md', c.assetVersion)}
                        calibrationOverride={c.calibration}
                        pixelSize={56}
                        alt={c.name}
                      />
                      <span className="text-xs font-semibold truncate w-full text-center">
                        {c.name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {COSMETIC_CATEGORY_LABELS[c.category]} · {COSMETIC_RARITY_LABELS[c.rarity]}
                      </span>
                      {busyId === c.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                      ) : isWearing ? (
                        <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 inline-flex items-center gap-0.5">
                          <Check className="w-3 h-3" /> {t('cosmetics.wearing')}
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-500">
                          {t('cosmetics.switchEquip')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {unlocks.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t('cosmetics.emptyUnlocked')}
                </div>
              )}

              {(equippedCosmeticId || currentFrameRef) && (
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void handleEquip(null, null)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {t('cosmetics.unequipFrameBtn')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default PersonaCosmeticModal;
