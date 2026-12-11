// client/src/services/portalConfig.ts

export interface TeamMember {
  id: string;
  name: string;
  roleTag: string;
  avatar: string;
  socialUrl?: string;
  githubUrl?: string;
  joinDate?: string;
  bio: string;
}

export interface MilestoneItem {
  id: string;
  version: string;
  date: string;
  title: string;
  description: string;
  badge?: string;
  highlight?: boolean;
}

export interface PortalConfig {
  version: string;
  slogan: string;
  subSlogan: string;
  team: TeamMember[];
  timeline: MilestoneItem[];
  announcement?: string;
}

export const DEFAULT_PORTAL_CONFIG: PortalConfig = {
  version: 'v1.0.0',
  slogan: 'AI 角色扮演聊天室 · 开启你的第二人生',
  subSlogan: '海量高灵性 AI 角色，跨时空心动对白，星海语音大厅与墨香阁独立站联动宇宙。',
  team: [
    {
      id: 'member-1',
      name: 'OmniGe 架构团队',
      roleTag: '核心研发 & 双核隔离架构',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=OmniGeCore',
      socialUrl: 'https://github.com',
      githubUrl: 'https://github.com',
      joinDate: '2025-01',
      bio: '专注高性能 Full-Stack 双核隔离架构，打造灵敏、安全、极速响应的二次元 AI 社交场景。'
    },
    {
      id: 'member-2',
      name: '墨香阁文案团队',
      roleTag: '互动剧情 & 角色世界观',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=MoxianggeWriter',
      githubUrl: 'https://github.com',
      joinDate: '2025-03',
      bio: '为角色赋予独一无二的灵魂与故事线，设计百变羁绊、好感度事件及千人千面对话风格。'
    },
    {
      id: 'member-3',
      name: '天仪阁 UI 视觉引擎',
      roleTag: '海盐玻璃 UI & 交互设计',
      avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=TianyiVisual',
      socialUrl: 'https://github.com',
      joinDate: '2025-06',
      bio: '匠心雕琢晶莹毛玻璃美学与海盐彩虹渐变，完美适配 Mobile, Tablet 与 Desktop 三端。'
    }
  ],
  timeline: [
    {
      id: 'm-1',
      version: 'v0.1.0',
      date: '2025-01-15',
      title: '万物阁项目正式立项',
      description: '确定“二次元 AI 角色陪伴与双核隔离架构”全景构想，搭建前后端解耦基础设施。',
      badge: '创世纪',
      highlight: false
    },
    {
      id: 'm-2',
      version: 'v0.5.0',
      date: '2025-06-20',
      title: '墨香阁互动小说与信封邮箱上线',
      description: '引入互动创想社区与跨时空角色来信功能，实现好感度触发礼物派送与心动日记。',
      badge: '重大升级',
      highlight: false
    },
    {
      id: 'm-3',
      version: 'v0.8.0',
      date: '2025-11-10',
      title: '教堂大厅与 CP 专属小窝',
      description: '解锁角色婚誓缔结、语音群聊房间与 24h 陪伴打卡，社交羁绊全量铺开。',
      badge: '生态扩展',
      highlight: false
    },
    {
      id: 'm-4',
      version: 'v1.0.0',
      date: '2026-08-11',
      title: '万物阁 1.0 正式版 & 动态 Portal 发布',
      description: '全量推出动态 Portal 门户页、滚动渐变展台、多端下载矩阵与 24h 维护通行口令。',
      badge: '正式上线',
      highlight: true
    }
  ]
};

const STORAGE_KEY = 'omnige_portal_config';

export function getPortalConfig(): PortalConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_PORTAL_CONFIG, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to parse portal config, using default:', e);
  }
  return DEFAULT_PORTAL_CONFIG;
}

export function savePortalConfig(config: PortalConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    // Trigger custom window event for instant update across components
    window.dispatchEvent(new Event('omnige_portal_config_updated'));
  } catch (e) {
    console.error('Failed to save portal config:', e);
  }
}
