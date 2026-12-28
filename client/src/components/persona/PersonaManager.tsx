// client/src/components/persona/PersonaManager.tsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { personaApi, type Persona } from '../../services/api';
import { usePermissions } from '../../hooks/usePermissions';
import PersonaSearch from './PersonaSearch';
import PendingPersonaReviewPanel from './PendingPersonaReviewPanel';
import { useResponsive } from '../../hooks/useResponsive';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { useI18n } from '../../i18n/i18nContextShared';
import { Sparkles } from 'lucide-react';
import { PersonaGridSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';
import { cosmeticsApi } from '../../services/cosmeticsApi';
import { useAppData } from '../../contexts/appDataContextShared';
import PersonaCosmeticModal from './PersonaCosmeticModal';
import { getPersonaExpProgress, type PersonaExpSettlementResult } from '../../utils/expHelpers';
import { PERSONA_EXP_UPDATED_EVENT } from '../../services/statsApi';
import { ExpBar } from '../common/ExpBar';
// 辅助函数：从 URL 中提取头像框文件名
const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
        ? frameObj.name
        : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const PersonaManager = () => {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'my' | 'pending'>('my');
  const [pendingPersonas, setPendingPersonas] = useState<Persona[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [unlockCounts, setUnlockCounts] = useState<Record<string, number>>({});
  const [cosmeticTargetPersona, setCosmeticTargetPersona] = useState<Persona | null>(null);

  const navigate = useNavigate();
  const { refreshPersonas } = useAppData();
  const { canReviewPersonas } = usePermissions();
  const { isMobile } = useResponsive();
  const { t } = useI18n();

  const loadMyPersonas = async () => {
    try {
      setLoading(true);
      const data = await personaApi.getMyPersonas();
      setPersonas(data);
      const ids = data.map((p) => p._id).filter(Boolean);
      if (ids.length > 0) {
        cosmeticsApi
          .getPersonaUnlockCounts(ids)
          .then((counts) => setUnlockCounts(counts))
          .catch(() => {});
      }
    } catch (error) {
      console.error('加载角色失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadPendingPersonas = async () => {
    try {
      setPendingLoading(true);
      const data = await personaApi.getPending();
      setPendingPersonas(data);
    } catch (error) {
      console.error('加载待审核角色失败:', error);
    } finally {
      setPendingLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void loadMyPersonas();
      if (canReviewPersonas) {
        void loadPendingPersonas();
      }
    });
    return () => {
      active = false;
    };
  }, [canReviewPersonas]);

  useEffect(() => {
    const handleExpUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<Partial<PersonaExpSettlementResult> & { personaId?: string }>
      ).detail;
      if (!detail?.personaId) return;
      setPersonas((prev) =>
        prev.map((p) =>
          p._id === detail.personaId
            ? {
                ...p,
                level: detail.level ?? p.level,
                exp: detail.exp ?? p.exp,
                title: detail.title ?? p.title,
              }
            : p
        )
      );
    };
    window.addEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    return () => {
      window.removeEventListener(PERSONA_EXP_UPDATED_EVENT, handleExpUpdated);
    };
  }, []);

  // 获取头像框文件名
  const getFrameName = (persona: Persona): string | null => {
    const frameUrl = persona.avatarFrame || persona.equipped?.avatarFrame;
    return getFrameNameFromUrl(frameUrl);
  };

  // 获取状态标签样式
  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'approved':
        return { bg: 'bg-green-100 dark:bg-green-900/30', text: 'text-green-600 dark:text-green-400', label: t('persona.statusApproved') };
      case 'pending':
        return { bg: 'bg-yellow-100 dark:bg-yellow-900/30', text: 'text-yellow-600 dark:text-yellow-400', label: t('persona.statusPending') };
      case 'rejected':
        return { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-600 dark:text-red-400', label: t('persona.statusRejected') };
      default:
        return { bg: 'bg-gray-100 dark:bg-gray-700', text: 'text-gray-600 dark:text-gray-400', label: t('common.unknown') };
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
      {/* 顶部导航 */}
      <div className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-xl border-b border-gray-100 dark:border-gray-700 sticky top-0 z-10">
        <div className={`px-4 py-4 ${isMobile ? 'px-3 py-3' : 'px-6 py-4'}`}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <SmartBackButton
                fallback="/chat"
                variant="ghost"
                title={t('common.back')}
                ariaLabel={t('common.back')}
              />
              <h1 className={`font-bold bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-400 dark:to-cyan-400 bg-clip-text text-transparent ${isMobile ? 'text-xl' : 'text-2xl'}`}>
                {t('persona.managerTitle')}
              </h1>
            </div>
            
            <div className="flex gap-2">
              <button
                onClick={() => setShowSearch(true)}
                className="bg-blue-500 dark:bg-blue-600 text-white px-3 py-2 rounded-xl text-sm font-medium hover:bg-blue-600 dark:hover:bg-blue-700 transition flex items-center gap-2 shadow-md"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                {!isMobile && t('persona.searchPersona')}
              </button>
              <button
                onClick={() => navigate('/persona/create')}
                className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-3 py-2 rounded-xl text-sm font-medium hover:from-blue-600 hover:to-cyan-700 transition flex items-center gap-2 shadow-md"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                {!isMobile && t('persona.applyNew')}
              </button>
            </div>
          </div>

          {/* 标签页 */}
          <div className="flex gap-2 mt-4">
            <button
              onClick={() => setActiveTab('my')}
              className={`px-4 py-2 font-medium rounded-xl transition ${
                activeTab === 'my'
                  ? 'bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-md'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {t('persona.myTab')}
              {personas.length > 0 && (
                <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${
                  activeTab === 'my' ? 'bg-white/20 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                }`}>
                  {personas.length}
                </span>
              )}
            </button>
            
            {canReviewPersonas && (
              <button
                onClick={() => setActiveTab('pending')}
                className={`px-4 py-2 font-medium rounded-xl transition relative ${
                  activeTab === 'pending'
                    ? 'bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-md'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                {t('persona.pendingTab')}
                {pendingPersonas.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center shadow-md">
                    {pendingPersonas.length}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 内容区 */}
      <div className={`${isMobile ? 'p-3' : 'p-6'}`}>
        {activeTab === 'my' && (
          <div>
            <AnimatePresence mode="wait" initial={false}>
              {loading ? (
                <motion.div
                  key="persona-skeleton"
                  {...createListContentSwapMotion().skeleton}
                  role="status"
                  aria-label={t('common.loading')}
                >
                  <span className="sr-only">{t('common.loading')}</span>
                  <PersonaGridSkeleton />
                </motion.div>
              ) : personas.length === 0 ? (
                <motion.div
                  key="persona-empty"
                  {...createListContentSwapMotion().content}
                  className="bg-white dark:bg-gray-800 rounded-2xl shadow p-12 text-center"
                >
                  <div className="w-24 h-24 mx-auto bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-600 rounded-full flex items-center justify-center mb-4">
                    <svg className="w-12 h-12 text-gray-400 dark:text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                    </svg>
                  </div>
                  <p className="text-gray-500 dark:text-gray-400 mb-4">{t('persona.emptyMine')}</p>
                  <div className="flex gap-3 justify-center flex-wrap">
                    <button
                      onClick={() => setShowSearch(true)}
                      className="bg-blue-500 text-white px-5 py-2.5 rounded-xl hover:bg-blue-600 transition inline-flex items-center gap-2 shadow-md"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                      {t('persona.searchExisting')}
                    </button>
                    <button
                      onClick={() => navigate('/persona/create')}
                      className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-5 py-2.5 rounded-xl hover:from-blue-600 hover:to-cyan-700 transition inline-flex items-center gap-2 shadow-md"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                      </svg>
                      {t('persona.createFirst')}
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="persona-grid"
                  {...createListContentSwapMotion().content}
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  {personas.map((persona, index) => {
                    const statusConfig = getStatusConfig(persona.status);
                    const expProgress = getPersonaExpProgress(persona);
                    return (
                      <motion.div
                        key={persona._id}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.04, 0.2) }}
                        className="group bg-white dark:bg-gray-800 rounded-2xl shadow hover:shadow-lg transition-all duration-200 overflow-visible hover:-translate-y-0.5"
                      >
                        <div className="h-2 rounded-t-2xl bg-gradient-to-r from-blue-500 to-cyan-600"></div>
                        <div className="p-5">
                          <div className="flex items-start justify-between mb-4">
                            <div className="flex items-center gap-3">
                              {/* 头像 */}
                              <div 
                                onClick={() => navigate(`/persona/${persona._id}`)}
                                className="cursor-pointer"
                              >
                                <AvatarFrame
                                  avatarUrl={persona.avatar || ''}
                                  frameName={getFrameName(persona)}
                                  size="md"
                                />
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-200">
                                    {persona.displayName || persona.name}
                                  </h3>
                                  <RoleIdentityBadges
                                    category={persona.category}
                                    roleMode={persona.roleMode}
                                    aiOrigin={persona.aiOrigin}
                                    instanceNumber={persona.instanceNumber}
                                    sameNameNumber={persona.sameNameNumber}
                                  />
                                </div>
                                {/* 状态标签 - 不包含编号 */}
                                <div className="mt-1 flex items-center gap-2 flex-wrap">
                                  <span className={`text-xs px-2 py-1 rounded-full ${statusConfig.bg} ${statusConfig.text}`}>
                                    {statusConfig.label}
                                  </span>
                                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60">
                                    Lv.{expProgress.level}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                          
                          {/* 描述 */}
                          <p className="text-gray-600 dark:text-gray-400 text-sm mb-3 line-clamp-2">
                            {persona.description || t('persona.noDesc')}
                          </p>

                          {/* 角色独立经验进度条 */}
                          <div className="mb-3">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              <span className="truncate">{expProgress.title}</span>
                              <span className="font-mono tabular-nums shrink-0">
                                {expProgress.progressText} XP
                              </span>
                            </div>
                            <ExpBar
                              exp={expProgress.exp}
                              expNeeded={expProgress.expNeeded}
                              level={expProgress.level}
                              isMaxLevel={expProgress.isMaxLevel}
                              showText={false}
                              height="sm"
                              animated={false}
                              ariaLabel={t('exp.progressAria', { level: expProgress.level })}
                            />
                          </div>
                          
                          {/* 标签 */}
                          <div className="flex flex-wrap gap-2 mb-4">
                            {persona.tags?.slice(0, 3).map((tag, idx) => (
                              <span key={idx} className="bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 text-xs px-2 py-1 rounded-full">
                                #{tag}
                              </span>
                            ))}
                            {persona.tags && persona.tags.length > 3 && (
                              <span className="text-xs text-gray-400">+{persona.tags.length - 3}</span>
                            )}
                          </div>
                          
                          {/* 底部信息与快捷装扮切换 */}
                          <div className="text-xs text-gray-400 dark:text-gray-500 flex items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                            <span className="truncate">
                              {t('persona.createdAt')} {new Date(persona.createdAt).toLocaleDateString()}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCosmeticTargetPersona(persona);
                              }}
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-[11px] font-semibold cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>
                                {t('cosmetics.quickManage')}
                                {(unlockCounts[persona._id] || 0) > 0
                                  ? ` (${unlockCounts[persona._id]})`
                                  : ''}
                              </span>
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {canReviewPersonas && activeTab === 'pending' && (
          <PendingPersonaReviewPanel
            pendingPersonas={pendingPersonas}
            loading={pendingLoading}
            onReviewed={async () => {
              await Promise.all([loadPendingPersonas(), loadMyPersonas()]);
            }}
          />
        )}
      </div>

      {/* 搜索弹窗 */}
      <AnimatePresence>
        {showSearch && (
          <PersonaSearch
            onClose={() => setShowSearch(false)}
            onSelect={() => {
              loadMyPersonas();
              setShowSearch(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* 角色头像框快速切换弹窗 */}
      <PersonaCosmeticModal
        isOpen={Boolean(cosmeticTargetPersona)}
        persona={cosmeticTargetPersona}
        onClose={() => setCosmeticTargetPersona(null)}
        onUpdated={() => {
          void loadMyPersonas();
          void refreshPersonas();
        }}
      />
    </div>
  );
};

export default PersonaManager;