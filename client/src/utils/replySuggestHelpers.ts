// client/src/utils/replySuggestHelpers.ts
// 「灵感回复」上下文整理、当前发言身份（角色说 / 本人说）语气分析与回复清洗

export type SuggestSpeakerMode = 'character' | 'self';

export interface SuggestMessageLike {
  _id?: string;
  content: string;
  isAction?: boolean;
  isEmoji?: boolean;
  isAudio?: boolean;
  isRecalled?: boolean;
  isDeleted?: boolean;
  speakMode?: 'character' | 'self';
  userId?: { _id?: string } | null;
  personaId?: {
    _id?: string;
    name?: string;
    displayName?: string;
    personality?: string;
    speakingTone?: string;
  } | null;
  metadata?: {
    speakerMode?: 'character' | 'self';
    isAiReply?: boolean;
    aiPersonaName?: string;
    [key: string]: unknown;
  };
}

export interface SuggestTranscriptEntry {
  role: 'self' | 'other';
  speakerLabel: string;
  text: string;
  isOwnIdentity: boolean;
}

export interface SpeakerStyleProfile {
  speakerMode: SuggestSpeakerMode;
  speakerName: string;
  personaDescription?: string;
  sampleCount: number;
  avgLength: number;
  targetMaxChars: number;
  usesActions: boolean;
  recentOwnSamples: string[];
  transcript: SuggestTranscriptEntry[];
}

export function formatChatMessageForSuggest(
  msg: Pick<SuggestMessageLike, 'content' | 'isEmoji' | 'isAudio' | 'isAction'>
): string {
  if (msg.isEmoji) return '[发了一个表情]';
  if (msg.isAudio) return '[发了一条语音]';
  const raw = (msg.content || '').trim();
  if (!raw) return '';

  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed?.type === 'music') {
        const title =
          typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '歌曲';
        const artistRaw =
          typeof parsed.artist === 'string' ? parsed.artist.trim() : '';
        const artist = artistRaw ? ` - ${artistRaw}` : '';
        return `[分享了音乐《${title}》${artist}]`;
      }
      if (parsed?.type === 'red_packet') {
        return '[发了一个红包]';
      }
      if (parsed?.type === 'code_bundle') {
        const title =
          typeof parsed.title === 'string' && parsed.title.trim()
            ? parsed.title.trim()
            : 'frontend-code';
        const count = Array.isArray(parsed.files) ? parsed.files.length : 1;
        return count > 1
          ? `[分享了前端代码: ${title} 等 ${count} 个文件]`
          : `[分享了前端代码: ${title}]`;
      }
    } catch {
      // treat as normal text
    }
  }

  return raw.replace(/\s+/g, ' ').trim();
}

function isSelfSpeakMessage(msg: SuggestMessageLike): boolean {
  return msg.speakMode === 'self' || msg.metadata?.speakerMode === 'self';
}

function getMessageSpeakerLabel(msg: SuggestMessageLike): string {
  if (msg.metadata?.isAiReply && msg.metadata?.aiPersonaName) {
    return String(msg.metadata.aiPersonaName);
  }
  if (isSelfSpeakMessage(msg)) {
    const baseName = msg.personaId?.displayName || msg.personaId?.name;
    return baseName ? `${baseName}(本人说)` : '成员(本人说)';
  }
  return msg.personaId?.displayName || msg.personaId?.name || '成员';
}

