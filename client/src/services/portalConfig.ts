// client/src/services/portalConfig.ts
import { compareSemver, normalizeVersion, parseSemver } from './appUpdateHelpers';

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

export interface LandingConfig {
  /** 当 versionAutoSync 为 false 时用作手动覆盖展示版本号；开启自动同步时留空或保留历史值均会自动跟随最新构建/发布版本 */
  version: string;
  /** 是否自动同步当前构建/最新发布版本号至首页 `/`（默认 true） */
  versionAutoSync: boolean;
  heroBadge: string;
  slogan: string;
  subSlogan: string;
  announcementEnabled: boolean;
  announcement: string;
  characterModeTitle: string;
  characterModeDesc: string;
  selfModeTitle: string;
  selfModeDesc: string;
  featuredPersonaIds: string[];
}

export interface PortalConfig extends LandingConfig {
  team: TeamMember[];
  timeline: MilestoneItem[];
}

export function formatLandingVersionTag(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const parsed = parseSemver(trimmed);
  if (parsed && parsed.core.length >= 2) {
    return `v${normalizeVersion(trimmed)}`;
  }
  return trimmed.startsWith('v') || trimmed.startsWith('V')
    ? `v${trimmed.slice(1).trim()}`
    : trimmed;
}

/**
 * 解析落地页最终对外展示版本号及来源说明：
 * 1. 若关闭自动同步（versionAutoSync === false）且手动填写了 version，则优先使用手动覆盖值；
 * 2. 否则自动取「构建注入版本号（__APP_VERSION__）」与「远端最新发布版本号（version.json / GitHub Release）」中较高者。
 */
export function resolveLandingDisplayVersion(params: {
  config: Pick<LandingConfig, 'version' | 'versionAutoSync'>;
  buildVersion?: string | null;
  latestReleaseVersion?: string | null;
}): {
  displayVersion: string;
  source: 'manual' | 'release' | 'build' | 'fallback';
} {
  const manualTag = formatLandingVersionTag(params.config.version);
  if (params.config.versionAutoSync === false && manualTag) {
    return { displayVersion: manualTag, source: 'manual' };
  }

  const cleanBuild = normalizeVersion(params.buildVersion || '');
  const cleanRelease = normalizeVersion(params.latestReleaseVersion || '');
  const validBuild = cleanBuild && Boolean(parseSemver(cleanBuild));
  const validRelease = cleanRelease && Boolean(parseSemver(cleanRelease));

  if (validRelease && validBuild) {
    if (compareSemver(cleanRelease, cleanBuild) > 0) {
      return { displayVersion: `v${cleanRelease}`, source: 'release' };
    }
    return { displayVersion: `v${cleanBuild}`, source: 'build' };
  }
  if (validRelease) {
    return { displayVersion: `v${cleanRelease}`, source: 'release' };
  }
  if (validBuild) {
    return { displayVersion: `v${cleanBuild}`, source: 'build' };
  }
  if (manualTag) {
    return { displayVersion: manualTag, source: 'manual' };
  }
  return { displayVersion: 'v1.0.0', source: 'fallback' };
}

export const DEFAULT_LANDING_CONFIG: LandingConfig = {
  version: '',
  versionAutoSync: true,
  heroBadge: '万物阁 OmniGe · 双模式 AI 对戏与社交宇宙',
  slogan: '一面入戏扮演 · 一面真实同行',
  subSlogan:
    '随时在「角色说」与「本人说」之间丝滑切换，与海量性格鲜明的 AI 伙伴及同好共创沉浸对白、语音房共演与墨香阁联动故事。',
  announcementEnabled: false,
  announcement: '',
  characterModeTitle: '角色说 · 沉浸语C对戏',
  characterModeDesc:
    '佩戴专属角色马甲进入群聊或 1v1 对戏，搭配动作神态描写、*动作* 高亮与好感度记忆，随时 @AI 共演推进剧情。',
  selfModeTitle: '本人说 · 真实社交沟通',
  selfModeDesc:
    '一键卸下剧本以真实身份与好友或 AI 伙伴日常畅聊，清晰标记发言身份，打破二次元演绎与真实交友的边界。',
  featuredPersonaIds: [],
};

