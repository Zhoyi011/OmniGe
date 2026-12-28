import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import toast from 'react-hot-toast';
import { personaApi, shopApi, type Persona } from '../../services/api';
import { cosmeticsApi, formatCosmeticsError } from '../../services/cosmeticsApi';
import type { CosmeticItem, UserCosmeticItem } from '../../types/cosmetics';
import { getCosmeticAssetUrl } from '../../utils/cosmeticHelpers';
import {
  normalizeInventoryItemType,
  normalizeInventoryRarity,
  extractFrameNameFromUrl,
  filterInventoryItems,
  countInventoryByTab,
  resolveInventoryPrimaryAction,
  formatInventoryTimestamp,
  resolvePersonaCategoryLabel,
  type InventoryTab,
  type InventoryRarity,
} from '../../utils/inventoryHelpers';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  Award,
  Backpack,
  Check,
  Clock,
  Diamond,
  Gift,
  Heart,
  Loader2,
  Mail,
  Package,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import { GiftModal } from '../gift/GiftModal';
import { InventoryGridSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';

interface ShopItemDetails {
  _id: string;
  name: string;
  type: 'avatarFrame' | 'relationshipCard' | 'badge' | (string & {});
  price: number;
  currency: 'diamonds' | 'coins';
  rarity: InventoryRarity;
  image: string;
  description: string;
  isLimited?: boolean;
  isGiftable?: boolean;
}

interface InventoryItem {
  _id: string;
  itemId: string;
  itemType: string;
  itemName: string;
  description: string;
  quantity: number;
  isEquipped: boolean;
  itemImage: string;
  shopItem?: ShopItemDetails;
  isCosmeticConsumable?: boolean;
  userCosmeticItemId?: string;
  cosmeticData?: CosmeticItem | null;
  grantNote?: string;
}

interface GiftRecord {
  _id: string;
  fromPersonaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    avatarFrame?: string;
  };
  toPersonaId?: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    avatarFrame?: string;
  };
  itemId?: {
    _id: string;
    name: string;
    image: string;
  };
  itemName: string;
  itemType: string;
  diamondCost: number;
  guardValue: number;
  message: string;
  createdAt: string;
}

const RARITY_STYLES: Record<
  InventoryRarity,
  {
    label: string;
    previewBg: string;
    cardHover: string;
    badge: string;
    accentText: string;
  }
> = {
  legendary: {
    label: '传说',
    previewBg:
      'from-amber-50 via-orange-50/70 to-yellow-50/60 dark:from-amber-950/35 dark:via-slate-900/60 dark:to-orange-950/25',
    cardHover: 'hover:border-amber-300/80 dark:hover:border-amber-500/50',
    badge:
      'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/20',
    accentText: 'text-amber-600 dark:text-amber-400',
  },
  epic: {
    label: '史诗',
    previewBg:
      'from-violet-50 via-fuchsia-50/60 to-sky-50/50 dark:from-violet-950/35 dark:via-slate-900/60 dark:to-fuchsia-950/25',
    cardHover: 'hover:border-violet-300/80 dark:hover:border-violet-500/50',
    badge:
      'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-sm shadow-violet-500/20',
    accentText: 'text-violet-600 dark:text-violet-400',
  },
  rare: {
    label: '稀有',
    previewBg:
      'from-sky-50 via-cyan-50/70 to-blue-50/60 dark:from-sky-950/40 dark:via-slate-900/60 dark:to-cyan-950/30',
    cardHover: 'hover:border-sky-300/90 dark:hover:border-sky-500/50',
    badge:
      'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm shadow-sky-500/20',
    accentText: 'text-sky-600 dark:text-sky-400',
  },
  common: {
    label: '普通',
    previewBg:
      'from-slate-50 via-sky-50/30 to-slate-100/70 dark:from-slate-800/50 dark:via-slate-900/60 dark:to-slate-800/40',
    cardHover: 'hover:border-sky-200 dark:hover:border-slate-600',
    badge:
      'bg-slate-200/90 text-slate-700 dark:bg-slate-700/90 dark:text-slate-200',
    accentText: 'text-slate-600 dark:text-slate-300',
  },
};

const TYPE_META: Record<
  string,
  { label: string; icon: React.ReactNode; chipClass: string }
> = {
  avatarFrame: {
    label: '头像框',
    icon: <Sparkles className="w-3 h-3 shrink-0" />,
    chipClass:
      'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-400/25',
  },
  relationshipCard: {
    label: '结伴卡',
    icon: <Heart className="w-3 h-3 shrink-0" />,
    chipClass:
      'bg-rose-50 text-rose-600 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-400/25',
  },
  badge: {
    label: '徽章',
    icon: <Award className="w-3 h-3 shrink-0" />,
    chipClass:
      'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25',
  },
};

const TAB_CONFIG: Array<{
  key: InventoryTab;
  label: string;
  icon: React.ReactNode;
}> = [
  { key: 'all', label: '全部宝物', icon: <Package className="w-3.5 h-3.5 shrink-0" /> },
  { key: 'avatarFrame', label: '头像框', icon: <Sparkles className="w-3.5 h-3.5 shrink-0" /> },
  { key: 'relationshipCard', label: '结伴卡', icon: <Heart className="w-3.5 h-3.5 shrink-0" /> },
  { key: 'badge', label: '徽章', icon: <Award className="w-3.5 h-3.5 shrink-0" /> },
  { key: 'receivedGifts', label: '收到的礼物', icon: <Gift className="w-3.5 h-3.5 shrink-0" /> },
  { key: 'sentGifts', label: '送出的礼物', icon: <Send className="w-3.5 h-3.5 shrink-0" /> },
];

