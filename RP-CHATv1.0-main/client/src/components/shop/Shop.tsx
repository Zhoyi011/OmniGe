// client/src/components/shop/Shop.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Gift, ShoppingBag } from 'lucide-react';
import { GiftModal } from '../gift/GiftModal';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';
import { shopApi } from '../../services/shopApi';
import type { ShopItem, InventoryItem } from '../../services/shopApi';

const Shop: React.FC = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState<ShopItem[]>([]);
  const [myItems, setMyItems] = useState<string[]>([]);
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

  const loadData = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (isMountedRef.current) setLoading(true);

      const [itemsData, inventoryData] = await Promise.all([
        shopApi.getItems('avatarFrame', controller.signal),
        shopApi.getMyItems(controller.signal)
      ]);

      if (isMountedRef.current) {
        setItems(itemsData || []);
        setInventory(inventoryData || []);
        setMyItems((inventoryData || []).map((i) => i.itemId));
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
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
    loadData();
  }, [loadData]);

  const handleBuy = async (item: ShopItem) => {
    if (buying) return; // 防止并发连续点击

    setBuying(item._id);
    try {
      const res = await shopApi.buy(item._id);
      if (!isMountedRef.current) return;

      toast.success(res.message || `购买成功！获得 ${item.name}`);
      await loadData();
    } catch (error: any) {
      if (!isMountedRef.current) return;
      toast.error(error.message || '购买失败');
    } finally {
      if (isMountedRef.current) {
        setBuying(null);
      }
    }
  };

  // 打开赠送弹窗
  const handleOpenGift = (item: ShopItem) => {
    if (!myItems.includes(item._id)) {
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
      case 'legendary': return 'from-yellow-500 to-amber-600';
      case 'epic': return 'from-purple-500 to-pink-600';
      case 'rare': return 'from-blue-500 to-cyan-600';
      default: return 'from-gray-400 to-gray-500';
    }
  };

  const getRarityName = (rarity: string) => {
    switch (rarity) {
      case 'legendary': return '传说';
      case 'epic': return '史诗';
      case 'rare': return '稀有';
      default: return '普通';
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-400">加载中...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 pb-8">
      {/* 头部 */}
      <div className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white sticky top-0 z-10 shadow-md">
        <div className="px-4 py-3 flex items-center">
          <button onClick={() => navigate(-1)} className="mr-3 p-1 hover:bg-white/20 rounded-full transition">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-xl font-bold flex-1">商城</h1>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => {
            const ownedItem = inventory.find(i => i.itemId === item._id);
            const ownedCount = ownedItem ? (ownedItem.quantity || 1) : 0;
            const isOwned = ownedCount > 0;
            const canGift = isOwned && item.isGiftable !== false;

            return (
              <motion.div
                key={item._id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className={`bg-white dark:bg-gray-800 rounded-2xl overflow-hidden shadow-md hover:shadow-lg transition-all ${
                  isOwned ? 'ring-2 ring-blue-500/30' : ''
                }`}
              >
                {/* 预览图 */}
                <div className={`bg-gradient-to-br ${getRarityColor(item.rarity)} p-6 flex justify-center items-center h-40`}>
                  <AvatarFrame
                    avatarUrl="https://ui-avatars.com/api/?name=Omni&background=3b82f6&color=fff&size=128"
                    frameName={item.image}
                    size="lg"
                  />
                </div>

                {/* 信息 */}
                <div className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-semibold text-gray-800 dark:text-gray-200">{item.name}</h3>
                    <div className="flex items-center gap-1">
                      {isOwned && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400">
                          x{ownedCount}
                        </span>
                      )}
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full bg-${item.rarity === 'legendary' ? 'yellow' : item.rarity === 'epic' ? 'purple' : item.rarity === 'rare' ? 'blue' : 'gray'}-100 text-${item.rarity === 'legendary' ? 'yellow' : item.rarity === 'epic' ? 'purple' : item.rarity === 'rare' ? 'blue' : 'gray'}-700`}>
                        {getRarityName(item.rarity)}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">{item.description}</p>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <span className="text-lg">{item.currency === 'diamonds' ? '💎' : '🪙'}</span>
                      <span className="font-bold text-gray-800 dark:text-gray-200">{item.price}</span>
                    </div>

                    <div className="flex gap-2">
                      {/* 赠送按钮 */}
                      {canGift && (
                        <button
                          onClick={() => handleOpenGift(item)}
                          className="p-2 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 text-white hover:shadow-md transition active:scale-95"
                          title="赠送好友"
                        >
                          <Gift className="w-4 h-4" />
                        </button>
                      )}

                      {/* 购买按钮（支持重复购买） */}
                      <button
                        onClick={() => handleBuy(item)}
                        disabled={buying === item._id}
                        className="px-4 py-2 rounded-xl text-sm font-medium transition flex items-center gap-1 bg-gradient-to-r from-blue-500 to-cyan-600 text-white hover:shadow-md active:scale-95 hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {buying === item._id ? (
                          '购买中...'
                        ) : isOwned ? (
                          <>
                            <ShoppingBag className="w-3 h-3" />
                            再次购买
                          </>
                        ) : (
                          '购买'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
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
          loadData();
        }}
      />
    </div>
  );
};

export default Shop;