export const DEFAULT_PORTAL_CONFIG: PortalConfig = {
  ...DEFAULT_LANDING_CONFIG,
  team: [],
  timeline: [],
};

const LANDING_STORAGE_KEY = 'omnige_landing_config';
const LEGACY_STORAGE_KEY = 'omnige_portal_config';

export function normalizeLandingConfig(raw?: Partial<LandingConfig> | null): LandingConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LANDING_CONFIG };

  const rawVersion = typeof raw.version === 'string' ? raw.version.trim() : '';
  const isLegacyDefaultVersion =
    !rawVersion || normalizeVersion(rawVersion) === '1.0.0';

  // 向后兼容旧版配置：
  // - 显式保存了 versionAutoSync 布尔值时严格遵循；
  // - 旧配置未包含 versionAutoSync 时：若为空或仍为旧硬编码默认值 v1.0.0 则自动升级为自动同步，
  //   若管理员曾手动改为自定义版本（如 v1.1.2）则保留手动覆盖模式以免覆盖其意图。
  const versionAutoSync =
    typeof raw.versionAutoSync === 'boolean'
      ? raw.versionAutoSync
      : isLegacyDefaultVersion;

  return {
    version: rawVersion ? formatLandingVersionTag(rawVersion) : '',
    versionAutoSync,
    heroBadge:
      typeof raw.heroBadge === 'string' && raw.heroBadge.trim()
        ? raw.heroBadge.trim()
        : DEFAULT_LANDING_CONFIG.heroBadge,
    slogan:
      typeof raw.slogan === 'string' && raw.slogan.trim()
        ? raw.slogan.trim()
        : DEFAULT_LANDING_CONFIG.slogan,
    subSlogan:
      typeof raw.subSlogan === 'string' && raw.subSlogan.trim()
        ? raw.subSlogan.trim()
        : DEFAULT_LANDING_CONFIG.subSlogan,
    announcementEnabled: Boolean(
      raw.announcementEnabled && typeof raw.announcement === 'string' && raw.announcement.trim()
    ),
    announcement: typeof raw.announcement === 'string' ? raw.announcement : '',
    characterModeTitle:
      typeof raw.characterModeTitle === 'string' && raw.characterModeTitle.trim()
        ? raw.characterModeTitle.trim()
        : DEFAULT_LANDING_CONFIG.characterModeTitle,
    characterModeDesc:
      typeof raw.characterModeDesc === 'string' && raw.characterModeDesc.trim()
        ? raw.characterModeDesc.trim()
        : DEFAULT_LANDING_CONFIG.characterModeDesc,
    selfModeTitle:
      typeof raw.selfModeTitle === 'string' && raw.selfModeTitle.trim()
        ? raw.selfModeTitle.trim()
        : DEFAULT_LANDING_CONFIG.selfModeTitle,
    selfModeDesc:
      typeof raw.selfModeDesc === 'string' && raw.selfModeDesc.trim()
        ? raw.selfModeDesc.trim()
        : DEFAULT_LANDING_CONFIG.selfModeDesc,
    featuredPersonaIds: Array.isArray(raw.featuredPersonaIds)
      ? raw.featuredPersonaIds.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      : [],
  };
}

export function getLandingConfig(): LandingConfig {
  try {
    const raw = localStorage.getItem(LANDING_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      return normalizeLandingConfig(JSON.parse(raw));
    }
  } catch (e) {
    console.warn('Failed to parse landing config, using default:', e);
  }
  return { ...DEFAULT_LANDING_CONFIG };
}

export function saveLandingConfig(config: LandingConfig): void {
  const normalized = normalizeLandingConfig(config);
  try {
    localStorage.setItem(LANDING_STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new Event('omnige_landing_config_updated'));
    window.dispatchEvent(new Event('omnige_portal_config_updated'));
  } catch (e) {
    console.error('Failed to save landing config:', e);
  }
}

export function getPortalConfig(): PortalConfig {
  const landing = getLandingConfig();
  return {
    ...DEFAULT_PORTAL_CONFIG,
    ...landing,
  };
}

export function savePortalConfig(config: Partial<PortalConfig>): void {
  saveLandingConfig(normalizeLandingConfig(config));
}