export function buildSpeakerAwareSuggestContext(params: {
  messages: readonly SuggestMessageLike[];
  speakerMode: SuggestSpeakerMode;
  currentUserId?: string;
  currentUserName?: string;
  selectedPersona?: {
    _id?: string;
    name?: string;
    displayName?: string;
    description?: string;
    personality?: string;
    speakingTone?: string;
    speechStyleConfig?: {
      personality?: string;
      speakingTone?: string;
      sampleLine?: string;
    };
  } | null;
}): SpeakerStyleProfile {
  const {
    messages,
    speakerMode,
    currentUserId,
    currentUserName,
    selectedPersona,
  } = params;

  const speakerName =
    speakerMode === 'self'
      ? (currentUserName || '我').trim()
      : (selectedPersona?.displayName || selectedPersona?.name || currentUserName || '当前角色').trim();

  const resolvedPersonality =
    selectedPersona?.speechStyleConfig?.personality || selectedPersona?.personality;
  const resolvedTone =
    selectedPersona?.speechStyleConfig?.speakingTone || selectedPersona?.speakingTone;
  const personaDescParts =
    speakerMode === 'character'
      ? [
          resolvedPersonality ? `性格：${resolvedPersonality}` : '',
          resolvedTone ? `口吻：${resolvedTone}` : '',
          selectedPersona?.description
            ? `设定：${selectedPersona.description.slice(0, 60)}`
            : '',
        ].filter(Boolean)
      : [];

  const validMessages = messages
    .filter((m) => m && !m.isRecalled && !m.isDeleted)
    .slice(-30);

  const ownTextSamples: string[] = [];
  const otherTextLengths: number[] = [];
  let ownActionCount = 0;

  const transcriptEntries: SuggestTranscriptEntry[] = [];

  for (const msg of validMessages) {
    const text = formatChatMessageForSuggest(msg);
    if (!text) continue;

    const norm = (val: unknown) => (typeof val === 'string' ? val.trim() : '');
    const normalizedCurrentUserId = norm(currentUserId);
    const normalizedPersonaId = norm(selectedPersona?._id);
    const msgSelf = isSelfSpeakMessage(msg);
    const sameUser = Boolean(
      normalizedCurrentUserId && norm(msg.userId?._id) === normalizedCurrentUserId
    );
    const samePersona = Boolean(
      normalizedPersonaId && norm(msg.personaId?._id) === normalizedPersonaId
    );

    const isOwnIdentity =
      speakerMode === 'self'
        ? msgSelf && sameUser
        : !msgSelf && samePersona && !msg.metadata?.isAiReply;

    const isSpecialTag = /^\[(?:发了一个表情|发了一条语音|分享了音乐|发了一个红包)/.test(
      text
    );

    if (isOwnIdentity && !isSpecialTag) {
      ownTextSamples.push(text);
      if (msg.isAction || /\*[^*\n]{2,}\*/.test(text)) {
        ownActionCount += 1;
      }
    } else if (!isSpecialTag) {
      otherTextLengths.push(text.length);
    }

    transcriptEntries.push({
      role: isOwnIdentity ? 'self' : 'other',
      speakerLabel: isOwnIdentity
        ? `${speakerName}${speakerMode === 'self' ? '(本人说)' : '(当前角色)'}`
        : getMessageSpeakerLabel(msg),
      text,
      isOwnIdentity,
    });
  }

  const recentOwnSamples = ownTextSamples.slice(-5);
  const lengthSource =
    recentOwnSamples.length > 0 ? recentOwnSamples.map((s) => s.length) : otherTextLengths.slice(-8);

  const rawAvg =
    lengthSource.length > 0
      ? Math.round(lengthSource.reduce((sum, n) => sum + n, 0) / lengthSource.length)
      : 16;

  // 若近期说话一直很简短（例如几字到十来字），目标上限紧贴习惯，绝不强行写 60 字小作文
  const avgLength = Math.max(4, Math.min(80, rawAvg));
  const targetMaxChars =
    recentOwnSamples.length > 0
      ? Math.max(14, Math.min(45, Math.round(avgLength * 1.6 + 6)))
      : Math.max(16, Math.min(36, Math.round(avgLength * 1.3 + 8)));

  const usesActions =
    speakerMode === 'character' && ownActionCount > 0;

  return {
    speakerMode,
    speakerName,
    personaDescription: personaDescParts.join('；') || undefined,
    sampleCount: recentOwnSamples.length,
    avgLength,
    targetMaxChars,
    usesActions,
    recentOwnSamples,
    transcript: transcriptEntries.slice(-14),
  };
}

export function buildInspirationReplyPrompts(profile: SpeakerStyleProfile): {
  systemPrompt: string;
  userPrompt: string;
} {
  const transcriptText = profile.transcript
    .map((m) => `${m.speakerLabel}: ${m.text}`)
    .join('\n');

  const ownSamplesText =
    profile.recentOwnSamples.length > 0
      ? profile.recentOwnSamples.map((s, i) => `${i + 1}. ${s}`).join('\n')
      : '';

  if (profile.speakerMode === 'self') {
    const systemPrompt = [
      '你是万物阁（OmniGe）群聊的「灵感回复」助手。',
      '用户当前处于【本人说】模式：即以真人自己日常聊天的口吻发言，而不是扮演虚拟角色。',
      '严格要求：',
      '1. 完全像真人在微信/群聊里打字回消息那样自然、口语化、有接话感。',
      '2. 绝对不要写小说体旁白或动作描写（禁止出现 *撑着下巴*、*敲桌子*、*挑眉* 等内容）。',
      `3. 控制长度贴近用户平时打字习惯（建议 ${Math.min(profile.avgLength + 8, profile.targetMaxChars)} 字左右，简洁自然，不要长篇大论）。`,
      '4. 只输出一条可直接发送的回复正文，不要加引号、前缀或解释。',
    ].join('\n');

    const userPrompt = [
      transcriptText ? `最近群聊记录：\n${transcriptText}` : '当前群聊暂无更多上下文。',
      ownSamplesText
        ? `\n你本人最近的发言习惯（请模仿其字数长度、标点与语气词，但不要照搬原话）：\n${ownSamplesText}`
        : '',
      `\n请以「${profile.speakerName}（本人说）」的身份，紧扣最后几句对话给出一条 ${profile.targetMaxChars} 字以内的自然真人回复：`,
    ]
      .filter(Boolean)
      .join('\n');

    return { systemPrompt, userPrompt };
  }

  // 角色说模式：贴合角色口吻 + 真实近期发言习惯，不强行塞 AI 腔动作描写
  const actionRule = profile.usesActions
    ? '该角色最近发言偶有动作描写，可仅在必要时带极短动作；如纯对话更自然则直接说台词。'
    : '该角色近期发言以口语对话为主，请直接输出自然对话，不要硬塞 *动作描写* 或小说腔旁白。';

  const systemPrompt = [
    '你是万物阁（OmniGe）群聊的「灵感回复」助手。',
    '用户当前处于【角色说】模式，需要紧跟刚刚的对话接一句话。',
    '严格要求：',
    '1. 像真人互动一样接话，禁止套话（例如“无奈地撑着下巴”“指尖轻敲”“嘴角勾起一抹弧度”等 AI 味模板句）。',
    `2. ${actionRule}`,
    `3. 回复字数贴近该角色最近的说话长度（平均约 ${profile.avgLength} 字，建议控制在 ${profile.targetMaxChars} 字以内，简短有力）。`,
    '4. 只输出一条可直接发送的正文，不要加说话人前缀、引号或多余说明。',
  ].join('\n');

  const userPrompt = [
    `当前发言角色：${profile.speakerName}${
      profile.personaDescription ? `（${profile.personaDescription}）` : ''
    }`,
    transcriptText ? `\n最近群聊记录：\n${transcriptText}` : '\n当前群聊暂无更多上下文。',
    ownSamplesText
      ? `\n该角色最近的发言样本（请学习其句子长短、语癖与情绪温度）：\n${ownSamplesText}`
      : '',
    `\n请紧接上下文，以「${profile.speakerName}」的口吻给出一条自然简短的下一句回复（${profile.targetMaxChars} 字以内）：`,
  ]
    .filter(Boolean)
    .join('\n');

  return { systemPrompt, userPrompt };
}

export function sanitizeSuggestedReply(
  rawReply: string,
  speakerMode: SuggestSpeakerMode,
  speakerName?: string
): string {
  let clean = (rawReply || '').trim();
  if (!clean) return '';

  // 去掉模型偶尔输出的说话人前缀，如 "角色名：" 或 "本人:"
  if (speakerName) {
    const escaped = speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(`^${escaped}(?:\\([^)]*\\))?[：:]\\s*`), '');
  }
  clean = clean.replace(/^(?:回复|建议|台词)[：:]\s*/i, '');

  // 去掉首尾成对引号（最多剥离两层嵌套）
  for (let i = 0; i < 2; i += 1) {
    if (
      (clean.startsWith('"') && clean.endsWith('"')) ||
      (clean.startsWith('“') && clean.endsWith('”')) ||
      (clean.startsWith('「') && clean.endsWith('」'))
    ) {
      clean = clean.slice(1, -1).trim();
    } else {
      break;
    }
  }

  // 本人说模式绝不允许带舞台动作描写 *...*
  if (speakerMode === 'self') {
    const strippedActions = clean.replace(/\*[^*\n]{1,60}\*/g, '').replace(/\s+/g, ' ').trim();
    if (strippedActions) {
      clean = strippedActions;
    }
  }

  const normalized = clean.replace(/\r?\n+/g, ' ').trim();
  return normalized.length > 240 ? normalized.slice(0, 240).trim() : normalized;
}
