// client/src/contexts/LogoutContext.tsx
import React, { createContext, useContext, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase/config';
import { useWaveTransition } from '../components/common/WaveTransition';

interface LogoutContextType {
  isLoggingOut: boolean;
  logoutWithTransition: () => Promise<void>;
}

const LogoutContext = createContext<LogoutContextType | undefined>(undefined);

export const useLogout = () => {
  const context = useContext(LogoutContext);
  if (!context) {
    throw new Error('useLogout must be used within LogoutProvider');
  }
  return context;
};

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
          await auth.signOut();
        } catch (e) {
          console.warn('Firebase signOut 异常:', e);
        }

        localStorage.removeItem('token');
        localStorage.removeItem('userId');
        localStorage.removeItem('lastUsedPersonaId');

        navigate('/login', { state: { fromLogout: true }, replace: true });
        setIsLoggingOut(false);
      },
      '正在安全退出...',
      '感谢使用万物阁，期待与你再次相遇 ✨'
    );
  }, [isLoggingOut, navigate, triggerWave]);

  return (
    <LogoutContext.Provider value={{ isLoggingOut, logoutWithTransition }}>
      {children}
    </LogoutContext.Provider>
  );
};

