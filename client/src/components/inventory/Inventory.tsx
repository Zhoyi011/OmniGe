import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { request } from '../../services/api';
import { 
  Search, ArrowLeft, Sparkles, Heart, Award, Check, 
  Loader2, Gift, ShieldAlert, BadgeInfo, Star, Clock, 
  ArrowUpRight, ArrowDownLeft, Send, MessageSquare, BookOpen
} from 'lucide-react';
import AvatarFrame from '../common/AvatarFrame';
import { GiftModal } from '../gift/GiftModal';
import { ProposalModal } from '../wedding/ProposalModal';
import { CoupleNestModal } from '../wedding/CoupleNestModal';


interface ShopItemDetails {
  _id: string;
  name: string;
  type: 'avatarFrame' | 'ring' | 'relationshipCard' | 'badge';
  price: number;
  currency: 'diamonds' | 'coins';
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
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


const RARITY_CONFIG = {
  legendary: {
    label: '传说',
    bg: 'from-amber-500/10 to-orange-500/10 border-amber-500/40 text-amber-500',
    glow: 'shadow-[0_0_15px_rgba(245,158,11,0.25)]',
    badge: 'bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950',
    titleColor: 'text-amber-500'
  },
  epic: {
    label: '史诗',
    bg: 'from-purple-500/10 to-fuchsia-500/10 border-purple-500/40 text-purple-400',
    glow: 'shadow-[0_0_15px_rgba(168,85,247,0.2)]',
    badge: 'bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white',
    titleColor: 'text-purple-400'
  },
  rare: {
    label: '稀有',
    bg: 'from-blue-500/10 to-cyan-500/10 border-blue-500/40 text-blue-400',
    glow: 'shadow-[0_0_15px_rgba(59,130,246,0.15)]',
    badge: 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white',
    titleColor: 'text-blue-400'
  },
  common: {
    label: '普通',
    bg: 'from-zinc-500/5 to-zinc-500/10 border-zinc-500/20 text-zinc-400',
    glow: 'shadow-none',
    badge: 'bg-zinc-600 text-zinc-200',
    titleColor: 'text-zinc-300'
  }
};

const TYPE_CONFIG: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  avatarFrame: { label: '头像框', icon: <Star className="w-3.5 h-3.5" />, color: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' },
  avatar_frame: { label: '头像框', icon: <Star className="w-3.5 h-3.5" />, color: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' },
  ring: { label: '守护戒指', icon: <Gift className="w-3.5 h-3.5" />, color: 'bg-pink-500/10 text-pink-400 border border-pink-500/20' },
  relationshipCard: { label: '结伴卡', icon: <Heart className="w-3.5 h-3.5" />, color: 'bg-rose-500/10 text-rose-400 border border-rose-500/20' },
  relationship_card: { label: '结伴卡', icon: <Heart className="w-3.5 h-3.5" />, color: 'bg-rose-500/10 text-rose-400 border border-rose-500/20' },
  badge: { label: '专属徽章', icon: <Award className="w-3.5 h-3.5" />, color: 'bg-amber-500/10 text-amber-400 border border-amber-500/20' }
};

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const Inventory: React.FC = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [receivedGifts, setReceivedGifts] = useState<GiftRecord[]>([]);
  const [sentGifts, setSentGifts] = useState<GiftRecord[]>([]);
  
  const [loading, setLoading] = useState(true);
  const [equipping, setEquipping] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'avatarFrame' | 'ring' | 'relationshipCard' | 'badge' | 'receivedGifts' | 'sentGifts'>('all');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  
  // 角色选择相关状态
  const [myPersonas, setMyPersonas] = useState<any[]>([]);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('all');
  
  // Gifting Modal State
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [giftTargetItem, setGiftTargetItem] = useState<{ id: string; name: string; image: string; price: number } | null>(null);

  // Proposal & Couple Nest Modals
  const [isProposalModalOpen, setIsProposalModalOpen] = useState(false);
  const [isCoupleNestModalOpen, setIsCoupleNestModalOpen] = useState(false);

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

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (isMountedRef.current) setLoading(true);
    try {
      await Promise.all([
        loadInventory(controller.signal),
        loadReceivedGifts(controller.signal),
        loadSentGifts(controller.signal),
        loadMyPersonas()
      ]);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.error('加载背包总数据失败:', err);
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  };

  const loadMyPersonas = async () => {
    try {
      const data = await request<any[]>('/persona/my');
      if (!isMountedRef.current) return;
      setMyPersonas(data || []);
      if (data && data.length > 0) {
        setSelectedPersonaId(data[0]._id);
      } else {
        setSelectedPersonaId('all');
      }
    } catch (error) {
      console.error('加载化身失败:', error);
    }
  };

  const loadInventory = async (signal?: AbortSignal) => {
    try {
      const data = await shopApi.getMyItems(signal);
      if (isMountedRef.current) {
        setItems(data || []);
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('加载背包失败:', error);
      if (isMountedRef.current) {
        toast.error('加载背包数据失败');
      }
    }
  };

  const loadReceivedGifts = async (signal?: AbortSignal) => {
    try {
      const data = await shopApi.getReceivedGifts(1, 50, signal);
      if (isMountedRef.current) {
        setReceivedGifts(data.gifts || []);
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('加载收到的礼物失败:', error);
    }
  };

  const loadSentGifts = async (signal?: AbortSignal) => {
    try {
      const data = await shopApi.getSentGifts(1, 50, signal);
      if (isMountedRef.current) {
        setSentGifts(data.gifts || []);
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('加载送出的礼物失败:', error);
    }
  };

  const handleEquip = async (item: InventoryItem) => {
    if (equipping) return;
    setEquipping(item._id);
    try {
      const res = await shopApi.equip({ 
        inventoryId: item._id, 
        itemId: item.itemId,
        personaId: selectedPersonaId === 'all' ? undefined : selectedPersonaId
      });
      
      if (!isMountedRef.current) return;
      toast.success(res.message || (selectedPersonaId === 'all' ? `已同步装备 ${item.itemName} 到所有角色` : `已装备 ${item.itemName}`));
      await loadInventory();
      if (selectedItem && selectedItem._id === item._id) {
        setSelectedItem(prev => prev ? { ...prev, isEquipped: true } : null);
      }
      window.dispatchEvent(new Event('personaChanged'));
      setTimeout(() => {
        window.location.reload();
      }, 800);
    } catch (error: any) {
      if (!isMountedRef.current) return;
      toast.error(error.message || '装备失败');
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
      const res = await shopApi.unequip({ 
        inventoryId: item._id, 
        itemId: item.itemId, 
        itemType: item.itemType,
        personaId: selectedPersonaId === 'all' ? undefined : selectedPersonaId
      });
      
      if (!isMountedRef.current) return;
      toast.success(res.message || (selectedPersonaId === 'all' ? `已从所有角色中卸下 ${item.itemName}` : `已卸下 ${item.itemName}`));
      await loadInventory();
      if (selectedItem && selectedItem._id === item._id) {
        setSelectedItem(prev => prev ? { ...prev, isEquipped: false } : null);
      }
      window.dispatchEvent(new Event('personaChanged'));
      setTimeout(() => {
        window.location.reload();
      }, 800);
    } catch (error: any) {
      if (!isMountedRef.current) return;
      toast.error(error.message || '卸下失败');
    } finally {
      if (isMountedRef.current) {
        setEquipping(null);
      }
    }
  };

  const openGiftModal = (item: InventoryItem) => {
    setGiftTargetItem({
      id: item.itemId,
      name: item.itemName,
      image: item.itemImage,
      price: item.shopItem?.price || 0
    });
    setIsGiftModalOpen(true);
  };

  // 标准化分类名称
  const getNormalizedType = (type: string): string => {
    if (type === 'avatar_frame' || type === 'avatarFrame') return 'avatarFrame';
    if (type === 'relationship_card' || type === 'relationshipCard') return 'relationshipCard';
    return type;
  };

  const filteredItems = useMemo(() => {
    return items.filter(item => {
      const matchesSearch = 
        item.itemName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.description && item.description.toLowerCase().includes(searchTerm.toLowerCase()));
      
      const normType = getNormalizedType(item.itemType);
      const matchesTab = activeTab === 'all' || normType === activeTab;
      
      return matchesSearch && matchesTab;
    });
  }, [items, searchTerm, activeTab]);

  // 格式化时间
  const formatTime = (timeStr: string) => {
    const d = new Date(timeStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-zinc-400 gap-4">
        <Loader2 className="w-10 h-10 text-blue-500 animate-spin" />
        <p className="text-sm font-semibold tracking-wide text-zinc-300">正在整理您的精美背包中...</p>
      </div>
    );
  }

  const isGiftTab = activeTab === 'receivedGifts' || activeTab === 'sentGifts';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-200 pb-16 flex flex-col font-sans select-none overflow-x-hidden">
      {/* 头部导航 */}
      <div className="sticky top-0 z-30 bg-zinc-900/90 backdrop-blur-md border-b border-zinc-800/80 px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <button 
            onClick={() => navigate(-1)} 
            className="p-2 hover:bg-zinc-800 rounded-2xl text-zinc-400 hover:text-zinc-100 transition duration-200 active:scale-95 border border-zinc-800"
            id="back-to-shop-or-home"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-black text-zinc-100 flex items-center gap-2">
              <span>🎒</span> 我的阁楼背包
            </h1>
            <p className="text-xs text-zinc-500">自适应多端排版 • 珍宝与礼物流转中心</p>
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          <button 
            onClick={() => navigate('/shop')} 
            className="text-xs px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-90 text-white font-bold transition shadow-lg shadow-blue-500/10 active:scale-95"
          >
            去商城 🛒
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto w-full px-4 py-5 flex-1 flex flex-col gap-5">
        
        {/* 搜索栏和分类切换 (Bento Layout Header) */}
        <div className="flex flex-col xl:flex-row gap-4 items-stretch xl:items-center bg-zinc-900/40 p-4 rounded-3xl border border-zinc-900/80">
          {!isGiftTab && (
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-zinc-500" />
              <input
                type="text"
                placeholder="在拥有的海量奇珍异宝中搜索..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-blue-500/50 focus:ring-2 focus:ring-blue-500/10 transition-all"
              />
            </div>
          )}
          
          {/* 分类快捷标签 */}
          <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1 xl:pb-0 scroll-smooth">
            {(['all', 'avatarFrame', 'ring', 'relationshipCard', 'badge', 'receivedGifts', 'sentGifts'] as const).map((tab) => {
              let count = 0;
              if (tab === 'receivedGifts') count = receivedGifts.length;
              else if (tab === 'sentGifts') count = sentGifts.length;
              else count = items.filter(i => tab === 'all' || getNormalizedType(i.itemType) === tab).length;

              const labels = {
                all: '全部宝物',
                avatarFrame: '头像框',
                ring: '戒指',
                relationshipCard: '结伴卡',
                badge: '徽章',
                receivedGifts: '🎁 收到的礼物',
                sentGifts: '📤 送出的礼物'
              };
              const isSelected = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setSelectedItem(null);
                  }}
                  className={`text-xs px-4 py-2 rounded-xl border font-bold transition flex items-center gap-2 flex-shrink-0 active:scale-95 ${
                    isSelected
                      ? 'bg-blue-500/15 border-blue-500/30 text-blue-400 shadow-md shadow-blue-500/5'
                      : 'bg-zinc-950 border-zinc-850 hover:border-zinc-800 text-zinc-400 hover:text-zinc-300'
                  }`}
                >
                  <span>{labels[tab]}</span>
                  <span className={`text-[9px] px-2 py-0.5 rounded-full font-black ${isSelected ? 'bg-blue-500/20 text-blue-300' : 'bg-zinc-850 text-zinc-500'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 主列表和侧边详情预览 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start flex-1">
          
          {/* 左侧：列表展示区域 */}
          <div className="lg:col-span-8 flex flex-col gap-4">
            
            {/* 1. 正常的物品背包列表 */}
            {!isGiftTab && (
              filteredItems.length === 0 ? (
                <div className="bg-zinc-900/20 border border-dashed border-zinc-850 rounded-3xl p-12 flex flex-col items-center justify-center text-center text-zinc-500 gap-4">
                  <div className="w-16 h-16 rounded-full bg-zinc-900/80 flex items-center justify-center text-3xl shadow border border-zinc-800">
                    🎒
                  </div>
                  <div className="space-y-1">
                    <p className="text-base font-bold text-zinc-300">背包空空如也</p>
                    <p className="text-xs text-zinc-600 max-w-sm">您尚未拥有此类型的限时或永久道具。快去时空商城挑选精美装扮吧！</p>
                  </div>
                  <button 
                    onClick={() => navigate('/shop')}
                    className="text-xs px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold transition active:scale-95 shadow-md shadow-blue-600/15"
                  >
                    去万物商城逛逛
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {filteredItems.map((item) => {
                    const rarity = item.shopItem?.rarity || 'common';
                    const conf = RARITY_CONFIG[rarity];
                    const normType = getNormalizedType(item.itemType);
                    const typeConf = TYPE_CONFIG[normType] || { label: '道具', icon: <Star className="w-3.5 h-3.5" />, color: 'bg-zinc-800 text-zinc-400 border border-zinc-700/50' };
                    const isSelected = selectedItem?._id === item._id;

                    return (
                      <motion.div
                        key={item._id}
                        layoutId={`item-card-${item._id}`}
                        onClick={() => setSelectedItem(item)}
                        className={`relative bg-zinc-900/60 rounded-2xl border transition-all duration-300 cursor-pointer overflow-hidden flex flex-col select-none group hover:-translate-y-1 hover:shadow-lg ${conf.glow} ${
                          isSelected 
                            ? 'border-blue-500 ring-2 ring-blue-500/20 bg-zinc-900/90' 
                            : item.isEquipped 
                              ? 'border-emerald-500/40 bg-zinc-900/40' 
                              : 'border-zinc-850 hover:border-zinc-750 bg-zinc-900/30'
                        }`}
                      >
                        {/* 数量角标 */}
                        {item.quantity > 1 && (
                          <div className="absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-lg bg-zinc-950/90 backdrop-blur-md border border-zinc-800 text-[10px] font-black text-zinc-300 shadow">
                            x{item.quantity}
                          </div>
                        )}

                        {/* 装备角标 */}
                        {item.isEquipped && (
                          <div className="absolute top-2.5 left-2.5 z-10 px-2.5 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-500/30 text-[10px] font-black text-emerald-400 flex items-center gap-1 shadow">
                            <Check className="w-3 h-3" /> 已装备
                          </div>
                        )}

                        {/* 图片预览区域 */}
                        <div className={`p-5 h-32 flex items-center justify-center bg-gradient-to-b ${conf.bg} border-b border-zinc-850/80 relative overflow-hidden`}>
                          <div className="absolute inset-0 bg-radial-gradient from-white/5 to-transparent pointer-events-none" />
                          {item.itemImage ? (
                            <img
                              src={item.itemImage}
                              alt={item.itemName}
                              className={`w-18 h-18 object-contain filter drop-shadow-[0_6px_16px_rgba(0,0,0,0.6)] group-hover:scale-110 transition-transform duration-300 ${normType === 'avatarFrame' ? 'rounded-full' : ''}`}
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="text-4xl filter drop-shadow">📦</div>
                          )}
                        </div>

                        {/* 信息区域 */}
                        <div className="p-4 flex-1 flex flex-col gap-3">
                          <div className="space-y-1">
                            <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-extrabold w-max flex items-center gap-0.5 ${conf.badge}`}>
                              {conf.label}
                            </span>
                            <h3 className="font-extrabold text-sm text-zinc-100 group-hover:text-white truncate">
                              {item.itemName}
                            </h3>
                          </div>

                          <div className="flex items-center gap-1.5 mt-auto">
                            <span className={`text-[9px] px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 ${typeConf.color}`}>
                              {typeConf.icon}
                              <span>{typeConf.label}</span>
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )
            )}

            {/* 2. 我收到的礼物列表 */}
            {activeTab === 'receivedGifts' && (
              receivedGifts.length === 0 ? (
                <div className="bg-zinc-900/20 border border-dashed border-zinc-850 rounded-3xl p-12 flex flex-col items-center justify-center text-center text-zinc-500 gap-4">
                  <div className="w-16 h-16 rounded-full bg-zinc-900/80 flex items-center justify-center text-3xl border border-zinc-800">
                    💝
                  </div>
                  <p className="text-sm font-bold text-zinc-300">您还没有收到过礼物</p>
                  <p className="text-xs text-zinc-600 max-w-xs">快跟好友互动建立深厚的羁绊，在大厅和阁楼中赠送彼此珍藏吧！</p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {receivedGifts.map((gift) => (
                    <div 
                      key={gift._id}
                      className="bg-zinc-900/40 border border-zinc-850 hover:border-zinc-800 rounded-2xl p-5 flex flex-col sm:flex-row gap-4 items-start sm:items-center transition duration-200"
                    >
                      {/* 赠送者头像 */}
                      <div className="flex-shrink-0 flex items-center gap-3">
                        <AvatarFrame
                          avatarUrl={gift.fromPersonaId?.avatar || ''}
                          frameName={getFrameNameFromUrl(gift.fromPersonaId?.avatarFrame)}
                          size="md"
                        />
                        <div className="sm:hidden">
                          <p className="font-black text-sm text-zinc-100">
                            {gift.fromPersonaId?.displayName || gift.fromPersonaId?.name || '未知化身'}
                          </p>
                          <p className="text-[10px] text-zinc-500">{formatTime(gift.createdAt)}</p>
                        </div>
                      </div>

                      {/* 礼物核心详情与消息 */}
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="hidden sm:flex items-center justify-between">
                          <h4 className="font-black text-sm text-zinc-100">
                            来自 {gift.fromPersonaId?.displayName || gift.fromPersonaId?.name || '神秘人'}
                          </h4>
                          <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatTime(gift.createdAt)}
                          </span>
                        </div>

                        {/* 留言气泡 */}
                        <div className="relative bg-zinc-950/60 p-3 rounded-2xl border border-zinc-850/60 text-xs text-zinc-300 leading-relaxed italic">
                          "{gift.message || '愿此星河珍物，常伴汝身。'}"
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-pink-500/10 text-pink-400 border border-pink-500/20 font-bold flex items-center gap-1">
                            <Heart className="w-3 h-3 fill-pink-500/25" /> 守护值 +{gift.guardValue}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-400 font-bold">
                            物品: {gift.itemName}
                          </span>
                        </div>
                      </div>

                      {/* 礼物缩略图 */}
                      <div className="flex-shrink-0 w-16 h-16 bg-zinc-950/60 rounded-2xl border border-zinc-850 flex items-center justify-center p-2 self-end sm:self-center">
                        <img 
                          src={gift.itemId?.image || '/placeholder.png'} 
                          alt={gift.itemName}
                          className="w-12 h-12 object-contain filter drop-shadow"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = 'https://ui-avatars.com/api/?name=G&background=27272a&color=fff';
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {/* 3. 我送出的礼物列表 */}
            {activeTab === 'sentGifts' && (
              sentGifts.length === 0 ? (
                <div className="bg-zinc-900/20 border border-dashed border-zinc-850 rounded-3xl p-12 flex flex-col items-center justify-center text-center text-zinc-500 gap-4">
                  <div className="w-16 h-16 rounded-full bg-zinc-900/80 flex items-center justify-center text-3xl border border-zinc-800">
                    📤
                  </div>
                  <p className="text-sm font-bold text-zinc-300">您还没有送出过礼物</p>
                  <p className="text-xs text-zinc-600 max-w-xs">赠人玫瑰，手有余香。大厅购买好礼后，可以在背包中选择赠送给好友！</p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {sentGifts.map((gift) => (
                    <div 
                      key={gift._id}
                      className="bg-zinc-900/40 border border-zinc-850 hover:border-zinc-800 rounded-2xl p-5 flex flex-col sm:flex-row gap-4 items-start sm:items-center transition duration-200"
                    >
                      {/* 接收者头像 */}
                      <div className="flex-shrink-0 flex items-center gap-3">
                        <AvatarFrame
                          avatarUrl={gift.toPersonaId?.avatar || ''}
                          frameName={getFrameNameFromUrl(gift.toPersonaId?.avatarFrame)}
                          size="md"
                        />
                        <div className="sm:hidden">
                          <p className="font-black text-sm text-zinc-100">
                            {gift.toPersonaId?.displayName || gift.toPersonaId?.name || '未知化身'}
                          </p>
                          <p className="text-[10px] text-zinc-500">{formatTime(gift.createdAt)}</p>
                        </div>
                      </div>

                      {/* 礼物核心详情与消息 */}
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="hidden sm:flex items-center justify-between">
                          <h4 className="font-black text-sm text-zinc-100 flex items-center gap-1.5">
                            <span>赠予</span> 
                            <span className="text-pink-400">{gift.toPersonaId?.displayName || gift.toPersonaId?.name || '神秘好友'}</span>
                          </h4>
                          <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatTime(gift.createdAt)}
                          </span>
                        </div>

                        {/* 寄语 */}
                        <div className="relative bg-zinc-950/40 p-3 rounded-2xl border border-zinc-850/40 text-xs text-zinc-400 leading-relaxed">
                          💌 "{gift.message || '愿此星河珍物，常伴汝身。'}"
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-500 border border-amber-500/20 font-bold flex items-center gap-1">
                            <span>💎</span> 消耗 {gift.diamondCost} 钻石
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20 font-bold">
                            助增守护 +{gift.guardValue}
                          </span>
                        </div>
                      </div>

                      {/* 礼物缩略图 */}
                      <div className="flex-shrink-0 w-16 h-16 bg-zinc-950/60 rounded-2xl border border-zinc-850 flex items-center justify-center p-2 self-end sm:self-center">
                        <img 
                          src={gift.itemId?.image || '/placeholder.png'} 
                          alt={gift.itemName}
                          className="w-12 h-12 object-contain filter drop-shadow"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = 'https://ui-avatars.com/api/?name=G&background=27272a&color=fff';
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

          </div>

          {/* 右侧：高保真珍宝详情 & 交互面板 (Bento Right Column) */}
          <div className="lg:col-span-4 lg:sticky lg:top-24 space-y-4">
            <AnimatePresence mode="wait">
              {selectedItem ? (
                <motion.div
                  key={selectedItem._id}
                  initial={{ opacity: 0, scale: 0.96, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: -10 }}
                  className="bg-zinc-900 border border-zinc-850 rounded-3xl overflow-hidden shadow-2xl"
                >
                  {/* 精美稀有度主背景 */}
                  <div className={`p-8 flex flex-col items-center justify-center bg-gradient-to-b ${RARITY_CONFIG[selectedItem.shopItem?.rarity || 'common'].bg} border-b border-zinc-850 relative min-h-[190px]`}>
                    <div className="absolute inset-0 bg-radial-gradient from-white/5 to-transparent pointer-events-none" />
                    
                    {selectedItem.itemImage ? (
                      <img
                        src={selectedItem.itemImage}
                        alt={selectedItem.itemName}
                        className="w-24 h-24 object-contain filter drop-shadow-[0_8px_24px_rgba(0,0,0,0.65)] hover:scale-105 transition-transform"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="text-6xl">📦</div>
                    )}

                    <span className={`absolute bottom-3.5 right-3.5 text-[10px] px-2.5 py-0.5 rounded-lg font-black shadow ${RARITY_CONFIG[selectedItem.shopItem?.rarity || 'common'].badge}`}>
                      {RARITY_CONFIG[selectedItem.shopItem?.rarity || 'common'].label}
                    </span>
                  </div>

                  {/* 详细文字介绍 */}
                  <div className="p-6 flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-lg font-extrabold ${TYPE_CONFIG[getNormalizedType(selectedItem.itemType)]?.color || 'bg-zinc-850 text-zinc-400 border border-zinc-700/50'}`}>
                          {TYPE_CONFIG[getNormalizedType(selectedItem.itemType)]?.label || '常规'}
                        </span>
                        {selectedItem.isEquipped && (
                          <span className="text-[10px] px-2.5 py-0.5 rounded-lg font-black bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            正在装备中
                          </span>
                        )}
                        {selectedItem.shopItem?.isGiftable && (
                          <span className="text-[10px] px-2.5 py-0.5 rounded-lg font-black bg-pink-500/10 text-pink-400 border border-pink-500/20">
                            支持赠予
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-black text-zinc-100 tracking-wide">
                        {selectedItem.itemName}
                      </h2>
                    </div>

                    <div className="bg-zinc-950/70 rounded-2xl p-4 border border-zinc-850 text-xs text-zinc-400 leading-relaxed">
                      {selectedItem.description || '这是万物阁收纳的高级仙珍。请在对话页面、时空语音房或聊天气泡中自由地展现它独特的时空华芒！'}
                    </div>

                    {/* 属性网格 */}
                    <div className="grid grid-cols-2 gap-3 text-center text-xs">
                      <div className="bg-zinc-950/40 rounded-xl p-3 border border-zinc-900">
                        <p className="text-[10px] text-zinc-500 font-bold">拥有数量</p>
                        <p className="font-black text-sm text-zinc-300 mt-1">{selectedItem.quantity} 件</p>
                      </div>
                      <div className="bg-zinc-950/40 rounded-xl p-3 border border-zinc-900">
                        <p className="text-[10px] text-zinc-500 font-bold">流转限制</p>
                        <p className="font-black text-sm text-zinc-300 mt-1">
                          {selectedItem.shopItem?.isGiftable ? '随时可赠送' : '专属绑定'}
                        </p>
                      </div>
                    </div>

                    {/* 选择装备对象 / 动作对象 */}
                    {selectedItem.itemType !== 'badge' && (
                      <div className="space-y-2 bg-zinc-950/60 p-3.5 rounded-2xl border border-zinc-900/80 shadow-inner">
                        <label className="text-[10px] text-zinc-500 font-black tracking-wider uppercase block">
                          🎯 选择装备对象 (Select Target)
                        </label>
                        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
                          {myPersonas.map((p) => (
                            <button
                              key={p._id}
                              onClick={() => setSelectedPersonaId(p._id)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition flex-shrink-0 active:scale-95 ${
                                selectedPersonaId === p._id
                                  ? 'bg-blue-600/10 border-blue-500/80 text-blue-400'
                                  : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:text-zinc-300'
                              }`}
                            >
                              <img src={p.avatar} alt={p.displayName || p.name} className="w-5 h-5 rounded-full object-cover border border-zinc-700" />
                              <span>{p.displayName || p.name}</span>
                            </button>
                          ))}
                          <button
                            onClick={() => setSelectedPersonaId('all')}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold transition flex-shrink-0 active:scale-95 ${
                              selectedPersonaId === 'all'
                                ? 'bg-purple-600/10 border-purple-500/80 text-purple-400'
                                : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:text-zinc-300'
                            }`}
                          >
                            <span>🌟</span>
                            <span>同步全部角色</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 动作按键组 */}
                    <div className="flex flex-col gap-2 pt-2">
                      {/* 如果选中的是戒指，增加使用戒指求婚的极炫高亮按钮 */}
                      {(selectedItem.itemType === 'ring' || selectedItem.itemType === 'wedding_ring' || getNormalizedType(selectedItem.itemType) === 'ring') && (
                        <button
                          onClick={() => setIsProposalModalOpen(true)}
                          className="w-full py-3 rounded-2xl text-xs font-black tracking-wide transition flex items-center justify-center gap-1.5 bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:opacity-90 text-white shadow-lg shadow-pink-500/25 border border-pink-300/40 active:scale-[0.98]"
                        >
                          <Heart className="w-4 h-4 fill-white animate-pulse" />
                          <span>💍 使用戒指求婚 (绑定 CP 小窝)</span>
                        </button>
                      )}

                      <button
                        onClick={() => selectedItem.isEquipped ? handleUnequip(selectedItem) : handleEquip(selectedItem)}
                        disabled={equipping === selectedItem._id || selectedItem.itemType === 'badge'}
                        className={`w-full py-3 rounded-2xl text-xs font-black tracking-wide transition flex items-center justify-center gap-1.5 active:scale-[0.98] ${
                          selectedItem.itemType === 'badge'
                            ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed border border-zinc-750'
                            : selectedItem.isEquipped
                              ? 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-zinc-700/80 shadow-md shadow-zinc-900/10'
                              : 'bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-lg shadow-blue-600/15'
                        }`}
                      >
                        {equipping === selectedItem._id ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-zinc-200" />
                            <span>同步至多端角色...</span>
                          </>
                        ) : selectedItem.itemType === 'badge' ? (
                          '此勋章已佩戴在身上'
                        ) : selectedItem.isEquipped ? (
                          '卸下装扮'
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 text-yellow-300 fill-yellow-300/15 animate-pulse" />
                            <span>装备此物</span>
                          </>
                        )}
                      </button>

                      {/* 赠送按钮 */}
                      {selectedItem.shopItem?.isGiftable !== false && (
                        <button
                          onClick={() => openGiftModal(selectedItem)}
                          className="w-full py-3 rounded-2xl text-xs font-black tracking-wide transition flex items-center justify-center gap-1.5 bg-gradient-to-r from-pink-500/10 to-purple-600/10 hover:from-pink-500/20 hover:to-purple-600/20 border border-pink-500/30 hover:border-pink-500/50 text-pink-400 active:scale-[0.98]"
                        >
                          <Send className="w-4 h-4" />
                          <span>赠予阁友</span>
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              ) : (
                <div className="hidden lg:flex flex-col items-center justify-center p-8 text-center bg-zinc-900/15 border border-dashed border-zinc-850 rounded-3xl min-h-[350px] text-zinc-500 gap-3">
                  <div className="w-12 h-12 bg-zinc-900/80 rounded-full flex items-center justify-center text-xl text-zinc-400 border border-zinc-800 shadow animate-bounce">
                    📦
                  </div>
                  <p className="text-xs font-black text-zinc-400">选择物品查看仙珍详情</p>
                  <p className="text-[11px] text-zinc-600 leading-relaxed max-w-xs">
                    点击左侧拥有的物品，可快捷调取其背景说明、流转规则，并实时配置装扮或一键赠送。
                  </p>
                </div>
              )}
            </AnimatePresence>
          </div>
          
        </div>

      </div>

      {/* Gifting Modal */}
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

      {/* Proposal Modal */}
      {isProposalModalOpen && (
        <ProposalModal
          isOpen={isProposalModalOpen}
          onClose={() => setIsProposalModalOpen(false)}
          ringItem={selectedItem}
          onSuccess={() => {
            loadData();
            setIsCoupleNestModalOpen(true);
          }}
        />
      )}

      {/* Couple Nest Modal */}
      {isCoupleNestModalOpen && (
        <CoupleNestModal
          isOpen={isCoupleNestModalOpen}
          onClose={() => setIsCoupleNestModalOpen(false)}
        />
      )}
    </div>
  );
};

export default Inventory;
