// client/src/services/fcmPushDispatch.ts
// 统一非阻断 FCM 推送触发器：供私聊、好友申请、角色审核、系统公告与入群申请复用

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { recordClientLog } from './clientLogService';
import {
  buildDmPushRequestBody,
  buildFriendEventPushRequestBody,
  buildPersonaReviewPushRequestBody,
  buildRoomJoinPushRequestBody,
  buildSystemNotificationPushRequestBody,
  chunkPushTargetUserIds,
  extractPushFailureSummary,
  isValidPushUuid,
  type GenericFcmPushRequestBody,
} from './fcmPushHelpers';

async function invokeFcmPushBatches(
  payloads: GenericFcmPushRequestBody[],
  contextLabel: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  if (!isSupabaseConfigured || payloads.length === 0) return;

  try {
    const results = await Promise.allSettled(
      payloads.map((body) =>
        supabase.functions.invoke('send-fcm-push', {
          body,
        })
      )
    );

    const errors: string[] = [];
    const failureSummaries: string[] = [];
    let totalSent = 0;
    let totalFailed = 0;
    let totalRemovedInvalid = 0;
    let totalTokens = 0;

    for (const outcome of results) {
      if (outcome.status === 'rejected') {
        errors.push(
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason || 'invoke rejected')
        );
        continue;
      }
      const { data, error } = outcome.value;
      if (error) {
        const ctxStatus = Number(
          (error as { context?: { status?: unknown } })?.context?.status ?? 0
        );
        errors.push(
          `${ctxStatus > 0 ? `[HTTP ${ctxStatus}] ` : ''}${error.message || 'send-fcm-push returned error'}`
        );
        const errSummary = extractPushFailureSummary(data);
        if (errSummary) failureSummaries.push(errSummary);
        continue;
      }
      const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      if (rec) {
        totalSent += Number(rec.sent ?? 0) || 0;
        const batchFailed = Number(rec.failed ?? 0) || 0;
        totalFailed += batchFailed;
        totalRemovedInvalid += Number(rec.removedInvalid ?? 0) || 0;
        totalTokens += Number(rec.totalTokens ?? 0) || 0;
        if (batchFailed > 0) {
          const summary = extractPushFailureSummary(rec);
          if (summary) failureSummaries.push(summary);
        }
      }
    }

    if (errors.length > 0 || totalFailed > 0) {
      recordClientLog({
        level: 'warn',
        module: 'fcmPush',
        message:
          errors.length > 0
            ? `${contextLabel}触发 send-fcm-push 失败`
            : `${contextLabel} FCM 推送存在失败 (${totalFailed}/${totalTokens || totalSent + totalFailed})`,
        meta: {
          ...meta,
          sent: totalSent,
          failed: totalFailed,
          removedInvalid: totalRemovedInvalid,
          totalTokens,
          ...(errors.length > 0 ? { errors } : {}),
          ...(failureSummaries.length > 0 ? { failureSummaries } : {}),
        },
      });
    }
  } catch (err) {
    recordClientLog({
      level: 'warn',
      module: 'fcmPush',
      message: `${contextLabel}触发推送异常：${err instanceof Error ? err.message : String(err)}`,
      meta,
    });
  }
}

export async function dispatchDmFcmPush(params: {
  targetUserId: string;
  senderPersonaId: string;
  targetPersonaId?: string | null;
  senderName?: string | null;
  messageId?: string | null;
  content?: string | null;
  isAction?: boolean;
  isAudio?: boolean;
  audioDuration?: number | null;
  isEmoji?: boolean;
}): Promise<void> {
  if (!isValidPushUuid(params.targetUserId) || !isValidPushUuid(params.senderPersonaId)) {
    return;
  }
  const body = buildDmPushRequestBody(params);
  await invokeFcmPushBatches([body], '私聊消息', {
    senderPersonaId: params.senderPersonaId,
    messageId: params.messageId,
  });
}

export async function dispatchFriendEventFcmPush(params: {
  event: 'friend_request' | 'friend_accepted';
  targetUserId: string;
  senderPersonaId: string;
  targetPersonaId: string;
  senderName?: string | null;
  targetPersonaName?: string | null;
  requestMessage?: string | null;
  friendshipId?: string | null;
}): Promise<void> {
  if (
    !isValidPushUuid(params.targetUserId) ||
    !isValidPushUuid(params.senderPersonaId) ||
    !isValidPushUuid(params.targetPersonaId)
  ) {
    return;
  }
  const body = buildFriendEventPushRequestBody(params);
  await invokeFcmPushBatches(
    [body],
    params.event === 'friend_request' ? '好友申请' : '好友通过',
    { friendshipId: params.friendshipId }
  );
}

