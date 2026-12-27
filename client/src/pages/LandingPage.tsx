// client/src/pages/LandingPage.tsx

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../contexts/appDataContextShared';
import { useFriend } from '../contexts/friendContextShared';
import { computeTotalMailboxUnreadCount } from '../utils/mailboxHelpers';
import {
  getLandingConfig,
  normalizeLandingConfig,
  resolveLandingDisplayVersion,
  saveLandingConfig,
  type LandingConfig,
} from '../services/portalConfig';
import {
  checkForAppUpdate,
  getBuildAppVersion,
  type UpdateCheckResult,
} from '../services/appUpdateService';
import { formatDisplayVersion } from '../services/appUpdateHelpers';
import { supabase } from '../lib/supabase';
import { resolvePersonaAvatar } from '../constants/assets';
import { PortalNavbar } from '../components/portal/PortalNavbar';
import { HeroSection, type HeroFeaturedPersona } from '../components/portal/HeroSection';
import { FeaturesBento } from '../components/portal/FeaturesBento';
import { FeaturedCharacters, type LandingCharacterCard } from '../components/portal/FeaturedCharacters';
import { ScreenshotShowcase } from '../components/portal/ScreenshotShowcase';
import { DownloadArea } from '../components/portal/DownloadArea';
import { PortalFooter } from '../components/portal/PortalFooter';
import { MailboxModal } from '../components/common/MailboxModal';
import { LanguageSelector } from '../components/common/LanguageSelector';
import { getRuntimePlatform } from '../utils/platform';
import { hasLocalAuthSession } from '../services/identitySnapshot';
import { createCardMountMotionProps } from '../utils/cardMotion';

