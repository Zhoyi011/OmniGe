// client/src/utils/aiRichReply.ts
// AI 富媒体结构化回复解析、音乐推荐意图字段提取与原始标记/Markdown 清洗

export interface AiMusicRecommendation {
  title: string;
  artist?: string;
  platform?: 'youtube' | 'bilibili';
  query?: string;
}

export interface ParsedStructuredAiReply {
  speakMode: 'character' | 'self';
  messages: string[];
  musicRecommendations: AiMusicRecommendation[];
}

export const AI_MUSIC_INTENT_INSTRUCTION = [
  '【富媒体音乐卡片能力】',
  '- 仅当用户明确询问推荐歌曲、想听什么歌、找歌名、或聊天明确围绕听歌氛围与音乐分享展开时，可在返回 JSON 中附带 musicRecommendations 数组（建议 1 首，最多 2 首），格式：',
  '  "musicRecommendations": [{ "title": "歌名", "artist": "原唱歌手", "platform": "youtube", "query": "歌名 歌手" }]',
  '- 日常闲聊、对戏、答疑等非音乐主题，严禁输出 musicRecommendations，也严禁编造任何 YouTube/Bilibili 链接或 JSON 文本放进对话正文。',
  '- 对话正文中禁止出现未渲染的代码块 ```json 或大括号 JSON。',
].join('\n');

function stripMarkdownFences(raw: string): string {
  return raw
    .replace(/^\s*```(?:json|JSON)?\s*\n?/, '')
    .replace(/\n?\s*```\s*$/, '')
    .trim();
}

export function sanitizeAiDisplayText(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/```(?:json|JSON)?[\s\S]*?```/g, (block) => {
      // 若模型意外输出了整块 JSON，尝试提取其中可读文本，否则去除围栏本身
      const inner = stripMarkdownFences(block);
      if (inner.startsWith('{') && inner.endsWith('}')) {
        try {
          const obj = JSON.parse(inner) as Record<string, unknown>;
          if (Array.isArray(obj.messages)) {
            return obj.messages.filter((m): m is string => typeof m === 'string').join('\n');
          }
          if (typeof obj.reply === 'string') return obj.reply;
          if (typeof obj.content === 'string') return obj.content;
        } catch {
          // fall through
        }
        return '';
      }
      return inner;
    })
    // 清理误泄露的 [music: ...] 占位标记
    .replace(/\[(?:music|音乐卡片)[:：]\s*([^\]]+)\]/gi, '🎵 $1')
    // 清理行首 markdown 标题井号（保留正文内容，避免影响角色 #123 编号）
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    // 清理无序列表前缀 "- " / "* " 转为整洁圆点（仅限行首空格后带空白符）
    .replace(/(^|\n)\s*[-•]\s+/g, '$1· ')
    // 保留单星号 *动作* 与全角【动作】（心理），仅替换双星号 **加粗** 避免在无 Markdown 解析的气泡内露出 raw **
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    // 清理行内反引号 `code`
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // 若整段仍然是类似未解析出来的残缺 JSON 字段外壳，清理干净
  if (/^\s*\{\s*"speakMode"\s*:/.test(text)) {
    const quotedMsgs = Array.from(text.matchAll(/"messages"\s*:\s*\[([\s\S]*?)\]/g))[0]?.[1];
    if (quotedMsgs) {
      const items = Array.from(quotedMsgs.matchAll(/"((?:\\.|[^"\\])*)"/g)).map((m) =>
        m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim()
      );
      if (items.length > 0) {
        text = items.join('\n');
      }
    }
  }

  return text.trim();
}

function normalizeMusicRecommendationItem(raw: unknown): AiMusicRecommendation | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const artist = typeof obj.artist === 'string' ? obj.artist.trim() : '';
  const rawQuery = typeof obj.query === 'string' ? obj.query.trim() : '';
  const rawPlatform = typeof obj.platform === 'string' ? obj.platform.trim().toLowerCase() : '';
  const platform: 'youtube' | 'bilibili' =
    rawPlatform === 'bilibili' ? 'bilibili' : 'youtube';

  const finalTitle = title || rawQuery;
  if (!finalTitle) return null;

  return {
    title: finalTitle,
    artist: artist || undefined,
    platform,
    query: rawQuery || [finalTitle, artist].filter(Boolean).join(' '),
  };
}

function extractBalancedJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripMarkdownFences(raw);
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // continue scanning
  }

  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx !== -1 && endIdx > startIdx) {
    const candidate = cleaned.slice(startIdx, endIdx + 1);
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // ignore parse failure
    }
  }

  return null;
}

export function parseStructuredAiReply(
  rawText: string,
  fallbackSpeakMode: 'character' | 'self',
  maxTextMessages = 3
): ParsedStructuredAiReply {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return { speakMode: fallbackSpeakMode, messages: [], musicRecommendations: [] };
  }

  const parsedObj = extractBalancedJsonObject(trimmed);
  if (parsedObj) {
    const speakMode: 'character' | 'self' =
      parsedObj.speakMode === 'self' || parsedObj.speakMode === 'character'
        ? parsedObj.speakMode
        : fallbackSpeakMode;

    const rawMusicList = Array.isArray(parsedObj.musicRecommendations)
      ? parsedObj.musicRecommendations
      : parsedObj.musicRecommendation
      ? [parsedObj.musicRecommendation]
      : [];

    const musicRecommendations = rawMusicList
      .map(normalizeMusicRecommendationItem)
      .filter((item): item is AiMusicRecommendation => item !== null)
      .slice(0, 2);

    const rawMsgs = Array.isArray(parsedObj.messages)
      ? parsedObj.messages
      : typeof parsedObj.reply === 'string'
      ? [parsedObj.reply]
      : typeof parsedObj.content === 'string'
      ? [parsedObj.content]
      : typeof parsedObj.text === 'string'
      ? [parsedObj.text]
      : [];

    const messages = rawMsgs
      .map((m) => (typeof m === 'string' ? sanitizeAiDisplayText(m) : ''))
      .filter(Boolean)
      .slice(0, maxTextMessages);

    if (messages.length > 0 || musicRecommendations.length > 0) {
      return {
        speakMode,
        messages,
        musicRecommendations,
      };
    }
  }

  const cleanedText = sanitizeAiDisplayText(trimmed);
  const lines = cleanedText
    .split(/\n{2,}/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, maxTextMessages);

  return {
    speakMode: fallbackSpeakMode,
    messages: lines.length > 0 ? lines : [cleanedText].filter(Boolean),
    musicRecommendations: [],
  };
}