export async function dispatchPersonaReviewFcmPush(params: {
  event: 'persona_approved' | 'persona_rejected' | 'persona_appeal';
  targetUserId: string;
  personaId?: string | null;
  personaName?: string | null;
  decision?: 'approved' | 'rejected';
  comment?: string | null;
  referenceId?: string | null;
}): Promise<void> {
  if (!isValidPushUuid(params.targetUserId)) return;
  const body = buildPersonaReviewPushRequestBody(params);
  await invokeFcmPushBatches([body], '角色审核通知', {
    event: params.event,
    personaId: params.personaId,
    referenceId: params.referenceId,
  });
}

export async function dispatchSystemBroadcastFcmPush(params: {
  targetUserIds: string[];
  title: string;
  content: string;
  tag?: string;
}): Promise<void> {
  const batches = chunkPushTargetUserIds(params.targetUserIds);
  if (batches.length === 0) return;
  const batchTag = (params.tag || `system-${Date.now().toString(36)}`).slice(0, 120);
  const payloads = batches.map((batchIds) =>
    buildSystemNotificationPushRequestBody({
      targetUserIds: batchIds,
      title: params.title,
      content: params.content,
      tag: batchTag,
    })
  );
  await invokeFcmPushBatches(payloads, '系统通知广播', {
    batchCount: batches.length,
    targetCount: params.targetUserIds.length,
  });
}

export async function dispatchRoomJoinRequestFcmPush(params: {
  roomId: string;
  applicantUserId: string;
  applicantName?: string | null;
  roomName?: string | null;
  isAi?: boolean;
  applicationMessage?: string | null;
}): Promise<void> {
  if (!isValidPushUuid(params.roomId) || !isValidPushUuid(params.applicantUserId)) return;

  try {
    const [{ data: roomRow }, { data: mgrRows }] = await Promise.all([
      supabase
        .from('rooms')
        .select('name, title, creator_user_id')
        .eq('id', params.roomId)
        .maybeSingle(),
      supabase
        .from('room_members')
        .select('user_id, role, status')
        .eq('room_id', params.roomId)
        .eq('status', 'active')
        .in('role', ['owner', 'admin']),
    ]);

    const managerIds = new Set<string>();
    const creatorId =
      roomRow && typeof roomRow.creator_user_id === 'string' ? roomRow.creator_user_id.trim() : '';
    if (isValidPushUuid(creatorId) && creatorId !== params.applicantUserId) {
      managerIds.add(creatorId);
    }
    for (const row of mgrRows || []) {
      const uid = typeof row?.user_id === 'string' ? row.user_id.trim() : '';
      if (isValidPushUuid(uid) && uid !== params.applicantUserId) {
        managerIds.add(uid);
      }
    }

    const batches = chunkPushTargetUserIds(Array.from(managerIds));
    if (batches.length === 0) return;

    const roomLabel =
      (params.roomName || '').trim() ||
      (typeof roomRow?.title === 'string' ? roomRow.title.trim() : '') ||
      (typeof roomRow?.name === 'string' ? roomRow.name.trim() : '') ||
      '万物阁群聊';

    const payloads = batches.map((batchIds) =>
      buildRoomJoinPushRequestBody({
        event: 'room_join_request',
        targetUserIds: batchIds,
        roomId: params.roomId,
        roomName: roomLabel,
        applicantName: params.applicantName,
        isAi: params.isAi,
        applicationMessage: params.applicationMessage,
      })
    );

    await invokeFcmPushBatches(payloads, '入群申请通知', {
      roomId: params.roomId,
      isAi: Boolean(params.isAi),
    });
  } catch (err) {
    recordClientLog({
      level: 'warn',
      module: 'fcmPush',
      message: `查询群管理员并发送入群申请推送异常：${err instanceof Error ? err.message : String(err)}`,
      meta: { roomId: params.roomId },
    });
  }
}

export async function dispatchRoomJoinDecisionFcmPush(params: {
  roomId: string;
  applicantUserId: string;
  approved: boolean;
  roomName?: string | null;
  applicantName?: string | null;
  isAi?: boolean;
}): Promise<void> {
  if (!isValidPushUuid(params.roomId) || !isValidPushUuid(params.applicantUserId)) return;

  const body = buildRoomJoinPushRequestBody({
    event: params.approved ? 'room_join_approved' : 'room_join_rejected',
    targetUserIds: [params.applicantUserId],
    roomId: params.roomId,
    roomName: params.roomName,
    applicantName: params.applicantName,
    isAi: params.isAi,
  });

  await invokeFcmPushBatches(
    [body],
    params.approved ? '入群通过通知' : '入群拒绝通知',
    {
      roomId: params.roomId,
      isAi: Boolean(params.isAi),
    }
  );
}
