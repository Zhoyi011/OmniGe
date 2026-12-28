// client/src/components/shop/Shop.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gift, ShoppingBag } from 'lucide-react';
import { GiftModal } from '../gift/GiftModal';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import { ShopGridSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';
import toast from 'react-hot-toast';
import { shopApi } from '../../services/shopApi';
import type { ShopItem, InventoryItem } from '../../services/shopApi';
import { useAppData } from '../../contexts/appDataContextShared';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { useI18n } from '../../i18n/i18nContextShared';

export const Shop: React.FC = () => {
  const { currentPersona, userInfo } = useAppData();
  const { t } = useI18n();
  const categories = [
    { id: 'all', label: `✨ ${t('shop.allItems')}`, icon: '🛍️' },
    { id: 'avatarFrame', label: `🖼️ ${t('shop.avatarFrames')}`, icon: '🖼️' },
    { id: 'relationshipCard', label: `📜 ${t('shop.relationshipCards')}`, icon: '📜' },
  ];
  const userAvatar = currentPersona?.avatar || userInfo?.avatar || DEFAULT_AVATAR_URL;
  const [activeTab, setActiveTab] = useState<string>('all');
  const [items, setItems] = useState<ShopItem[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  // 礼物弹窗状态
  const [giftModal, setGiftModal] = useState<{
    isOpen: boolean;
    itemId: string;
    itemName: string;
    itemImage: string;
    itemPrice: number;
  }>({
    isOpen: false,
    itemId: '',
    itemName: '',
    itemImage: '',
    itemPrice: 0,
  });

  const loadData = useCallback(async (categoryType?: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (isMountedRef.current) setLoading(true);

      const targetType = categoryType && categoryType !== 'all' ? categoryType : undefined;

      const [itemsData, inventoryData] = await Promise.all([
        shopApi.getItems(targetType),
        shopApi.getMyItems()
      ]);

      if (isMountedRef.current) {
        setItems(itemsData || []);
        setInventory(inventoryData || []);
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error('加载商城数据失败:', error);
      if (isMountedRef.current) {
        toast.error('加载商城数据失败');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadData(activeTab);
      }
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadData]);

  const handleBuy = async (item: ShopItem) => {
    if (buying) return;

    setBuying(item._id);
    try {
      const res = await shopApi.buy(item._id);
      if (!isMountedRef.current) return;

      toast.success(res.message || `🎉 成功购买【${item.name}】！已入库至您的背包。`);
      await loadData(activeTab);
    } catch (error: unknown) {
      if (!isMountedRef.current) return;
      toast.error(error instanceof Error ? error.message : '购买失败');
    } finally {
      if (isMountedRef.current) {
        setBuying(null);
      }
    }
  };

  const handleOpenGift = (item: ShopItem) => {
    const ownedItem = inventory.find(i => i.itemId === item._id);
    if (!ownedItem || ownedItem.quantity <= 0) {
      toast.error('请先购买该物品再赠送');
      return;
    }
    setGiftModal({
      isOpen: true,
      itemId: item._id,
      itemName: item.name,
      itemImage: item.previewImage || item.image,
      itemPrice: item.price,
    });
  };

  const getRarityColor = (rarity: string) => {
    switch (rarity) {
      case 'legendary': return 'from-amber-500/20 via-yellow-500/10 to-amber-600/20 border-amber-500/50';
      case 'epic': return 'from-purple-500/20 via-pink-500/10 to-purple-600/20 border-purple-500/50';
      case 'rare': return 'from-blue-500/20 via-cyan-500/10 to-blue-600/20 border-blue-500/50';
      default: return 'from-slate-700/30 to-slate-800/30 border-slate-600/30';
    }
  };

  const getRarityBadge = (rarity: string) => {
    switch (rarity) {
      case 'legendary': return <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-sm">{t('shop.rarityLegendary')}</span>;
      case 'epic': return <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm">{t('shop.rarityEpic')}</span>;
      case 'rare': return <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 text-white shadow-sm">{t('shop.rarityRare')}</span>;
      default: return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">{t('shop.rarityCommon')}</span>;
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 pb-12">
      {/* 顶部 Header */}
      <div className="bg-slate-900/90 border-b border-slate-800 backdrop-blur-md sticky top-0 z-20 shadow-lg">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <SmartBackButton
              fallback="/chat"
              variant="dark"
              className="!rounded-full"
              title={t('common.back')}
              ariaLabel={t('common.back')}
            />
            <div>
              <h1 className="text-lg sm:text-xl font-bold flex items-center gap-2 bg-gradient-to-r from-pink-300 via-rose-200 to-amber-200 bg-clip-text text-transparent">
                <ShoppingBag className="w-5 h-5 text-pink-400" />
                {t('shop.title')}
              </h1>
              <p className="text-[11px] text-slate-400">{t('shop.subtitle')}</p>
            </div>
          </div>
        </div>

        {/* 分类选项卡 Tab 栏 */}
        <div className="max-w-6xl mx-auto px-4 overflow-x-auto scrollbar-none flex items-center gap-2 py-2 border-t border-slate-800/60">
          {categories.map((cat) => {
            const isActive = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setActiveTab(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white shadow-md shadow-pink-500/20 scale-105 border border-pink-300/40'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700/60'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-6">
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="shop-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label={t('shop.loading')}
          >
            <span className="sr-only">{t('shop.loading')}</span>
            <ShopGridSkeleton />
          </motion.div>
        ) : items.length === 0 ? (
          <motion.div
            key="shop-empty"
            {...createListContentSwapMotion().content}
            className="text-center py-20 text-slate-400 bg-slate-900/40 rounded-3xl border border-slate-800"
          >
            <p className="text-base font-bold text-slate-300 mb-1">{t('shop.empty')}</p>
            <p className="text-xs">{t('shop.emptyHint')}</p>
          </motion.div>
        ) : (
          <motion.div
            key={`shop-grid-${activeTab}`}
            {...createListContentSwapMotion().content}
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
          >
            {items.map((item) => {
              const ownedItem = inventory.find(i => i.itemId === item._id);
              const ownedCount = ownedItem ? (ownedItem.quantity || 1) : 0;
              const isOwned = ownedCount > 0;
              const canGift = isOwned && item.isGiftable !== false;

              return (
                <motion.div
                  key={item._id}
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`bg-slate-900 rounded-3xl overflow-hidden border transition-all hover:shadow-xl ${getRarityColor(item.rarity)} ${
                    isOwned ? 'ring-2 ring-pink-500/40' : ''
                  }`}
                >
                  {/* 预览区 */}
                  <div className="relative p-6 flex justify-center items-center h-44 bg-slate-950/50 overflow-hidden">
                    {/* 背景微妙辉光 */}
                    <div className="absolute inset-0 bg-gradient-to-b from-pink-500/5 to-transparent pointer-events-none" />

                    {item.type === 'avatarFrame' ? (
                      <AvatarFrame
                        avatarUrl={userAvatar}
                        frameName={item.image}
                        size="lg"
                      />
                    ) : (
                      <div className="relative group flex items-center justify-center">
                        <img
                          src={item.image || item.previewImage || DEFAULT_AVATAR_URL}
                          alt={item.name}
                          className="h-28 w-28 object-cover rounded-2xl shadow-lg border border-slate-700 group-hover:scale-105 transition-transform duration-300"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                          }}
                        />
                      </div>
                    )}

                    {/* 右上角已拥有数量 */}
                    {isOwned && (
                      <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 font-extrabold text-[10px] shadow-md border border-emerald-300">
                        {t('shop.owned')} x{ownedCount}
                      </span>
                    )}

                    {/* 左上角稀有度 */}
                    <div className="absolute top-3 left-3">
                      {getRarityBadge(item.rarity)}
                    </div>
                  </div>

                  {/* 信息区 */}
                  <div className="p-4 flex flex-col justify-between h-[150px]">
                    <div>
                      <h3 className="font-bold text-slate-100 text-sm line-clamp-1 mb-1">
                        {item.name}
                      </h3>
                      <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                        {item.description || t('shop.defaultDesc')}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                      <div className="flex items-center gap-1 font-bold text-sm">
                        <span>💎</span>
                        <span className="text-cyan-300 font-mono">
                          {item.price} {t('shop.currencyDiamonds')}
                        </span>
                      </div>

                      <div className="flex gap-1.5">
                        {canGift && (
                          <button
                            onClick={() => handleOpenGift(item)}
                            className="p-2 rounded-xl bg-pink-500/20 hover:bg-pink-500/30 text-pink-300 border border-pink-500/30 transition active:scale-95"
                            title={t('shop.gift')}
                          >
                            <Gift className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          onClick={() => handleBuy(item)}
                          disabled={buying === item._id}
                          className="px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white shadow-md shadow-pink-500/20 hover:scale-105 active:scale-95 disabled:opacity-50 border border-pink-200/30"
                        >
                          {buying === item._id ? (
                            t('shop.buying')
                          ) : (
                            <>
                              <ShoppingBag className="w-3.5 h-3.5" />
                              {isOwned ? t('shop.buyAgain') : t('shop.buy')}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
        </AnimatePresence>
      </div>

      {/* 赠送礼物弹窗 */}
      <GiftModal
        isOpen={giftModal.isOpen}
        onClose={() => setGiftModal({ ...giftModal, isOpen: false })}
        itemId={giftModal.itemId}
        itemName={giftModal.itemName}
        itemImage={giftModal.itemImage}
        itemPrice={giftModal.itemPrice}
        onSuccess={() => {
          loadData(activeTab);
        }}
      />
    </div>
  );
};

export default Shop;