const isAppOrPwa = (): boolean => {
  return getRuntimePlatform() !== 'web';
};

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userInfo, personas, unreadNotificationCount, isAuthenticated } = useAppData();
  const { unreadCount: friendUnreadCount, totalDmUnread } = useFriend();
  const [landingConfig, setLandingConfig] = useState<LandingConfig>(() => getLandingConfig());
  const [isMailboxOpen, setIsMailboxOpen] = useState(false);

  const [featuredCharacters, setFeaturedCharacters] = useState<LandingCharacterCard[]>([]);
  const [loadingCharacters, setLoadingCharacters] = useState(true);
  const [releaseInfo, setReleaseInfo] = useState<UpdateCheckResult | null>(null);
  const [loadingRelease, setLoadingRelease] = useState(true);
  const [liveStats, setLiveStats] = useState<{
    users: number;
    personas: number;
    rooms: number;
  } | null>(null);

  // Fetch latest build/release metadata once for unified Landing Page version display and downloads
  useEffect(() => {
    const controller = new AbortController();
    checkForAppUpdate(controller.signal, { silent: true })
      .then((res) => setReleaseInfo(res))
      .catch(() => {})
      .finally(() => setLoadingRelease(false));
    return () => controller.abort();
  }, []);

  const handleRefreshRelease = async () => {
    setLoadingRelease(true);
    try {
      const res = await checkForAppUpdate();
      setReleaseInfo(res);
      if (res.status === 'unconfigured') {
        toast('尚未绑定 GitHub 发布仓库，完成后可在此直连下载最新安装包', { icon: 'ℹ️' });
      } else if (res.status === 'error') {
        toast.error(`获取发布版本失败：${res.errorMessage || '网络异常'}`);
      } else {
        toast.success(`已同步最新版本信息 ${formatDisplayVersion(res.latestVersion || res.currentVersion)}`);
      }
    } finally {
      setLoadingRelease(false);
    }
  };

  // Listen for Landing Page config updates saved from AdminWorkbench
  useEffect(() => {
    const handleConfigUpdate = () => {
      setLandingConfig(getLandingConfig());
    };
    window.addEventListener('omnige_landing_config_updated', handleConfigUpdate);
    window.addEventListener('omnige_portal_config_updated', handleConfigUpdate);
    return () => {
      window.removeEventListener('omnige_landing_config_updated', handleConfigUpdate);
      window.removeEventListener('omnige_portal_config_updated', handleConfigUpdate);
    };
  }, []);

  // Load real Landing Page config from Supabase system_settings
  useEffect(() => {
    let cancelled = false;
    const loadRemoteLandingConfig = async () => {
      try {
        const { data } = await supabase
          .from('system_settings')
          .select('key, value')
          .in('key', ['landing_config', 'portal_config']);

        if (cancelled || !data || data.length === 0) return;
        const rows = data as Array<{ key?: unknown; value?: unknown }>;
        const primary = rows.find((r) => r.key === 'landing_config')?.value;
        const fallback = rows.find((r) => r.key === 'portal_config')?.value;
        const raw = primary || fallback;
        if (raw && typeof raw === 'object') {
          const normalized = normalizeLandingConfig(raw as Partial<LandingConfig>);
          setLandingConfig(normalized);
          saveLandingConfig(normalized);
        }
      } catch {
        // Use localStorage / defaults gracefully when unauthenticated or offline
      }
    };

    void loadRemoteLandingConfig();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch real public characters, AI companions, and live counts from Supabase
  useEffect(() => {
    let cancelled = false;

    const loadLiveLandingData = async () => {
      setLoadingCharacters(true);
      try {
        const [
          publicPersonasRes,
          aiPersonasRes,
          publicStatsRes,
        ] = await Promise.all([
          supabase
            .from('personas')
            .select('id, name, display_name, avatar_url, description, category, role_mode')
            .eq('is_public', true)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(18),
          supabase
            .from('ai_personas')
            .select('id, name, avatar_url, description, personality, ai_origin, is_default, is_public')
            .or('is_public.eq.true,is_default.eq.true')
            .order('is_default', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(18),
          supabase.rpc('rpc_get_public_platform_stats'),
        ]);

        if (cancelled) return;

        if (publicPersonasRes.error) {
          console.error('[LandingPage] 加载公开角色列表失败:', publicPersonasRes.error);
        }
        if (aiPersonasRes.error) {
          console.error('[LandingPage] 加载 AI 伙伴列表失败:', aiPersonasRes.error);
        }
        if (publicStatsRes.error) {
          console.error('[LandingPage] 获取公开平台统计失败:', publicStatsRes.error);
        }

        const pool: LandingCharacterCard[] = [];
        const seenIds = new Set<string>();

        for (const ai of aiPersonasRes.data || []) {
          const id = String(ai.id);
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          pool.push({
            id,
            source: 'ai',
            name: String(ai.name || 'AI 伙伴'),
            avatar: resolvePersonaAvatar({
              id,
              name: ai.name ? String(ai.name) : null,
              category: 'ai',
              isAi: true,
              isDefault: Boolean(ai.is_default),
              avatarUrl: ai.avatar_url ? String(ai.avatar_url) : null,
            }),
            categoryLabel: ai.is_default
              ? '官方 AI 伙伴'
              : ai.ai_origin === 'public'
              ? '公开同人 AI'
              : '原创 AI 伙伴',
            description: String(ai.description || ''),
            personality: ai.personality ? String(ai.personality) : undefined,
          });
        }

        for (const p of publicPersonasRes.data || []) {
          const id = String(p.id);
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          pool.push({
            id,
            source: 'persona',
            name: String(p.display_name || p.name || '公开角色'),
            avatar: resolvePersonaAvatar({
              id,
              name: p.name ? String(p.name) : null,
              category: p.category ? String(p.category) : null,
              avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
            }),
            categoryLabel:
              p.category === 'original' || p.role_mode === 'oc' ? '原创角色 OC' : '公开共享角色',
            description: String(p.description || ''),
          });
        }

        const preferredIds = landingConfig.featuredPersonaIds || [];
        let ordered: LandingCharacterCard[] = pool;
        if (preferredIds.length > 0) {
          const byId = new Map(pool.map((item) => [item.id, item]));
          const selected = preferredIds
            .map((id) => byId.get(id))
            .filter((item): item is LandingCharacterCard => Boolean(item));
          const remaining = pool.filter((item) => !preferredIds.includes(item.id));
          ordered = [...selected, ...remaining];
        }

        setFeaturedCharacters(ordered.slice(0, 6));

        const statsPayload =
          !publicStatsRes.error &&
          publicStatsRes.data &&
          typeof publicStatsRes.data === 'object'
            ? (publicStatsRes.data as {
                userCount?: number;
                personaCount?: number;
                roomCount?: number;
              })
            : null;

        if (statsPayload !== null) {
          setLiveStats({
            users: Number(statsPayload.userCount ?? 0),
            personas: Number(statsPayload.personaCount ?? 0) + (aiPersonasRes.data?.length ?? 0),
            rooms: Number(statsPayload.roomCount ?? 0),
          });
        } else {
          // 仅在公开统计 RPC 失败时回退，且严格保持公开/已审核口径
          const [personasCountRes, roomsCountRes] = await Promise.all([
            supabase
              .from('personas')
              .select('id', { count: 'exact', head: true })
              .eq('is_public', true)
              .eq('status', 'approved'),
            supabase
              .from('rooms')
              .select('id', { count: 'exact', head: true })
              .eq('is_public', true),
          ]);
          if (cancelled) return;
          if (
            typeof personasCountRes.count === 'number' ||
            typeof roomsCountRes.count === 'number'
          ) {
            setLiveStats({
              users: 0,
              personas: (personasCountRes.count ?? 0) + (aiPersonasRes.data?.length ?? 0),
              rooms: roomsCountRes.count ?? 0,
            });
          }
        }
      } catch (err) {
        console.error('[LandingPage] 实时角色加载异常:', err);
      } finally {
        if (!cancelled) setLoadingCharacters(false);
      }
    };

    void loadLiveLandingData();
    return () => {
      cancelled = true;
    };
  }, [landingConfig.featuredPersonaIds]);

  const unreadCount = computeTotalMailboxUnreadCount({
    unreadNotificationCount,
    friendRequestCount: friendUnreadCount,
    totalDmUnread,
  });

  // Smart Environment Redirection: If running inside PWA Standalone, Capacitor Native, or Tauri Desktop shell
  const forcePortalView = new URLSearchParams(location.search).get('portal') === '1';

  if (isAppOrPwa() && !forcePortalView) {
    const hasSession = isAuthenticated || hasLocalAuthSession();
    return <Navigate to={hasSession ? '/chat' : '/login'} replace />;
  }

  const heroFeaturedPersonas: HeroFeaturedPersona[] = featuredCharacters.slice(0, 3).map((c) => ({
    id: c.id,
    source: c.source,
    name: c.name,
    avatar: c.avatar,
    subtitle: c.personality ? `${c.categoryLabel} · ${c.personality}` : c.categoryLabel,
  }));

  const { displayVersion: effectiveVersion } = resolveLandingDisplayVersion({
    config: landingConfig,
    buildVersion: getBuildAppVersion(),
    latestReleaseVersion: releaseInfo?.latestVersion,
  });

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 selection:bg-sky-500 selection:text-white transition-colors duration-300 relative overflow-x-hidden"
    >
      {/* Background Decorative Ambient Blobs */}
      <div className="fixed top-0 left-1/4 w-[520px] h-[520px] bg-sky-200/35 dark:bg-sky-900/20 rounded-full blur-[120px] pointer-events-none -z-10" />
      <div className="fixed bottom-10 right-1/4 w-[560px] h-[560px] bg-indigo-200/30 dark:bg-indigo-950/25 rounded-full blur-[140px] pointer-events-none -z-10" />

      {/* Top Navigation */}
      <PortalNavbar
        userInfo={userInfo}
        unreadCount={unreadCount}
        onOpenAdmin={() => navigate('/admin/dashboard')}
        onOpenMailbox={() => setIsMailboxOpen(true)}
        version={effectiveVersion}
      />

      {/* Optional Admin Announcement Banner */}
      {landingConfig.announcementEnabled && landingConfig.announcement.trim() && (
        <div className="pt-20 sm:pt-24 px-4 max-w-6xl mx-auto">
          <motion.div
            {...createCardMountMotionProps({ y: 12, scale: 0.985, duration: 0.36 })}
            className="px-4 py-2.5 rounded-2xl bg-sky-50/90 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/70 text-sky-800 dark:text-sky-200 text-xs font-medium flex items-center justify-center gap-2 text-center shadow-sm"
          >
            <Megaphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>{landingConfig.announcement}</span>
          </motion.div>
        </div>
      )}

      {/* Brand Hero Section */}
      <HeroSection
        userInfo={userInfo}
        personas={personas || []}
        heroBadge={landingConfig.heroBadge}
        slogan={landingConfig.slogan}
        subSlogan={landingConfig.subSlogan}
        version={effectiveVersion}
        featuredPersonas={heroFeaturedPersonas}
        loadingFeatured={loadingCharacters}
        stats={liveStats}
      />

      {/* Dual-Mode Gameplay Matrix */}
      <FeaturesBento
        characterModeTitle={landingConfig.characterModeTitle}
        characterModeDesc={landingConfig.characterModeDesc}
        selfModeTitle={landingConfig.selfModeTitle}
        selfModeDesc={landingConfig.selfModeDesc}
      />

      {/* Featured Public & AI Characters */}
      <FeaturedCharacters
        characters={featuredCharacters}
        loading={loadingCharacters}
        isAuthenticated={Boolean(userInfo)}
      />

      {/* Interface Preview Showcase (Preserved with user screenshots) */}
      <ScreenshotShowcase />

      {/* Multi-Platform Download Area */}
      <DownloadArea
        displayVersion={effectiveVersion}
        releaseInfo={releaseInfo}
        loadingRelease={loadingRelease}
        onRefreshRelease={handleRefreshRelease}
      />

      {/* Footer */}
      <PortalFooter version={effectiveVersion} />

      {/* In-App Mailbox Modal */}
      <MailboxModal
        isOpen={isMailboxOpen}
        onClose={() => setIsMailboxOpen(false)}
      />

      {/* Tri-lingual Floating Switcher */}
      <LanguageSelector variant="floating" />
    </div>
  );
};

export default LandingPage;
