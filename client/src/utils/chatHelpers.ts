// client/src/utils/chatHelpers.ts
// 纯逻辑工具：私聊房间 ID 规范化、AI Proxy 请求构造与装备状态计算

export const MAX_AI_PROMPT_LENGTH = 16000;

/**
 * 将两位参与者的 Persona ID 规范化为确定性的私聊 room_id:
 * 格式：dm:{minId}:{maxId}（与数据库 RLS policy 保持严格一致）
 */
export function formatDmRoomId(personaA: string, personaB: string): string {
  const a = (personaA || '').trim();
  const b = (personaB || '').trim();
  if (!a || !b) {
    throw new Error('双方角色 ID 不能为空');
  }
  if (a === b) {
    throw new Error('不能与同一角色创建私聊会话');
  }
  const [first, second] = [a, b].sort();
  return `dm:${first}:${second}`;
}

/**
 * 解析 dm:{id1}:{id2} 格式的私聊 room_id
 */
export function parseDmRoomId(roomId: string): [string, string] | null {
  if (!roomId || !roomId.startsWith('dm:')) return null;
  const parts = roomId.slice(3).split(':').filter(Boolean);
  if (parts.length !== 2) return null;
  return [parts[0], parts[1]];
}

/**
 * 构造发送给 Supabase Edge Function ai-proxy 的标准化请求体
 */
export function buildAiProxyPayload(options: {
  prompt: string;
  systemInstruction?: string;
  model?: string;
}): {
  prompt: string;
  systemInstruction?: string;
  model?: string;
} {
  const cleanPrompt = (options.prompt || '').trim();
  if (!cleanPrompt) {
    throw new Error('提示词不能为空');
  }

  const trimmedPrompt =
    cleanPrompt.length > MAX_AI_PROMPT_LENGTH
      ? cleanPrompt.slice(cleanPrompt.length - MAX_AI_PROMPT_LENGTH)
      : cleanPrompt;

  const cleanSystem = options.systemInstruction?.trim();
  const cleanModel = options.model?.trim();

  return {
    prompt: trimmedPrompt,
    ...(cleanSystem ? { systemInstruction: cleanSystem } : {}),
    ...(cleanModel ? { model: cleanModel } : {}),
  };
}

/**
 * 掩码显示 API Key（仅保留前 4 位与后 4 位）
 */
export function maskSecretKey(rawKey?: string | null): string {
  const clean = (rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 10) return `${clean.slice(0, 2)}****`;
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}
