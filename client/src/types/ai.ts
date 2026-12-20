export interface SpeechStyleConfig {
  personality?: string;
  occupation?: string;
  speakingTone?: string;
  pacing?: string;
  replyLength?: 'short' | 'medium' | 'detailed';
  sampleLine?: string;
}

export interface AIPersona {
  _id: string;
  userId?: string | null;
  name: string;
  avatar?: string;
  description: string;      // 角色设定
  personality: string;      // 性格特征
  occupation?: string;      // 职业/身份
  speakingTone?: string;    // 说话语气 / 口癖
  replyStyle: 'short' | 'medium' | 'detailed';
  exampleDialogue?: string; // 台词风格备注
  aiOrigin?: 'public' | 'original';
  baseCharacterKey?: string;
  instanceNumber?: number | null;
  speechStyleConfig?: SpeechStyleConfig;
  linkedPersonaId?: string | null;
  isDefault: boolean;
  isPublic?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserPersonaForAI {
  _id: string;
  name: string;
  description: string;
  avatar?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AIMessage {
  id?: string;
  role: 'user' | 'ai';
  content: string;
  timestamp: Date;
  moderationStatus?: 'safe' | 'pending' | 'warning' | 'blocked';
  moderationMeta?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}
