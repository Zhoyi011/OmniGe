// client/src/components/emoji/EmojiPicker.tsx
import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import EmojiPickerReact, { Theme } from 'emoji-picker-react';
import {
  X,
  Search,
  Star,
  Grid3x3,
  Plus,
  FolderPlus,
  Trash2,
  ChevronLeft,
  Settings,
  Smile,
  Sticker,
} from 'lucide-react';
import {
  getMyEmojis,
  getFrequentEmojis,
  getFavoriteEmojis,
  getCategories,
  createCategory,
  updateEmoji,
  deleteEmoji,
  searchEmojis,
  incrementEmojiUse,
  type EmojiType,
  type EmojiCategoryType,
} from '../../services/emojiApi';
import toast from 'react-hot-toast';

export type UnifiedPickerMainTab = 'unicode' | 'stickers';
export type StickerSubTab = 'my' | 'frequent' | 'favorite';

interface EmojiPickerProps {
  onSelect: (emojiUrl: string, emojiId: string) => void;
  onSelectUnicodeEmoji?: (emoji: string) => void;
  onClose: () => void;
  position?: 'top' | 'bottom';
  initialMode?: UnifiedPickerMainTab;
  isMobile?: boolean;
  compact?: boolean;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onSelectUnicodeEmoji,
  onClose,
  position = 'bottom',
  initialMode = 'unicode',
  isMobile = false,
  compact = false,
}) => {
  const navigate = useNavigate();
  const [mainTab, setMainTab] = useState<UnifiedPickerMainTab>(initialMode);
  const [stickerTab, setStickerTab] = useState<StickerSubTab>('my');
  const [emojis, setEmojis] = useState<EmojiType[]>([]);
  const [categories, setCategories] = useState<EmojiCategoryType[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<EmojiType[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasLoadedStickersOnce, setHasLoadedStickersOnce] = useState(false);
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    emoji: EmojiType;
    x: number;
    y: number;
  } | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false
  );

  const [mobileBodyHeight, setMobileBodyHeight] = useState<number>(() =>
    typeof window !== 'undefined'
      ? Math.min(340, Math.max(210, window.innerHeight - 230))
      : 300
  );

  const pickerRef = useRef<HTMLDivElement>(null);

  // Reactively sync light/dark theme with OmniGe root document class
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  // Keep mobile height comfortably within visual viewport
  useEffect(() => {
    if (!isMobile || typeof window === 'undefined') return;
    const handleResize = () => {
      setMobileBodyHeight(Math.min(340, Math.max(210, window.innerHeight - 230)));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMobile]);

  const loadCategories = async () => {
    try {
      const data = await getCategories();
      setCategories(data.categories);
    } catch (error) {
      console.error('加载分组失败:', error);
    }
  };

  const loadEmojis = async () => {
    setLoading(true);
    try {
      if (stickerTab === 'my') {
        const data = await getMyEmojis({
          categoryId: selectedCategory,
          limit: 100,
          sortBy: 'recent',
        });
        setEmojis(data.emojis);
      } else if (stickerTab === 'frequent') {
        const data = await getFrequentEmojis();
        setEmojis(data.emojis);
      } else {
        const data = await getFavoriteEmojis();
        setEmojis(data.emojis);
      }
      setHasLoadedStickersOnce(true);
    } catch (error) {
      console.error('加载表情失败:', error);
    } finally {
      setLoading(false);
    }
  };

  // Load stickers on demand when viewing stickers tab (or refresh on sub-tab/category switch)
  useEffect(() => {
    if (mainTab !== 'stickers') return;
    let cancelled = false;
    const fetchStickersAndCategories = async () => {
      try {
        const [catRes, emojiRes] = await Promise.all([
          getCategories().catch(() => null),
          stickerTab === 'my'
            ? getMyEmojis({
                categoryId: selectedCategory,
                limit: 100,
                sortBy: 'recent',
              })
            : stickerTab === 'frequent'
            ? getFrequentEmojis()
            : getFavoriteEmojis(),
        ]);
        if (cancelled) return;
        if (catRes) setCategories(catRes.categories);
        setEmojis(emojiRes.emojis);
        setHasLoadedStickersOnce(true);
      } catch (error) {
        console.error('加载表情失败:', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchStickersAndCategories();
    return () => {
      cancelled = true;
    };
  }, [mainTab, stickerTab, selectedCategory]);

  // Escape key closes panel cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showCreateCategory) {
          setShowCreateCategory(false);
        } else if (contextMenu) {
          setContextMenu(null);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [contextMenu, onClose, showCreateCategory]);

  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.trim().length > 0) {
      setIsSearching(true);
      try {
        const data = await searchEmojis(query);
        setSearchResults(data.emojis);
      } catch (error) {
        console.error('搜索失败:', error);
      }
    } else {
      setIsSearching(false);
      setSearchResults([]);
    }
  };

  const handleSelectSticker = async (emoji: EmojiType) => {
    try {
      await incrementEmojiUse(emoji._id);
    } catch (error) {
      console.error('更新使用次数失败:', error);
    }
    onSelect(emoji.url, emoji._id);
    onClose();
  };

  const handleToggleFavorite = async (emoji: EmojiType, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await updateEmoji(emoji._id, { isFavorite: !emoji.isFavorite });
      if (stickerTab === 'favorite' && emoji.isFavorite) {
        setEmojis((prev) => prev.filter((item) => item._id !== emoji._id));
      } else {
        setEmojis((prev) =>
          prev.map((item) =>
            item._id === emoji._id ? { ...item, isFavorite: !item.isFavorite } : item
          )
        );
      }
      if (stickerTab === 'my') void loadEmojis();
    } catch (error) {
      console.error('更新收藏失败:', error);
    }
  };

  const handleDelete = async (emoji: EmojiType) => {
    try {
      await deleteEmoji(emoji._id);
      setEmojis((prev) => prev.filter((item) => item._id !== emoji._id));
      setContextMenu(null);
    } catch (error) {
      console.error('删除失败:', error);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    if (newCategoryName.length > 20) {
      toast.error('分组名称不能超过20个字符');
      return;
    }
    try {
      await createCategory(newCategoryName.trim());
      await loadCategories();
      setNewCategoryName('');
      setShowCreateCategory(false);
    } catch (error) {
      console.error('创建分组失败:', error);
      toast.error('创建失败，分组名可能已存在');
    }
  };

  const handleMoveToCategory = async (emoji: EmojiType, categoryId: string | null) => {
    try {
      await updateEmoji(emoji._id, { categoryId });
      setEmojis((prev) => prev.filter((item) => item._id !== emoji._id));
      setContextMenu(null);
    } catch (error) {
      console.error('移动失败:', error);
    }
  };

  const displayEmojis = isSearching ? searchResults : emojis;
  const clampedMenuX =
    contextMenu && typeof window !== 'undefined'
      ? Math.min(contextMenu.x, Math.max(12, window.innerWidth - 150))
      : contextMenu?.x || 0;
  const clampedMenuY =
    contextMenu && typeof window !== 'undefined'
      ? Math.min(contextMenu.y, Math.max(12, window.innerHeight - 170))
      : contextMenu?.y || 0;

  const containerClasses = isMobile
    ? 'fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-w-[calc(100vw-1rem)] max-h-[min(450px,calc(100dvh-5.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] flex flex-col z-[9999] rounded-2xl shadow-2xl overflow-hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 pb-[env(safe-area-inset-bottom)]'
    : compact
    ? 'w-full max-h-[340px] flex flex-col rounded-2xl shadow-xl overflow-hidden bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80'
    : 'w-[min(360px,calc(100vw-2rem))] flex flex-col rounded-2xl shadow-2xl overflow-hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800';

  const desktopPositionStyle = !isMobile
    ? compact
      ? { bottom: '100%', marginBottom: '8px', left: '8px', right: '8px', width: 'auto' }
      : position === 'bottom'
      ? { bottom: '100%', marginBottom: '8px', left: 0 }
      : { top: '100%', marginTop: '8px', left: 0 }
    : undefined;

  return (
    <motion.div
      ref={pickerRef}
      data-unified-ui="true"
      initial={{ opacity: 0, y: position === 'bottom' ? 14 : -14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: position === 'bottom' ? 14 : -14, scale: 0.96 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className={`${!isMobile ? 'absolute z-50 ' : ''}${containerClasses}`}
      style={desktopPositionStyle}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 统一顶栏：Emoji / 我的表情包 切换 + 管理与关闭 */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80">
        <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-200/70 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/80">
          <button
            type="button"
            onClick={() => setMainTab('unicode')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
              mainTab === 'unicode'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Smile className="w-3.5 h-3.5 shrink-0" />
            <span>Emoji</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('stickers')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
              mainTab === 'stickers'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sticker className="w-3.5 h-3.5 shrink-0" />
            <span>我的表情包</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              navigate('/emojis');
              onClose();
            }}
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="管理我的表情包"
            aria-label="管理我的表情包"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="关闭"
            aria-label="关闭表情面板"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 主内容区 */}
      {mainTab === 'unicode' ? (
        <div
          className="flex-1 min-h-0 overflow-hidden [&_.EmojiPickerReact]:!border-0 [&_.EmojiPickerReact]:!rounded-none [&_.EmojiPickerReact]:!bg-transparent [&_.epr-body]:!scrollbar-thin"
        >
          <EmojiPickerReact
            onEmojiClick={(emojiData) => {
              onSelectUnicodeEmoji?.(emojiData.emoji);
            }}
            theme={isDark ? Theme.DARK : Theme.LIGHT}
            width="100%"
            height={isMobile ? mobileBodyHeight : compact ? 250 : 330}
            searchPlaceholder="搜索 Emoji..."
            previewConfig={{ showPreview: false }}
            lazyLoadEmojis
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* 表情包二级分类：我的 / 常用 / 收藏 */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200/60 dark:border-slate-800/80">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setStickerTab('my');
                  setIsSearching(false);
                  setSearchQuery('');
                }}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  stickerTab === 'my'
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                我的
              </button>
              <button
                type="button"
                onClick={() => {
                  setStickerTab('frequent');
                  setIsSearching(false);
                  setSearchQuery('');
                }}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  stickerTab === 'frequent'
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                常用
              </button>
              <button
                type="button"
                onClick={() => {
                  setStickerTab('favorite');
                  setIsSearching(false);
                  setSearchQuery('');
                }}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1 cursor-pointer ${
                  stickerTab === 'favorite'
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Star className="w-3 h-3" />
                <span>收藏</span>
              </button>
            </div>

            {stickerTab === 'my' && !isSearching && (
              <button
                type="button"
                onClick={() => setShowCreateCategory(true)}
                className="min-h-[30px] px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1 cursor-pointer"
                title="新建分组"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>分组</span>
              </button>
            )}
          </div>

          {/* 搜索栏 */}
          <div className="shrink-0 px-3 py-2 border-b border-slate-200/60 dark:border-slate-800/80">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="搜索我的表情包..."
                value={searchQuery}
                onChange={(e) => void handleSearch(e.target.value)}
                className="w-full min-h-[36px] bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 rounded-xl py-1.5 pl-8 pr-3 text-base sm:text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
              />
            </div>
          </div>

          {/* 分组栏 */}
          {stickerTab === 'my' && !isSearching && categories.length > 0 && (
            <div className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 border-b border-slate-200/60 dark:border-slate-800/80 overflow-x-auto">
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === null
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                全部
              </button>
              {categories.map((cat) => (
                <button
                  type="button"
                  key={cat._id}
                  onClick={() => setSelectedCategory(cat._id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    selectedCategory === cat._id
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}

          {/* 表情包网格 */}
          <div
            className={
              isMobile
                ? 'flex-1 min-h-0 overflow-y-auto p-3'
                : compact
                ? 'h-[190px] overflow-y-auto p-2.5'
                : 'h-[236px] overflow-y-auto p-3'
            }
          >
            {loading && !hasLoadedStickersOnce ? (
              <div className="flex items-center justify-center h-full min-h-[160px]">
                <div className="animate-spin rounded-full h-6 w-6 border-2 border-sky-500 border-t-transparent" />
              </div>
            ) : displayEmojis.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[160px] text-center px-4">
                <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mb-2.5">
                  <Grid3x3 className="w-5 h-5" />
                </div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {isSearching
                    ? '没有找到匹配的表情包'
                    : stickerTab === 'my'
                    ? '还没有自定义表情包'
                    : stickerTab === 'frequent'
                    ? '暂无常用表情包记录'
                    : '暂无收藏的表情包'}
                </p>
                {!isSearching && (
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/emojis');
                      onClose();
                    }}
                    className="mt-3 min-h-[34px] px-3.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    前往表情工坊上传 / 管理
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
                {displayEmojis.map((emoji) => (
                  <div
                    key={emoji._id}
                    className="relative group aspect-square rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-transparent hover:border-sky-400/60 hover:bg-sky-50/70 dark:hover:bg-sky-900/20 flex items-center justify-center p-1 cursor-pointer transition-all"
                    onClick={() => void handleSelectSticker(emoji)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ emoji, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <img
                      src={emoji.url}
                      alt="自定义表情包"
                      className="w-full h-full object-contain rounded-lg group-hover:scale-105 transition-transform"
                      loading="lazy"
                    />
                    {emoji.isGif && (
                      <span className="absolute bottom-0.5 right-0.5 text-[9px] font-semibold bg-slate-900/75 text-white px-1 rounded">
                        GIF
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => void handleToggleFavorite(emoji, e)}
                      className="absolute top-0.5 right-0.5 p-1 bg-white/90 dark:bg-slate-900/80 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                      title={emoji.isFavorite ? '取消收藏' : '收藏'}
                    >
                      <Star
                        className={`w-2.5 h-2.5 ${
                          emoji.isFavorite
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-400 dark:text-slate-300'
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 创建分组弹窗 */}
      {showCreateCategory && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center z-[10000] p-4"
          onClick={() => setShowCreateCategory(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 w-full max-w-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-slate-900 dark:text-white font-semibold text-sm mb-3">
              新建表情包分组
            </h3>
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="分组名称（最多20字）"
              maxLength={20}
              className="w-full min-h-[40px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white mb-3 focus:outline-none focus:ring-2 focus:ring-sky-500"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateCategory();
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreateCategory(false)}
                className="flex-1 min-h-[38px] px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleCreateCategory()}
                className="flex-1 min-h-[38px] px-3 py-1.5 bg-sky-500 text-white rounded-xl text-xs font-semibold hover:bg-sky-600 transition-colors cursor-pointer"
              >
                创建
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 右键菜单 */}
      {contextMenu && (
        <div
          className="fixed bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden z-[10001] min-w-[132px] py-1"
          style={{ top: clampedMenuY, left: clampedMenuX }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={(e) => void handleToggleFavorite(contextMenu.emoji, e)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 w-full text-left cursor-pointer"
          >
            <Star className="w-3.5 h-3.5 text-amber-500" />
            <span>{contextMenu.emoji.isFavorite ? '取消收藏' : '收藏'}</span>
          </button>

          {stickerTab === 'my' && categories.length > 0 && (
            <div className="relative group">
              <button
                type="button"
                className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 w-full text-left cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-sky-500" />
                <span>移动到分组</span>
                <ChevronLeft className="w-3.5 h-3.5 ml-auto" />
              </button>
              <div className="absolute left-full top-0 ml-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden hidden group-hover:block min-w-[110px] py-1">
                <button
                  type="button"
                  onClick={() => void handleMoveToCategory(contextMenu.emoji, null)}
                  className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 w-full text-left cursor-pointer"
                >
                  未分类
                </button>
                {categories.map((cat) => (
                  <button
                    type="button"
                    key={cat._id}
                    onClick={() => void handleMoveToCategory(contextMenu.emoji, cat._id)}
                    className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 w-full text-left cursor-pointer"
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleDelete(contextMenu.emoji)}
            className="flex items-center gap-2 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 w-full text-left cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>删除</span>
          </button>
        </div>
      )}
    </motion.div>
  );
};