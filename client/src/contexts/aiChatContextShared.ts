// client/src/contexts/aiChatContextShared.ts
import { createContext, useContext } from 'react';
import { type AIPersona, type UserPersonaForAI, type AIMessage } from '../types/ai';
import { type CreateAiPersonaPayload } from '../services/groupAiService';

export interface AIChatContextType {
  currentUserId: string | null;
  currentAI: AIPersona | null;
  messages: AIMessage[];
  inputValue: string;
  loading: boolean;
  myPersona: UserPersonaForAI | null;
  showAISettings: boolean;
  showMySettings: boolean;
  aiList: AIPersona[];
  showAISelector: boolean;
  cooldownTime: number;
  setInputValue: (val: string) => void;
  setMessages: (messages: AIMessage[]) => void;
  setCurrentAI: (ai: AIPersona | null) => void;
  setMyPersona: (myP: UserPersonaForAI | null) => void;
  setShowAISelector: (show: boolean) => void;
  setShowAISettings: (show: boolean) => void;
  setShowMySettings: (show: boolean) => void;
  setCooldownTime: (time: number) => void;
  handleSwitchAI: (ai: AIPersona) => Promise<void>;
  createCustomAI: (payload: CreateAiPersonaPayload) => Promise<AIPersona>;
  updateCustomAI: (id: string, payload: Partial<CreateAiPersonaPayload>) => Promise<AIPersona>;
  deleteCustomAI: (id: string) => Promise<void>;
  loadData: () => Promise<void>;
  handleSend: () => Promise<void>;
  handleRoleplayAction: (
    actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene',
    payloadText?: string
  ) => Promise<void>;
  handleClearHistory: () => Promise<void>;
}

const noop = () => {};
const noopAsync = async () => {};

export const FALLBACK_AI_CHAT_CONTEXT: AIChatContextType = {
  currentUserId: null,
  currentAI: null,
  messages: [],
  inputValue: '',
  loading: false,
  myPersona: null,
  showAISettings: false,
  showMySettings: false,
  aiList: [],
  showAISelector: false,
  cooldownTime: 0,
  setInputValue: noop,
  setMessages: noop,
  setCurrentAI: noop,
  setMyPersona: noop,
  setShowAISelector: noop,
  setShowAISettings: noop,
  setShowMySettings: noop,
  setCooldownTime: noop,
  handleSwitchAI: noopAsync,
  createCustomAI: async () => {
    throw new Error('AIChatContext not mounted');
  },
  updateCustomAI: async () => {
    throw new Error('AIChatContext not mounted');
  },
  deleteCustomAI: noopAsync,
  loadData: noopAsync,
  handleSend: noopAsync,
  handleRoleplayAction: noopAsync,
  handleClearHistory: noopAsync,
};

export const AIChatContext = createContext<AIChatContextType>(FALLBACK_AI_CHAT_CONTEXT);

export const useAIChat = () => {
  return useContext(AIChatContext) || FALLBACK_AI_CHAT_CONTEXT;
};
