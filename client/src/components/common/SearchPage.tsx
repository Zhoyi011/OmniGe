import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDebounce } from '../../hooks/useDebounce';
import { personaApi } from '../../services/personaApi';
import { supabase } from '../../lib/supabase';
import SmartBackButton from '../common/SmartBackButton';
import { RoleIdentityBadges, type RoleCategory } from '../common/RoleBadge';
import { useI18n } from '../../i18n/i18nContextShared';
import { Search, Users, Sparkles, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { SearchListSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';

interface SearchResult {
  type: 'persona' | 'room';
  _id: string;
  name: string;
  displayName?: string;
  avatar?: string;
  description?: string;
  memberCount?: number;
  tags?: string[];
  category?: RoleCategory;
  roleMode?: 'normal' | 'oc';
  aiOrigin?: 'public' | 'original' | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
  usageCount?: number;
  creatorName?: string;
}

const SearchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'room' ? 'room' : 'persona';
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'persona' | 'room'>(initialTab);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const debouncedSearch = useDebounce(searchTerm, 300);
  const navigate = useNavigate();
  const { t } = useI18n();

  const tabParam = searchParams.get('tab');
  const [prevTabParam, setPrevTabParam] = useState(tabParam);

  if (tabParam !== prevTabParam) {
    setPrevTabParam(tabParam);
    if (tabParam === 'room' || tabParam === 'persona') {
      setActiveTab(tabParam);
    }
  }

  const search = useCallback(async () => {
    setLoading(true);
    setHasSearched(true);
    const q = debouncedSearch.trim();
    try {
      if (activeTab === 'persona') {
        const { personas } = await personaApi.searchPersonas(q, 1, 30, undefined, {
          category: 'public',
        });
        setResults(
          (personas || []).map((p) => ({
            ...p,
            type: 'persona' as const,
            category: p.category,
            roleMode: p.roleMode,
            aiOrigin: p.aiOrigin,
            instanceNumber: p.instanceNumber,
            sameNameNumber: p.sameNameNumber,
          }))
        );
      } else {
        let query = supabase
          .from('rooms')
          .select('id, name, description, avatar_url, member_count')
          .eq('is_active', true)
          .eq('is_public', true)
          .order('member_count', { ascending: false })
          .limit(30);

        if (q) {
          query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
        }

        const { data, error } = await query;
        if (error) throw error;
        setResults(
          ((data || []) as Array<{
            id: unknown;
            name?: string | null;
            description?: string | null;
            avatar_url?: string | null;
            member_count?: number | string | null;
          }>).map((r) => ({
            type: 'room' as const,
            _id: String(r.id),
            name: String(r.name || '未命名群组'),
            description: String(r.description || ''),
            avatar: r.avatar_url || undefined,
            memberCount: Number(r.member_count ?? 0),
          }))
        );
      }
    } catch (err) {
      console.error('搜索失败:', err);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, activeTab]);

  const shouldAutoSearch = debouncedSearch.length >= 1 || activeTab === 'room';
  const [prevShouldAutoSearch, setPrevShouldAutoSearch] = useState(shouldAutoSearch);
  if (shouldAutoSearch !== prevShouldAutoSearch) {
    setPrevShouldAutoSearch(shouldAutoSearch);
    if (!shouldAutoSearch) {
      setResults([]);
      setHasSearched(false);
    }
  }

  useEffect(() => {
    if (!shouldAutoSearch) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void search();
      }
    });
    return () => {
      active = false;
    };
  }, [shouldAutoSearch, search]);

  const handleResultClick = (result: SearchResult) => {
    if (result.type === 'persona') {
      navigate(`/persona/${result._id}`);
    } else {
      navigate(`/join/${result._id}`);
    }
  };

  const getHighlightedText = (text: string, highlight: string) => {
    if (!highlight || !text) return text;
    const regex = new RegExp(`(${highlight.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    const parts = text.split(regex);
    return parts.map((part, i) =>
      regex.test(part) ? (
        <mark key={i} className="bg-sky-200/80 dark:bg-sky-800/70 text-slate-900 dark:text-white rounded px-0.5">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800 px-4 py-3 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          <SmartBackButton
            fallback="/chat"
            variant="ghost"
            title={t('common.back')}
            ariaLabel={t('common.back')}
          />
          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('search.placeholder')}
              className="w-full min-h-[44px] bg-slate-100 dark:bg-slate-800 rounded-xl pl-10 pr-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-base sm:text-sm"
              autoFocus
            />
          </div>
        </div>

        <div className="max-w-3xl mx-auto flex gap-2 mt-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('persona');
              setSearchParams({ tab: 'persona' }, { replace: true });
            }}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'persona'
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-500/20'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{t('search.tabPersona')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('room');
              setSearchParams({ tab: 'room' }, { replace: true });
            }}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'room'
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-500/20'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{t('search.tabRoom')}</span>
          </button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-4">
        <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="search-skeleton"
            {...createListContentSwapMotion().skeleton}
            role="status"
            aria-label={t('common.loading')}
          >
            <span className="sr-only">{t('common.loading')}</span>
            <SearchListSkeleton />
          </motion.div>
        ) : !hasSearched ? (
          <motion.div
            key="search-prompt"
            {...createListContentSwapMotion().content}
            className="text-center py-14"
          >
            <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-sky-50 dark:bg-sky-900/30 border border-sky-200/70 dark:border-sky-800/50 flex items-center justify-center text-sky-500">
              <Search className="w-7 h-7" />
            </div>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
              {t('search.emptyPrompt')}
            </p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1.5">{t('search.emptyHint')}</p>
          </motion.div>
        ) : results.length === 0 ? (
          <motion.div
            key="search-empty"
            {...createListContentSwapMotion().content}
            className="text-center py-12"
          >
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{t('search.noResult')}</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1.5">{t('search.noResultHint')}</p>
          </motion.div>
        ) : (
          <motion.div
            key={`search-results-${activeTab}`}
            {...createListContentSwapMotion().content}
            className="space-y-3"
          >
            <p className="text-xs text-slate-400 dark:text-slate-500 px-1">{t('search.resultCount', { count: results.length })}</p>

            {results.map((result, index) => (
              <div
                key={result._id || index}
                onClick={() => handleResultClick(result)}
                className="bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm p-4 flex items-center gap-3 cursor-pointer hover:shadow-md hover:border-sky-300 dark:hover:border-sky-700 transition"
              >
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-cyan-500 flex items-center justify-center text-white font-bold text-lg shadow-sm shrink-0 overflow-hidden">
                  {result.avatar ? (
                    <img src={result.avatar} alt={result.name} className="w-full h-full object-cover" />
                  ) : (
                    result.displayName?.charAt(0) || result.name?.charAt(0) || '?'
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="font-semibold text-slate-900 dark:text-white truncate">
                      {getHighlightedText(result.displayName || result.name, searchTerm)}
                    </h3>
                    {result.type === 'persona' && (
                      <RoleIdentityBadges
                        category={result.category}
                        roleMode={result.roleMode}
                        aiOrigin={result.aiOrigin}
                        instanceNumber={result.instanceNumber}
                        sameNameNumber={result.sameNameNumber}
                      />
                    )}
                    {result.type === 'room' && result.memberCount !== undefined && (
                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        · {t('search.memberCount', { count: result.memberCount })}
                      </span>
                    )}
                  </div>

                  {result.description && (
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate mt-1">
                      {getHighlightedText(result.description, searchTerm)}
                    </p>
                  )}

                  {result.type === 'persona' && result.tags && result.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {result.tags.slice(0, 3).map((tag, i) => (
                        <span
                          key={i}
                          className="text-[11px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                        >
                          #{tag}
                        </span>
                      ))}
                      {result.tags.length > 3 && (
                        <span className="text-[11px] text-slate-400">+{result.tags.length - 3}</span>
                      )}
                    </div>
                  )}
                </div>

                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </div>
            ))}
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default SearchPage;