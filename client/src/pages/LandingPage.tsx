// client/src/pages/LandingPage.tsx

import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAppData } from '../contexts/AppDataContext';
import { getPortalConfig, type PortalConfig } from '../services/portalConfig';
import { PortalNavbar } from '../components/portal/PortalNavbar';
import { HeroSection } from '../components/portal/HeroSection';
import { FeaturesBento } from '../components/portal/FeaturesBento';
import { ScreenshotShowcase } from '../components/portal/ScreenshotShowcase';
import { Timeline } from '../components/portal/Timeline';
import { TeamCredits } from '../components/portal/TeamCredits';
import { DownloadArea } from '../components/portal/DownloadArea';
import { PortalFooter } from '../components/portal/PortalFooter';
import { PortalAdminModal } from '../components/portal/PortalAdminModal';
import { MailboxModal } from '../components/common/MailboxModal';

// Helper to detect Native App / PWA Standalone environment
const isAppOrPwa = (): boolean => {
  if (typeof window === 'undefined') return false;

  const isCapacitorEnv = 
    (((window as any).Capacitor !== undefined || window.hasOwnProperty('Capacitor')) && 
     (window as any).Capacitor?.getPlatform && (window as any).Capacitor.getPlatform() !== 'web') ||
    window.location.protocol === 'file:';

  const isPwaStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  const isNavigatorStandalone = (window.navigator as any).standalone === true;

  return isCapacitorEnv || isPwaStandalone || isNavigatorStandalone;
};

export const LandingPage: React.FC = () => {
  const { userInfo, personas, notifications } = useAppData();
  const [portalConfig, setPortalConfig] = useState<PortalConfig>(() => getPortalConfig());
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isMailboxOpen, setIsMailboxOpen] = useState(false);

  // Sync config when window event fires
  useEffect(() => {
    const handleConfigUpdate = () => {
      setPortalConfig(getPortalConfig());
    };
    window.addEventListener('omnige_portal_config_updated', handleConfigUpdate);
    return () => {
      window.removeEventListener('omnige_portal_config_updated', handleConfigUpdate);
    };
  }, []);

  // Calculate unread mail count
  const unreadCount = (notifications || []).filter(n => !n.read).length;

  // 1. Smart Environment Redirection: If running inside PWA Standalone or Capacitor Native App Shell, redirect away from Portal Landing
  if (isAppOrPwa()) {
    const hasToken = localStorage.getItem('token') !== null || userInfo !== null;
    return <Navigate to={hasToken ? '/chat' : '/login'} replace />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 selection:bg-sky-500 selection:text-white transition-colors duration-300 relative overflow-hidden">
      {/* Background Decorative Ambient Blobs */}
      <div className="fixed top-0 left-1/4 w-[500px] h-[500px] bg-sky-200/30 dark:bg-sky-950/20 rounded-full blur-[120px] pointer-events-none -z-10" />
      <div className="fixed bottom-10 right-1/4 w-[600px] h-[600px] bg-purple-200/30 dark:bg-purple-950/20 rounded-full blur-[140px] pointer-events-none -z-10" />

      {/* Floating Pill Navbar */}
      <PortalNavbar
        userInfo={userInfo}
        unreadCount={unreadCount}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onOpenMailbox={() => setIsMailboxOpen(true)}
        version={portalConfig.version}
      />

      {/* Hero Section with 3D Floating Stage */}
      <HeroSection
        userInfo={userInfo}
        personas={personas || []}
        slogan={portalConfig.slogan}
        subSlogan={portalConfig.subSlogan}
      />

      {/* Bento Grid Features Section */}
      <FeaturesBento />

      {/* Screenshot Showcase Section */}
      <ScreenshotShowcase />

      {/* Development Milestones Timeline */}
      <Timeline timeline={portalConfig.timeline || []} />

      {/* Team Partners & Community Wall */}
      <TeamCredits team={portalConfig.team || []} />

      {/* Multi-Platform Download Area */}
      <DownloadArea />

      {/* Footer */}
      <PortalFooter />

      {/* Admin Management Modal */}
      <PortalAdminModal
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        onConfigSaved={(updated) => setPortalConfig(updated)}
      />

      {/* In-App Mailbox Modal */}
      <MailboxModal
        isOpen={isMailboxOpen}
        onClose={() => setIsMailboxOpen(false)}
      />
    </div>
  );
};

export default LandingPage;
