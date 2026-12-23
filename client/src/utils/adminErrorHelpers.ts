// client/src/utils/adminErrorHelpers.ts
// 管理后台错误解析（兼容 Supabase PostgrestError 普通对象）与角色申请审核人展示兜底工具

export interface StructuredAdminError {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
  debugSummary: string;
}

export interface PersonaReviewerSummary {
  _id: string;
  username: string;
  displayName?: string;
  avatar?: string;
}

export interface PersonaReviewMetaLike {
  status?: 'pending' | 'approved' | 'rejected' | string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewer?: PersonaReviewerSummary | null;
  reviewComment?: string;
}

/**
 * 提取任意错误（含 Supabase PostgREST 非 Error 实例对象）的 message / code / details / hint。
 * 避免因 `err instanceof Error` 为 false 导致真实错误被静默吞掉。
 */
export function extractSupabaseErrorInfo(
  err: unknown,
  fallbackMessage: string
): StructuredAdminError {
  if (err instanceof Error) {
    const extra = err as Error & {
      code?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    const code = typeof extra.code === 'string' && extra.code.trim() ? extra.code.trim() : undefined;
    const details =
      typeof extra.details === 'string' && extra.details.trim() ? extra.details.trim() : undefined;
    const hint = typeof extra.hint === 'string' && extra.hint.trim() ? extra.hint.trim() : undefined;
    const message = err.message?.trim() || fallbackMessage;
    const debugParts = [message];
    if (code) debugParts.push(`[${code}]`);
    if (details) debugParts.push(`details: ${details}`);
    if (hint) debugParts.push(`hint: ${hint}`);
    return {
      message,
      code,
      details,
      hint,
      debugSummary: debugParts.join(' '),
    };
  }

  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const rawMsg =
      (typeof obj.message === 'string' && obj.message.trim()) ||
      (typeof obj.error_description === 'string' && obj.error_description.trim()) ||
      (typeof obj.error === 'string' && obj.error.trim()) ||
      '';
    const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : undefined;
    const details =
      typeof obj.details === 'string' && obj.details.trim() ? obj.details.trim() : undefined;
    const hint = typeof obj.hint === 'string' && obj.hint.trim() ? obj.hint.trim() : undefined;
    const message = rawMsg || fallbackMessage;
    const debugParts = [message];
    if (code) debugParts.push(`[${code}]`);
    if (details) debugParts.push(`details: ${details}`);
    if (hint) debugParts.push(`hint: ${hint}`);
    return {
      message,
      code,
      details,
      hint,
      debugSummary: debugParts.join(' '),
    };
  }

  if (typeof err === 'string' && err.trim()) {
    const msg = err.trim();
    return {
      message: msg,
      debugSummary: msg,
    };
  }

  return {
    message: fallbackMessage,
    debugSummary: fallbackMessage,
  };
}

/**
 * 将 Supabase / PostgREST 错误包装为保留 code/details/hint 的标准 Error，
 * 并生成面向管理后台用户的友好提示文案。
 */
export function buildDetailedAdminError(err: unknown, fallbackMessage: string): Error {
  const info = extractSupabaseErrorInfo(err, fallbackMessage);
  const formattedMsg =
    info.code && !info.message.includes(info.code)
      ? `${info.message} (${info.code})`
      : info.message;

  const wrapped = new Error(formattedMsg) as Error & {
    code?: string;
    details?: string;
    hint?: string;
    rawMessage?: string;
  };
  wrapped.code = info.code;
  wrapped.details = info.details;
  wrapped.hint = info.hint;
  wrapped.rawMessage = info.message;
  return wrapped;
}

export interface ReviewerDisplayInfo {
  statusLabel: string;
  reviewerName: string;
  reviewerHandle?: string;
  reviewerAvatar?: string;
  isFallbackRecord: boolean;
  reviewedTimeLabel: string;
}

/**
 * 安全解析并格式化角色申请审核人与审核状态/时间，兼容历史无 reviewed_by/reviewed_at 记录或已注销账号
 */
export function resolvePersonaReviewerDisplay(
  persona: PersonaReviewMetaLike | null | undefined
): ReviewerDisplayInfo {
  const status = persona?.status || 'pending';
  const statusLabel =
    status === 'approved' ? '已通过' : status === 'rejected' ? '已拒绝' : '待审核';

  const reviewer = persona?.reviewer || null;
  const rawReviewerId = persona?.reviewedBy ? String(persona.reviewedBy).trim() : '';

  let reviewerName = '历史审核（未记录审核人）';
  let reviewerHandle: string | undefined;
  let reviewerAvatar: string | undefined;
  let isFallbackRecord = true;

  if (reviewer) {
    const display = (reviewer.displayName || '').trim();
    const uname = (reviewer.username || '').trim();
    if (display || uname) {
      reviewerName = display || uname;
      if (uname && display && display !== uname) {
        reviewerHandle = `@${uname}`;
      } else if (uname) {
        reviewerHandle = `@${uname}`;
      }
      reviewerAvatar = reviewer.avatar || undefined;
      isFallbackRecord = false;
    } else if (rawReviewerId) {
      reviewerName = `管理员 (${rawReviewerId.slice(0, 8)}…)`;
      reviewerAvatar = reviewer.avatar || undefined;
      isFallbackRecord = true;
    }
  } else if (rawReviewerId) {
    reviewerName = `已注销或无档案管理员 (${rawReviewerId.slice(0, 8)}…)`;
    isFallbackRecord = true;
  }

  let reviewedTimeLabel = '未记录时间';
  if (persona?.reviewedAt) {
    const ts = new Date(persona.reviewedAt).getTime();
    if (Number.isFinite(ts)) {
      reviewedTimeLabel = new Date(ts).toLocaleString();
    }
  }

  return {
    statusLabel,
    reviewerName,
    reviewerHandle,
    reviewerAvatar,
    isFallbackRecord,
    reviewedTimeLabel,
  };
}