const DEFAULT_ITEM_DESCRIPTION =
  '这是万物阁收纳的精致珍藏，可在对话空间、星海语音房与角色主页中展示。';

/** 本地安全回退的礼物缩略图组件（避免外部占位图请求失败） */
const GiftThumbnail: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-sky-50 dark:bg-slate-800/80 border border-sky-100 dark:border-slate-700/70 flex items-center justify-center text-sky-500 dark:text-sky-400">
        <Gift className="w-6 h-6" />
      </div>
    );
  }

  return (
    <div className="shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-sky-50/70 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center p-2">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-11 h-11 object-contain"
      />
    </div>
  );
};

/** 物品预览主体（统一使用 AvatarFrame 与 md 缓存档位，保留外扩呼吸空间防止裁切） */
const InventoryItemPreview: React.FC<{
  item: InventoryItem;
  pixelSize: number;
  className?: string;
}> = ({ item, pixelSize, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const normType = normalizeInventoryItemType(item.itemType);

  if (item.isCosmeticConsumable && item.cosmeticData?.slot === 'frame') {
    return (
      <div className={`flex items-center justify-center ${className}`}>
        <AvatarFrame
          avatarUrl="/icons/favicon.svg"
          frameName={item.itemImage}
          calibrationOverride={item.cosmeticData.calibration}
          pixelSize={pixelSize}
          tierOverride="md"
          alt={item.itemName}
        />
      </div>
    );
  }

  if (item.itemImage && !imgFailed) {
    return (
      <div className={`flex items-center justify-center ${className}`}>
        <img
          src={item.itemImage}
          alt={item.itemName}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`object-contain drop-shadow-md transition-transform duration-300 group-hover:scale-105 ${
            pixelSize >= 88 ? 'w-24 h-24' : 'w-16 h-16 sm:w-[72px] sm:h-[72px]'
          } ${normType === 'avatarFrame' ? 'rounded-full' : ''}`}
        />
      </div>
    );
  }

  return (
    <div
      className={`w-16 h-16 rounded-2xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center text-sky-500 dark:text-sky-400 ${className}`}
    >
      <Package className="w-7 h-7" />
    </div>
  );
};

