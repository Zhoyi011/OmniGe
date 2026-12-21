// client/src/utils/changelogPrivacy.ts
// 更新日志脱敏、分类规范化、本地安全回退格式化纯函数

export type ChangelogCategory =
  | 'feat'
  | 'improve'
  | 'fix'
  | 'perf'
  | 'style'
  | 'docs'
  | 'manual';

export interface ChangelogCategoryMeta {
  key: ChangelogCategory;
  label: string;
  emoji: string;
  discordColor: number;
  badgeClass: string;
}

export interface SanitizedChangelogDraft {
  title: string;
  category: ChangelogCategory;
  bullets: string[];
  content: string;
}

export interface PublicChangelogEntry {
  id: string;
  type: 'release' | 'notice';
  title: string;
  content: string;
  bullets: string[];
  category: ChangelogCategory;
  version?: string;
  aiPolished: boolean;
  createdAt: string;
}

const CATEGORY_META_MAP: Record<ChangelogCategory, ChangelogCategoryMeta> = {
  feat: {
    key: 'feat',
    label: '新功能',
    emoji: '✨',
    discordColor: 0x10b981,
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  },
  improve: {
    key: 'improve',
    label: '优化',
    emoji: '🚀',
    discordColor: 0x0ea5e9,
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
  },
  fix: {
    key: 'fix',
    label: '修复',
    emoji: '🛠️',
    discordColor: 0xf43f5e,
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  },
  perf: {
    key: 'perf',
    label: '性能',
    emoji: '⚡',
    discordColor: 0xf59e0b,
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  },
  style: {
    key: 'style',
    label: '界面',
    emoji: '🎨',
    discordColor: 0x8b5cf6,
    badgeClass:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
  },
  docs: {
    key: 'docs',
    label: '说明',
    emoji: '📝',
    discordColor: 0x3b82f6,
    badgeClass:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  },
  manual: {
    key: 'manual',
    label: '公告',
    emoji: '📢',
    discordColor: 0xec4899,
    badgeClass:
      'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/50 dark:text-pink-300 dark:border-pink-800/70',
  },
};

export function normalizeChangelogCategory(raw?: string | null): ChangelogCategory {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'feat' || val === 'feature' || val === '新功能') return 'feat';
  if (val === 'fix' || val === 'bugfix' || val === 'hotfix' || val === '修复') return 'fix';
  if (val === 'perf' || val === 'performance' || val === '性能') return 'perf';
  if (val === 'style' || val === 'ui' || val === '界面') return 'style';
  if (val === 'docs' || val === 'doc' || val === '说明' || val === '文档') return 'docs';
  if (val === 'manual' || val === 'notice' || val === 'announcement' || val === '公告') {
    return 'manual';
  }
  if (val === 'improve' || val === 'refactor' || val === 'chore' || val === 'opt' || val === '优化') {
    return 'improve';
  }
  return 'improve';
}

export function getChangelogCategoryMeta(raw?: string | null): ChangelogCategoryMeta {
  return CATEGORY_META_MAP[normalizeChangelogCategory(raw)];
}

/**
 * 彻底移除 GitHub 仓库 URL、commit URL、SHA、Git 作者邮箱、SSH 地址等敏感信息。
 * 保证无论是送给 AI、写入数据库、展示在 /changelog 还是推送到 Discord，都绝不暴露仓库线索。
 */
export function stripSensitiveRepoInfo(input: string): string {
  if (!input) return '';
  let text = String(input);

  // Markdown 链接中指向代码托管平台的链接仅保留可读文本
  text = text.replace(
    /\[([^\]]*)\]\((https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com)[^)]*)\)/gi,
    '$1'
  );
  // 移除 GitHub/GitLab/Bitbucket 原始 URL
  text = text.replace(
    /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|gist\.github\.com|api\.github\.com)\/[^\s"'<>）)]*/gi,
    ''
  );
  // 移除 git@ SSH 仓库地址
  text = text.replace(/\bgit@[a-z0-9.-]+:[^\s"'<>]+/gi, '');
  // 移除邮箱地址（避免 Git 作者邮箱泄露）
  text = text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '');
  // 移除 commit / sha 标签与 7-40 位十六进制哈希
  text = text.replace(/\b(?:commit|sha)\s*[:=#]?\s*[a-f0-9]{7,40}\b/gi, '');
  text = text.replace(/\b[a-f0-9]{40}\b/gi, '');
  // 移除 Co-authored-by / Signed-off-by 信息（无论位于行首还是行内）
  text = text.replace(/\b(?:co-authored-by|signed-off-by)\s*:[^\n]*/gi, '');
  // 移除常见仓库路径提示
  text = text.replace(/(?:仓库|repo|repository)\s*[:：]\s*[a-z0-9_.-]+\/[a-z0-9_.-]+/gi, '');
  // 清理残余空括号和多余空白
  text = text.replace(/\(\s*\)|\[\s*\]|（\s*）/g, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

export function sanitizeVersionLabel(raw?: string | null): string | undefined {
  const cleaned = stripSensitiveRepoInfo(String(raw || ''))
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 32);
  if (!cleaned) return undefined;
  // 拒绝纯 7-40 位 commit hash 被误当作版本号
  if (/^[a-f0-9]{7,40}$/i.test(cleaned)) return undefined;
  return cleaned;
}

export function isSafeCommunityUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'discord.gg' ||
      (parsed.hostname === 'discord.com' && parsed.pathname.startsWith('/invite/'))
    );
  } catch {
    return false;
  }
}

