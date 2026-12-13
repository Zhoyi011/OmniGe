/* eslint-disable react-refresh/only-export-components */
// client/src/contexts/ChatOriginContext.tsx
import React, { createContext, useContext } from 'react';

export interface PlaybackOrigin {
  route: string;
  label: string;
  type: 'room' | 'private' | 'ai' | 'other';
  roomId?: string;
  targetPersonaId?: string;
}

const ChatOriginContext = createContext<PlaybackOrigin | null>(null);

export const ChatOriginProvider: React.FC<{
  value: PlaybackOrigin | null;
  children: React.ReactNode;
}> = ({ value, children }) => {
  return <ChatOriginContext.Provider value={value}>{children}</ChatOriginContext.Provider>;
};

export const useChatOrigin = (): PlaybackOrigin | null => {
  return useContext(ChatOriginContext);
};
