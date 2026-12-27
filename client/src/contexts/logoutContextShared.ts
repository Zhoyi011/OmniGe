// client/src/contexts/logoutContextShared.ts
import { createContext, useContext } from 'react';

export interface LogoutContextType {
  isLoggingOut: boolean;
  logoutWithTransition: () => Promise<void>;
}

export const FALLBACK_LOGOUT_CONTEXT: LogoutContextType = {
  isLoggingOut: false,
  logoutWithTransition: async () => {},
};

export const LogoutContext = createContext<LogoutContextType>(FALLBACK_LOGOUT_CONTEXT);

export const useLogout = () => {
  return useContext(LogoutContext) || FALLBACK_LOGOUT_CONTEXT;
};
