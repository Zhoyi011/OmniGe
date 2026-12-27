// client/src/contexts/LogoutContext.tsx
import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWaveTransition } from '../components/common/waveTransitionContext';
import { signOutSupabase } from '../lib/supabase';
import { clearIdentitySnapshot } from '../services/identitySnapshot';
import { fcmPushService } from '../services/fcmPushService';
import { mediaCacheService } from '../services/mediaCacheService';
import { LogoutContext } from './logoutContextShared';

export const LogoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const navigate = useNavigate();
  const { triggerWave } = useWaveTransition();

  const logoutWithTransition = useCallback(async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    triggerWave(
      async () => {
        try {
          await fcmPushService.unregisterCurrentDeviceToken();
        } catch {
          // 登出解绑推送 Token 兜底（不阻断退出流程）
        }

        try {
          await signOutSupabase();
        } catch {
          // 登出清理兜底
        }

        const prevUserId = (() => {
          try {
            return localStorage.getItem('userId');
          } catch {
            return null;
          }
        })();

        clearIdentitySnapshot();
        void mediaCacheService.clearSensitiveOrUserCache(prevUserId).catch(() => {});
        try {
          localStorage.removeItem('token');
          localStorage.removeItem('userId');
          localStorage.removeItem('lastUsedPersonaId');
          sessionStorage.removeItem('omnige_post_auth_redirect');
        } catch {
          // ignore storage errors
        }

        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
        navigate('/login', { state: { fromLogout: true }, replace: true });
        setIsLoggingOut(false);
      },
      '正在安全退出...',
      '感谢体验万物阁星海空间，期待与你再次相遇 ✨'
    );
  }, [isLoggingOut, navigate, triggerWave]);

  return (
    <LogoutContext.Provider value={{ isLoggingOut, logoutWithTransition }}>
      {children}
    </LogoutContext.Provider>
  );
};