const Inventory: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const swapMotion = useMemo(
    () => createListContentSwapMotion(Boolean(prefersReducedMotion)),
    [prefersReducedMotion]
  );

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [receivedGifts, setReceivedGifts] = useState<GiftRecord[]>([]);
  const [sentGifts, setSentGifts] = useState<GiftRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [equipping, setEquipping] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<InventoryTab>('all');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);

  // 角色选择相关状态（旧版商城道具）
  const [myPersonas, setMyPersonas] = useState<Persona[]>([]);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('all');

  // 一次性装扮道具解锁到角色弹窗
  const [consumeModalItem, setConsumeModalItem] = useState<InventoryItem | null>(null);
  const [consumePersonaId, setConsumePersonaId] = useState<string>('');
  const [consumeAutoEquip, setConsumeAutoEquip] = useState(true);
  const [consuming, setConsuming] = useState(false);

  // 赠礼弹窗
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [giftTargetItem, setGiftTargetItem] = useState<{
    id: string;
    name: string;
    image: string;
    price: number;
  } | null>(null);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 支持 Escape 键关闭弹窗
  useEffect(() => {
    if (!selectedItem && !consumeModalItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (consumeModalItem) {
        if (!consuming) setConsumeModalItem(null);
      } else if (selectedItem) {
        setSelectedItem(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedItem, consumeModalItem, consuming]);

  const loadMyPersonas = useCallback(async () => {
    try {
      const data = await personaApi.getMyPersonas();
      if (!isMountedRef.current) return;
      const list = data || [];
      setMyPersonas(list);
      setSelectedPersonaId((prev) => {
        if (prev === 'all') return list[0]?._id || 'all';
        return list.some((p) => p._id === prev) ? prev : list[0]?._id || 'all';
      });
    } catch (error) {
      console.error('加载角色列表失败:', error);
    }
  }, []);

  const loadInventory = useCallback(async () => {
    try {
      const [shopData, cosmeticData] = await Promise.all([
        shopApi.getMyItems(),
        cosmeticsApi.getMyInventoryItems().catch(() => [] as UserCosmeticItem[]),
      ]);
      if (!isMountedRef.current) return;

      const mappedCosmetics: InventoryItem[] = (cosmeticData || [])
        .filter((row) => row.quantity > 0)
        .map((row) => {
          const cosmetic = row.cosmetic;
          const isFrame = (cosmetic?.slot || row.slot) === 'frame';
          const imageUrl = cosmetic?.imageUrl
            ? getCosmeticAssetUrl(cosmetic.imageUrl, 'md', cosmetic.assetVersion)
            : '';
          const rarity = normalizeInventoryRarity(cosmetic?.rarity || 'rare');
          return {
            _id: `cosmetic_inv_${row.id}`,
            itemId: row.cosmeticId,
            itemType: isFrame ? 'avatarFrame' : row.slot,
            itemName: cosmetic?.name || '装扮礼盒',
            description: cosmetic?.description || t('cosmetics.consumableHint'),
            quantity: row.quantity,
            isEquipped: false,
            itemImage: imageUrl,
            isCosmeticConsumable: true,
            userCosmeticItemId: row.id,
            cosmeticData: cosmetic || null,
            grantNote: row.note || '',
            shopItem: {
              _id: row.cosmeticId,
              name: cosmetic?.name || '装扮礼盒',
              type: isFrame ? 'avatarFrame' : row.slot,
              price: cosmetic?.priceDiamonds ?? 0,
              currency: 'diamonds',
              rarity,
              image: imageUrl,
              description: cosmetic?.description || '',
              isLimited: cosmetic?.category === 'limited',
              isGiftable: false,
            },
          };
        });
      setItems([...mappedCosmetics, ...(shopData || [])]);
      setLoadError(null);
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error('加载背包失败:', error);
      if (isMountedRef.current) {
        const message = '加载背包数据失败，请稍后重试';
        setLoadError(message);
        toast.error(message);
      }
    }
  }, [t]);

  const loadReceivedGifts = useCallback(async () => {
    try {
      const data = await shopApi.getReceivedGifts(1, 50);
      if (isMountedRef.current) {
        setReceivedGifts(data.gifts || []);
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error('加载收到的礼物失败:', error);
    }
  }, []);

  const loadSentGifts = useCallback(async () => {
    try {
      const data = await shopApi.getSentGifts(1, 50);
      if (isMountedRef.current) {
        setSentGifts(data.gifts || []);
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error('加载送出的礼物失败:', error);
    }
  }, []);

  const loadData = useCallback(async () => {
    if (isMountedRef.current) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      await Promise.all([
        loadInventory(),
        loadReceivedGifts(),
        loadSentGifts(),
        loadMyPersonas(),
      ]);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      console.error('加载背包总数据失败:', err);
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [loadInventory, loadReceivedGifts, loadSentGifts, loadMyPersonas]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadData();
      }
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleEquip = async (item: InventoryItem) => {
    if (equipping) return;
    setEquipping(item._id);
    try {
      const targetId = selectedPersonaId === 'all' ? undefined : selectedPersonaId;
      const res = await shopApi.equip(item.itemId, targetId);
      if (!isMountedRef.current) return;
      toast.success(
        res.message ||
          (selectedPersonaId === 'all'
            ? `已同步装备 ${item.itemName} 到所有角色`
            : `已装备 ${item.itemName}`)
      );
      await loadInventory();
      setSelectedItem((prev) =>
        prev && prev._id === item._id ? { ...prev, isEquipped: true } : prev
      );
      window.dispatchEvent(new Event('personaChanged'));
    } catch (error: unknown) {
      if (!isMountedRef.current) return;
      toast.error(error instanceof Error ? error.message : '装备失败');
    } finally {
      if (isMountedRef.current) {
        setEquipping(null);
      }
    }
  };

  const handleUnequip = async (item: InventoryItem) => {
    if (equipping) return;
    setEquipping(item._id);
    try {
      const targetId = selectedPersonaId === 'all' ? undefined : selectedPersonaId;
      const res = await shopApi.unequip(item.itemId, targetId);
      if (!isMountedRef.current) return;
      toast.success(
        res.message ||
          (selectedPersonaId === 'all'
            ? `已从所有角色中卸下 ${item.itemName}`
            : `已卸下 ${item.itemName}`)
      );
      await loadInventory();
      setSelectedItem((prev) =>
        prev && prev._id === item._id ? { ...prev, isEquipped: false } : prev
      );
      window.dispatchEvent(new Event('personaChanged'));
    } catch (error: unknown) {
      if (!isMountedRef.current) return;
      toast.error(error instanceof Error ? error.message : '卸下失败');
    } finally {
      if (isMountedRef.current) {
        setEquipping(null);
      }
    }
  };

  const openConsumeModal = (item: InventoryItem) => {
    setConsumeModalItem(item);
    setConsumePersonaId(myPersonas[0]?._id || '');
    setConsumeAutoEquip(true);
  };

  const handleConfirmConsume = async () => {
    if (!consumeModalItem?.userCosmeticItemId || !consumePersonaId || consuming) {
      return;
    }
    setConsuming(true);
    try {
      const res = await cosmeticsApi.consumeItemForPersona({
        userCosmeticItemId: consumeModalItem.userCosmeticItemId,
        personaId: consumePersonaId,
        autoEquip: consumeAutoEquip,
      });
      if (!isMountedRef.current) return;
      if (res.alreadyUnlocked) {
        toast.error(res.message || t('cosmetics.alreadyUnlockedNoConsume'));
        return;
      }
      toast.success(res.message || t('cosmetics.unlockSuccess'));
      setConsumeModalItem(null);
      setSelectedItem(null);
      await Promise.all([loadInventory(), loadMyPersonas()]);
    } catch (err) {
      if (!isMountedRef.current) return;
      toast.error(formatCosmeticsError(err, t('cosmetics.unlockFailed')));
    } finally {
      if (isMountedRef.current) {
        setConsuming(false);
      }
    }
  };

  const openGiftModal = (item: InventoryItem) => {
    setGiftTargetItem({
      id: item.itemId,
      name: item.itemName,
      image: item.itemImage,
      price: item.shopItem?.price || 0,
    });
    setIsGiftModalOpen(true);
  };

  const handlePrimaryAction = (item: InventoryItem) => {
    const action = resolveInventoryPrimaryAction(item);
    if (action.kind === 'consume') {
      openConsumeModal(item);
    } else if (action.kind === 'unequip') {
      void handleUnequip(item);
    } else if (action.kind === 'equip') {
      void handleEquip(item);
    }
  };

  const tabCounts = useMemo(
    () => countInventoryByTab(items, receivedGifts.length, sentGifts.length),
    [items, receivedGifts.length, sentGifts.length]
  );

  const filteredItems = useMemo(
    () => filterInventoryItems(items, searchTerm, activeTab),
    [items, searchTerm, activeTab]
  );

  const isGiftTab = activeTab === 'receivedGifts' || activeTab === 'sentGifts';
  const selectedRarity = selectedItem
    ? normalizeInventoryRarity(selectedItem.shopItem?.rarity)
    : 'common';
  const selectedNormType = selectedItem
    ? normalizeInventoryItemType(selectedItem.itemType)
    : '';
  const selectedTypeMeta = TYPE_META[selectedNormType] || {
    label: '道具',
    icon: <Star className="w-3 h-3 shrink-0" />,
    chipClass:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-sky-50/80 via-slate-50 to-cyan-50/50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 flex flex-col overflow-x-hidden pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      {/* 顶部毛玻璃导航栏 */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-700/70 pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <SmartBackButton
              id="back-to-shop-or-home"
              fallback="/chat"
              variant="ghost"
              className="!rounded-2xl border border-slate-200/70 dark:border-slate-700/70 bg-white/80 dark:bg-slate-800/80 hover:bg-sky-50 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 shadow-sm"
              title={t('common.back')}
              ariaLabel={t('common.back')}
            />
            <div className="hidden sm:flex w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white items-center justify-center shadow-sm shadow-sky-500/20 shrink-0">
              <Backpack className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate leading-tight">
                我的阁楼背包
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                装扮道具、角色解锁与礼物流转中心
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/chat?mailbox=1')}
              title="全能收件箱"
              aria-label="全能收件箱"
              className="min-w-[44px] min-h-[44px] rounded-2xl bg-white/85 dark:bg-slate-800/85 hover:bg-sky-50 dark:hover:bg-slate-700/80 border border-slate-200/70 dark:border-slate-700/70 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 cursor-pointer"
            >
              <Mail className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              aria-label="去商城"
              className="min-h-[44px] px-3.5 sm:px-4 rounded-2xl bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:brightness-105 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-sm shadow-sky-500/25 transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 cursor-pointer whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>去商城</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 flex-1 flex flex-col gap-4 sm:gap-5">
        {/* 搜索栏与分类标签 */}
        <section
          aria-label="背包筛选与搜索"
          className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl rounded-3xl border border-slate-200/70 dark:border-slate-700/70 shadow-sm p-3 sm:p-4 flex flex-col xl:flex-row gap-3 sm:gap-4 items-stretch xl:items-center"
        >
          {!isGiftTab && (
            <div className="relative flex-1 min-w-0">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="搜索背包道具名称或说明..."
                aria-label="搜索背包道具"
                className="w-full min-h-[44px] rounded-2xl bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 pl-10 pr-10 py-2 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-sky-400 dark:focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="清空搜索"
                  title="清空搜索"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <div
            role="tablist"
            aria-label="背包分类"
            className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden scroll-smooth snap-x py-0.5 -mx-0.5 px-0.5"
          >
            {TAB_CONFIG.map(({ key, label, icon }) => {
              const isSelected = activeTab === key;
              const count = tabCounts[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveTab(key);
                    setSelectedItem(null);
                  }}
                  className={`snap-start shrink-0 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-2xl border text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-all duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-sky-500/10 dark:bg-sky-500/20 border-sky-300 dark:border-sky-500/50 text-sky-700 dark:text-sky-300 shadow-sm shadow-sky-500/10'
                      : 'bg-slate-50/80 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/60 text-slate-600 dark:text-slate-300 hover:bg-sky-50/60 dark:hover:bg-slate-800 hover:border-sky-200 dark:hover:border-slate-600'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                  <span
                    className={`text-[10px] min-w-[20px] px-1.5 py-0.5 rounded-full font-bold tabular-nums text-center ${
                      isSelected
                        ? 'bg-sky-500 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 主内容区 */}
        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="inventory-skeleton"
              {...swapMotion.skeleton}
              role="status"
              aria-label="正在整理背包"
            >
              <span className="sr-only">正在整理您的背包...</span>
              <InventoryGridSkeleton />
            </motion.div>
          ) : loadError && !isGiftTab && items.length === 0 ? (
            <motion.div
              key="inventory-error"
              {...swapMotion.content}
              className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl rounded-3xl border border-rose-200/70 dark:border-rose-500/30 shadow-sm p-8 sm:p-12 flex flex-col items-center justify-center text-center gap-4"
            >
              <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-500/15 text-rose-500 flex items-center justify-center border border-rose-200/70 dark:border-rose-500/30">
                <Package className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                  背包加载遇到问题
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm">
                  {loadError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="min-h-[44px] px-5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>重新加载</span>
              </button>
            </motion.div>
          ) : (
            <motion.div
              key={`inventory-tab-${activeTab}`}
              {...swapMotion.content}
              className="flex-1 flex flex-col gap-4"
            >
              {/* 1. 常规与一次性装扮道具网格 */}
              {!isGiftTab &&
                (filteredItems.length === 0 ? (
                  <div className="bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-dashed border-slate-300/80 dark:border-slate-700/80 rounded-3xl px-6 py-12 sm:py-16 flex flex-col items-center justify-center text-center gap-4">
                    <div className="w-16 h-16 rounded-3xl bg-sky-50 dark:bg-sky-500/15 border border-sky-100 dark:border-sky-500/25 flex items-center justify-center text-sky-500 dark:text-sky-400">
                      <Backpack className="w-8 h-8" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                        {searchTerm.trim() ? '未找到匹配的道具' : '当前分类空空如也'}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                        {searchTerm.trim()
                          ? '换个关键词试试，或清空筛选查看全部背包物品。'
                          : '还没有此类装扮或道具，前往奇妙商城逛逛挑选心仪珍藏吧。'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {searchTerm.trim() && (
                        <button
                          type="button"
                          onClick={() => setSearchTerm('')}
                          className="min-h-[44px] px-5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition active:scale-95 cursor-pointer"
                        >
                          清空搜索
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate('/shop')}
                        className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:brightness-105 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm shadow-sky-500/20 transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>前往奇妙商城</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4 items-stretch">
                    {filteredItems.map((item) => {
                      const rarity = normalizeInventoryRarity(item.shopItem?.rarity);
                      const rarityStyle = RARITY_STYLES[rarity];
                      const normType = normalizeInventoryItemType(item.itemType);
                      const typeMeta = TYPE_META[normType] || {
                        label: '道具',
                        icon: <Star className="w-3 h-3 shrink-0" />,
                        chipClass:
                          'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
                      };
                      const action = resolveInventoryPrimaryAction(item);
                      const isBusy = equipping === item._id;

                      return (
                        <article
                          key={item._id}
                          className={`group h-full flex flex-col rounded-2xl sm:rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border shadow-sm hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 overflow-hidden ${
                            item.isEquipped
                              ? 'border-emerald-300/90 dark:border-emerald-500/45'
                              : `border-slate-200/70 dark:border-slate-700/70 ${rarityStyle.cardHover}`
                          }`}
                        >
                          {/* 顶部与主体可点击区域：打开详情弹窗 */}
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            aria-label={`查看 ${item.itemName} 详情`}
                            className="w-full text-left flex flex-col flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500/60 cursor-pointer"
                          >
                            {/* 预览区：顶栏角标与头像框主体分区，避免重叠或裁切 */}
                            <div
                              className={`w-full h-36 sm:h-40 px-3 pt-2.5 pb-3 flex flex-col justify-between bg-gradient-to-br ${rarityStyle.previewBg} border-b border-slate-200/60 dark:border-slate-700/60`}
                            >
                              <div className="flex items-center justify-between gap-1.5 min-h-[22px]">
                                {item.isCosmeticConsumable ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/85 border border-sky-200/90 dark:border-sky-400/35 text-[10px] font-semibold text-sky-700 dark:text-sky-300 shadow-sm truncate">
                                    <Sparkles className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">
                                      {t('cosmetics.consumableBadge')}
                                    </span>
                                  </span>
                                ) : item.isEquipped ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/85 border border-emerald-200/90 dark:border-emerald-400/35 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 shadow-sm">
                                    <Check className="w-2.5 h-2.5 shrink-0" />
                                    <span>已装备</span>
                                  </span>
                                ) : (
                                  <span />
                                )}

                                {item.quantity > 1 && (
                                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-700/80 text-[10px] font-bold text-slate-700 dark:text-slate-200 tabular-nums shadow-sm">
                                    x{item.quantity}
                                  </span>
                                )}
                              </div>

                              <div className="flex-1 flex items-center justify-center">
                                <InventoryItemPreview item={item} pixelSize={72} />
                              </div>
                            </div>

                            {/* 信息区 */}
                            <div className="p-3.5 pb-2.5 sm:p-4 sm:pb-3 flex flex-col gap-2 flex-1 w-full min-w-0">
                              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${rarityStyle.badge}`}
                                >
                                  {rarityStyle.label}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${typeMeta.chipClass}`}
                                >
                                  {typeMeta.icon}
                                  <span>{typeMeta.label}</span>
                                </span>
                              </div>

                              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                {item.itemName}
                              </h3>

                              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 min-h-[2.25rem] leading-relaxed">
                                {item.description || DEFAULT_ITEM_DESCRIPTION}
                              </p>
                            </div>
                          </button>

                          {/* 卡片底部主操作区（同行严格对齐） */}
                          <div className="px-3.5 pb-3.5 sm:px-4 sm:pb-4 pt-1 mt-auto">
                            <button
                              type="button"
                              disabled={action.disabled || isBusy}
                              onClick={() => handlePrimaryAction(item)}
                              aria-label={`${
                                action.kind === 'consume'
                                  ? t('cosmetics.useForPersonaBtn')
                                  : action.label
                              }：${item.itemName}`}
                              className={`w-full min-h-[42px] sm:min-h-[38px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                                action.kind === 'badge_passive'
                                  ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 cursor-default'
                                  : action.kind === 'unequip'
                                    ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 active:scale-[0.98] cursor-pointer'
                                    : 'bg-gradient-to-r from-sky-500 to-cyan-600 hover:brightness-105 text-white shadow-sm shadow-sky-500/20 active:scale-[0.98] cursor-pointer'
                              } disabled:opacity-60`}
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : action.kind === 'consume' || action.kind === 'equip' ? (
                                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                              ) : action.kind === 'badge_passive' ? (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              ) : null}
                              <span>{action.label}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ))}

              {/* 2. 收到的礼物 */}
              {activeTab === 'receivedGifts' &&
                (receivedGifts.length === 0 ? (
                  <div className="bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-dashed border-slate-300/80 dark:border-slate-700/80 rounded-3xl px-6 py-12 sm:py-16 flex flex-col items-center justify-center text-center gap-3.5">
                    <div className="w-16 h-16 rounded-3xl bg-rose-50 dark:bg-rose-500/15 border border-rose-100 dark:border-rose-500/25 flex items-center justify-center text-rose-500 dark:text-rose-400">
                      <Gift className="w-8 h-8" />
                    </div>
                    <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                      还没有收到过礼物
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                      和好友互动建立羁绊，收到的专属好礼与留言都会珍藏在这里。
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4">
                    {receivedGifts.map((gift) => {
                      const senderName =
                        gift.fromPersonaId?.displayName ||
                        gift.fromPersonaId?.name ||
                        '神秘好友';
                      return (
                        <article
                          key={gift._id}
                          className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200/70 dark:border-slate-700/70 hover:border-sky-200 dark:hover:border-slate-600 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row gap-3.5 sm:gap-4 items-start sm:items-center transition-colors"
                        >
                          <div className="flex items-center gap-3 shrink-0">
                            <AvatarFrame
                              avatarUrl={gift.fromPersonaId?.avatar || ''}
                              frameName={extractFrameNameFromUrl(
                                gift.fromPersonaId?.avatarFrame
                              )}
                              size="md"
                              alt={senderName}
                            />
                            <div className="sm:hidden min-w-0">
                              <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                来自 {senderName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatInventoryTimestamp(gift.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div className="flex-1 min-w-0 w-full space-y-2">
                            <div className="hidden sm:flex items-center justify-between gap-2">
                              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                来自 {senderName}
                              </h3>
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 inline-flex items-center gap-1 shrink-0">
                                <Clock className="w-3 h-3" />
                                {formatInventoryTimestamp(gift.createdAt)}
                              </span>
                            </div>

                            <p className="bg-sky-50/70 dark:bg-slate-800/70 border border-sky-100/80 dark:border-slate-700/70 rounded-2xl px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              “{gift.message || '愿此星海珍物，常伴左右。'}”
                            </p>

                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-400/25 text-[11px] font-semibold">
                                <Heart className="w-3 h-3" />
                                守护值 +{gift.guardValue}
                              </span>
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium">
                                {gift.itemName}
                              </span>
                            </div>
                          </div>

                          <GiftThumbnail src={gift.itemId?.image} alt={gift.itemName} />
                        </article>
                      );
                    })}
                  </div>
                ))}

              {/* 3. 送出的礼物 */}
              {activeTab === 'sentGifts' &&
                (sentGifts.length === 0 ? (
                  <div className="bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-dashed border-slate-300/80 dark:border-slate-700/80 rounded-3xl px-6 py-12 sm:py-16 flex flex-col items-center justify-center text-center gap-3.5">
                    <div className="w-16 h-16 rounded-3xl bg-sky-50 dark:bg-sky-500/15 border border-sky-100 dark:border-sky-500/25 flex items-center justify-center text-sky-500 dark:text-sky-400">
                      <Send className="w-8 h-8" />
                    </div>
                    <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                      还没有送出过礼物
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                      在奇妙商城选购可赠送的好礼后，可在背包中一键送给心仪的阁友。
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4">
                    {sentGifts.map((gift) => {
                      const receiverName =
                        gift.toPersonaId?.displayName ||
                        gift.toPersonaId?.name ||
                        '神秘好友';
                      return (
                        <article
                          key={gift._id}
                          className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200/70 dark:border-slate-700/70 hover:border-sky-200 dark:hover:border-slate-600 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row gap-3.5 sm:gap-4 items-start sm:items-center transition-colors"
                        >
                          <div className="flex items-center gap-3 shrink-0">
                            <AvatarFrame
                              avatarUrl={gift.toPersonaId?.avatar || ''}
                              frameName={extractFrameNameFromUrl(
                                gift.toPersonaId?.avatarFrame
                              )}
                              size="md"
                              alt={receiverName}
                            />
                            <div className="sm:hidden min-w-0">
                              <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                赠予 {receiverName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatInventoryTimestamp(gift.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div className="flex-1 min-w-0 w-full space-y-2">
                            <div className="hidden sm:flex items-center justify-between gap-2">
                              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                赠予{' '}
                                <span className="text-sky-600 dark:text-sky-400">
                                  {receiverName}
                                </span>
                              </h3>
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 inline-flex items-center gap-1 shrink-0">
                                <Clock className="w-3 h-3" />
                                {formatInventoryTimestamp(gift.createdAt)}
                              </span>
                            </div>

                            <p className="bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 rounded-2xl px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              “{gift.message || '愿此星海珍物，常伴左右。'}”
                            </p>

                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-400/25 text-[11px] font-semibold">
                                <Diamond className="w-3 h-3" />
                                消耗 {gift.diamondCost} 钻石
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-400/25 text-[11px] font-semibold">
                                助增守护 +{gift.guardValue}
                              </span>
                            </div>
                          </div>

                          <GiftThumbnail src={gift.itemId?.image} alt={gift.itemName} />
                        </article>
                      );
                    })}
                  </div>
                ))}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* 物品详情弹窗（移动端贴底安全抽屉感，桌面端居中玻璃卡片） */}
      <AnimatePresence>
        {selectedItem && (
          <motion.div
            key="inventory-detail-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.16 }}
            onClick={() => setSelectedItem(null)}
            className="fixed inset-0 z-[9990] bg-slate-950/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="inventory-detail-title"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 24, scale: 0.97 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 18, scale: 0.98 }
              }
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
            >
              {/* 顶部渐变预览区 */}
              <div
                className={`relative px-6 pt-6 pb-5 flex flex-col items-center justify-center bg-gradient-to-br ${RARITY_STYLES[selectedRarity].previewBg} border-b border-slate-200/70 dark:border-slate-700/70 shrink-0 min-h-[176px]`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label={t('common.close')}
                  className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] rounded-2xl bg-white/85 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                <InventoryItemPreview item={selectedItem} pixelSize={92} />

                <span
                  className={`absolute bottom-3 left-4 text-[10px] px-2.5 py-0.5 rounded-full font-bold ${RARITY_STYLES[selectedRarity].badge}`}
                >
                  {RARITY_STYLES[selectedRarity].label}
                </span>
              </div>

              {/* 详情主体 */}
              <div className="flex-1 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${selectedTypeMeta.chipClass}`}
                    >
                      {selectedTypeMeta.icon}
                      <span>{selectedTypeMeta.label}</span>
                    </span>
                    {selectedItem.isCosmeticConsumable && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-500/15 border border-sky-200/80 dark:border-sky-400/25 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        {t('cosmetics.consumableBadge')}
                      </span>
                    )}
                    {selectedItem.isEquipped && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-400/25 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <Check className="w-3 h-3" />
                        正在装备中
                      </span>
                    )}
                    {selectedItem.shopItem?.isGiftable && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200/80 dark:border-rose-400/25 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                        支持赠予
                      </span>
                    )}
                  </div>
                  <h2
                    id="inventory-detail-title"
                    className="text-lg font-bold text-slate-900 dark:text-white"
                  >
                    {selectedItem.itemName}
                  </h2>
                </div>

                <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 p-3.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedItem.description || DEFAULT_ITEM_DESCRIPTION}
                </div>

                {selectedItem.grantNote && (
                  <div className="rounded-2xl bg-sky-50/90 dark:bg-sky-500/10 border border-sky-200/80 dark:border-sky-400/25 px-3.5 py-2.5 text-xs text-sky-700 dark:text-sky-300 leading-relaxed">
                    <span className="font-bold">赠礼附言：</span>
                    {selectedItem.grantNote}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                      拥有数量
                    </p>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
                      {selectedItem.quantity} 件
                    </p>
                  </div>
                  <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                      流转限制
                    </p>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                      {selectedItem.isCosmeticConsumable
                        ? t('cosmetics.consumableLimit')
                        : selectedItem.shopItem?.isGiftable
                          ? '随时可赠送'
                          : '专属绑定'}
                    </p>
                  </div>
                </div>

                {selectedItem.isCosmeticConsumable ? (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openConsumeModal(selectedItem)}
                      className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:brightness-105 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm shadow-sky-500/25 transition active:scale-[0.98] cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{t('cosmetics.useForPersonaBtn')}</span>
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                      {t('cosmetics.personaScopeHint')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    {selectedNormType !== 'badge' && (
                      <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 p-3 space-y-2">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          选择装备对象
                        </span>
                        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5">
                          {myPersonas.map((p) => {
                            const active = selectedPersonaId === p._id;
                            return (
                              <button
                                key={p._id}
                                type="button"
                                onClick={() => setSelectedPersonaId(p._id)}
                                className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                                  active
                                    ? 'bg-sky-500/10 dark:bg-sky-500/20 border-sky-400 text-sky-700 dark:text-sky-300'
                                    : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-300'
                                }`}
                              >
                                <img
                                  src={p.avatar}
                                  alt={p.displayName || p.name}
                                  className="w-5 h-5 rounded-full object-cover"
                                />
                                <span>{p.displayName || p.name}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setSelectedPersonaId('all')}
                            className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                              selectedPersonaId === 'all'
                                ? 'bg-violet-500/10 dark:bg-violet-500/20 border-violet-400 text-violet-700 dark:text-violet-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-violet-300'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>同步全部角色</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={
                          equipping === selectedItem._id || selectedNormType === 'badge'
                        }
                        onClick={() =>
                          selectedItem.isEquipped
                            ? void handleUnequip(selectedItem)
                            : void handleEquip(selectedItem)
                        }
                        className={`w-full min-h-[46px] rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] ${
                          selectedNormType === 'badge'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200/70 dark:border-slate-700/70 cursor-not-allowed'
                            : selectedItem.isEquipped
                              ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 cursor-pointer'
                              : 'bg-gradient-to-r from-sky-500 to-cyan-600 hover:brightness-105 text-white shadow-sm shadow-sky-500/20 cursor-pointer'
                        }`}
                      >
                        {equipping === selectedItem._id ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>同步中...</span>
                          </>
                        ) : selectedNormType === 'badge' ? (
                          '此勋章已佩戴在身上'
                        ) : selectedItem.isEquipped ? (
                          '卸下装扮'
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>装备此物</span>
                          </>
                        )}
                      </button>

                      {selectedItem.shopItem?.isGiftable !== false && (
                        <button
                          type="button"
                          onClick={() => openGiftModal(selectedItem)}
                          className="w-full min-h-[44px] rounded-2xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100/80 dark:hover:bg-rose-500/20 border border-rose-200/80 dark:border-rose-400/30 text-rose-600 dark:text-rose-300 transition active:scale-[0.98] cursor-pointer"
                        >
                          <Send className="w-4 h-4" />
                          <span>赠予阁友</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 消耗一次性装扮道具并选择目标角色永久解锁 */}
      <AnimatePresence>
        {consumeModalItem && (
          <motion.div
            key="consume-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.16 }}
            onClick={() => !consuming && setConsumeModalItem(null)}
            className="fixed inset-0 z-[10000] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="consume-modal-title"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 24, scale: 0.97 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 18, scale: 0.98 }
              }
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h3
                    id="consume-modal-title"
                    className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
                  >
                    {t('cosmetics.selectPersonaTitle')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {consumeModalItem.itemName} · {t('cosmetics.consumeWarning')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={consuming}
                  onClick={() => setConsumeModalItem(null)}
                  aria-label={t('common.close')}
                  className="min-w-[44px] min-h-[44px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {myPersonas.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-6 text-center space-y-3">
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      {t('cosmetics.noPersonasHint')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setConsumeModalItem(null);
                        navigate('/persona/create');
                      }}
                      className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-sky-500 to-cyan-600 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      申请新角色
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-2">
                      {myPersonas.map((p) => {
                        const isPicked = consumePersonaId === p._id;
                        return (
                          <button
                            key={p._id}
                            type="button"
                            onClick={() => setConsumePersonaId(p._id)}
                            aria-pressed={isPicked}
                            className={`min-h-[56px] p-3 rounded-2xl border text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                              isPicked
                                ? 'border-sky-400 dark:border-sky-500 bg-sky-50/90 dark:bg-sky-500/15 text-slate-900 dark:text-white shadow-sm shadow-sky-500/10'
                                : 'border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/40 text-slate-700 dark:text-slate-200 hover:border-sky-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <AvatarFrame
                                avatarUrl={p.avatar || '/icons/favicon.svg'}
                                frameName={
                                  p.equipped?.avatarFrameId ||
                                  p.avatarFrame ||
                                  p.equipped?.avatarFrame ||
                                  null
                                }
                                size="sm"
                                alt={p.displayName || p.name}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">
                                  {p.displayName || p.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {resolvePersonaCategoryLabel(p.category)}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition ${
                                isPicked
                                  ? 'bg-sky-500 border-sky-500 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {isPicked && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <label className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 cursor-pointer pt-1 min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={consumeAutoEquip}
                        onChange={(e) => setConsumeAutoEquip(e.target.checked)}
                        className="w-4 h-4 rounded accent-sky-500 cursor-pointer"
                      />
                      <span>{t('cosmetics.autoEquipAfterUnlock')}</span>
                    </label>
                  </>
                )}
              </div>

              <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200/70 dark:border-slate-700/70 flex justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={consuming}
                  onClick={() => setConsumeModalItem(null)}
                  className="min-h-[44px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 transition cursor-pointer disabled:opacity-50"
                >
                  {t('common.close')}
                </button>
                <button
                  type="button"
                  disabled={consuming || !consumePersonaId || myPersonas.length === 0}
                  onClick={() => void handleConfirmConsume()}
                  className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:brightness-105 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm shadow-sky-500/20 transition active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                >
                  {consuming && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('cosmetics.confirmUnlockBtn')}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 赠礼弹窗 */}
      {isGiftModalOpen && giftTargetItem && (
        <GiftModal
          isOpen={isGiftModalOpen}
          onClose={() => {
            setIsGiftModalOpen(false);
            setGiftTargetItem(null);
          }}
          itemId={giftTargetItem.id}
          itemName={giftTargetItem.name}
          itemImage={giftTargetItem.image}
          itemPrice={giftTargetItem.price}
          onSuccess={loadData}
        />
      )}
    </div>
  );
};

export default Inventory;