export function parseBulletsFromContent(content: string, rawBullets?: unknown): string[] {
  if (Array.isArray(rawBullets)) {
    const list = rawBullets
      .map((item) => stripSensitiveRepoInfo(String(item || '')))
      .map((item) => item.replace(/^[•\-*·\d.、)\s]+/, '').trim())
      .filter(Boolean);
    if (list.length > 0) return list.slice(0, 12);
  }

  const cleaned = stripSensitiveRepoInfo(content);
  if (!cleaned) return [];
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•\-*·\s]+/, '').trim())
    .filter(Boolean);
  return lines.slice(0, 12);
}

function cleanCommitLine(line: string): { prefix?: string; text: string } {
  const stripped = stripSensitiveRepoInfo(line).split(/\r?\n/)[0]?.trim() || '';
  if (!stripped) return { text: '' };
  if (/^merge\b/i.test(stripped)) return { text: '' };
  const match = stripped.match(/^(feat|fix|perf|style|refactor|docs|chore|ci|build|test)(?:\([^)]*\))?!?:\s*(.+)$/i);
  if (match) {
    return {
      prefix: match[1].toLowerCase(),
      text: match[2].trim(),
    };
  }
  return { text: stripped };
}

/**
 * 当 AI 接口未配置或超时时，生成安全的本地脱敏中文更新摘要（绝不回退为原始 GitHub 链接或 SHA）。
 */
export function buildFallbackChangelogEntry(
  rawCommits: string[],
  options?: { version?: string; category?: string }
): SanitizedChangelogDraft {
  const parsedItems: Array<{ prefix?: string; text: string }> = [];
  const seen = new Set<string>();

  for (const raw of rawCommits) {
    const item = cleanCommitLine(raw);
    if (!item.text) continue;
    const dedup = item.text.toLowerCase();
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    parsedItems.push(item);
    if (parsedItems.length >= 10) break;
  }

  let category: ChangelogCategory = options?.category
    ? normalizeChangelogCategory(options.category)
    : 'improve';

  if (!options?.category && parsedItems.length > 0) {
    const prefixes = parsedItems.map((i) => i.prefix).filter(Boolean);
    if (prefixes.includes('feat')) category = 'feat';
    else if (prefixes.includes('fix')) category = 'fix';
    else if (prefixes.includes('perf')) category = 'perf';
    else if (prefixes.includes('style')) category = 'style';
    else if (prefixes.includes('docs')) category = 'docs';
  }

  const bullets =
    parsedItems.length > 0
      ? parsedItems.map((i) => i.text)
      : ['优化了整体使用体验与系统稳定性'];

  const titleByCategory: Record<ChangelogCategory, string> = {
    feat: '新功能上线与体验升级',
    fix: '问题修复与稳定性优化',
    perf: '性能与响应速度优化',
    style: '界面视觉与交互优化',
    docs: '使用说明与内容更新',
    manual: '万物阁系统公告',
    improve: '功能体验优化与常规更新',
  };

  const firstHasChinese = /[\u4e00-\u9fa5]/.test(bullets[0]);
  const title =
    parsedItems.length === 1 && firstHasChinese && bullets[0].length <= 36
      ? bullets[0]
      : options?.version
      ? `版本 ${sanitizeVersionLabel(options.version) || ''} 更新`
          .replace(/\s+/g, ' ')
          .trim()
      : titleByCategory[category];

  return {
    title,
    category,
    bullets,
    content: bullets.map((b) => `• ${b}`).join('\n'),
  };
}

/**
 * 将数据库查询行转换为前端安全公开模型。
 * 强制剥离 sha、url、author 等任何可能暴露仓库或开发者的旧字段。
 */
export function sanitizePublicChangelogRow(row: Record<string, unknown>): PublicChangelogEntry {
  const category = normalizeChangelogCategory(
    typeof row.commit_type === 'string'
      ? row.commit_type
      : typeof row.category === 'string'
      ? row.category
      : undefined
  );
  const rawContent = typeof row.content === 'string' ? row.content : '';
  const bullets = parseBulletsFromContent(rawContent, row.bullets);
  const cleanTitle = stripSensitiveRepoInfo(typeof row.title === 'string' ? row.title : '') || '系统更新';
  const cleanContent = bullets.length > 0 ? bullets.map((b) => `• ${b}`).join('\n') : stripSensitiveRepoInfo(rawContent);
  const rawType = String(row.type || '').toLowerCase();

  return {
    id: String(row.id || ''),
    type: rawType === 'notice' || rawType === 'manual' ? 'notice' : 'release',
    title: cleanTitle,
    content: cleanContent,
    bullets,
    category,
    version: sanitizeVersionLabel(typeof row.version === 'string' ? row.version : undefined),
    aiPolished: Boolean(row.ai_polished),
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}
