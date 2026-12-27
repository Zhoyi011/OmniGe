// client/src/services/mappers.ts
// 将 Supabase PostgreSQL 数据行映射为前端既有业务模型（零 Mock 依赖）

import { DEFAULT_AVATAR_URL, resolvePersonaAvatar } from '../constants/assets';
import {
  resolveForegroundPostAuthor,
  resolveRoomOwnerPersonaInfo,
} from '../utils/personaIdentityHelpers';
import type { Message, Persona, Post, Room, VoiceRoom, Feedback } from './api';
import { normalizeBannedWords } from '../utils/bannedWordFilter';
import { resolvePersonaNumber } from '../utils/personaNumber';
import {
  normalizeModeratedImages,
  type MediaModerationStatus,
} from './moderationService';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function mapDbPersona(row: Record<string, unknown>): Persona {
  const owner = asRecord(row.profiles);
  const equippedObj = asRecord(row.equipped) || {};

  const rawCategory = row.category;
  const category: 'public' | 'original' | 'ai' =
    rawCategory === 'original' || rawCategory === 'ai' || rawCategory === 'public'
      ? rawCategory
      : row.role_mode === 'oc'
      ? 'original'
      : 'public';

  const roleMode: 'normal' | 'oc' =
    category === 'original' || row.role_mode === 'oc' ? 'oc' : 'normal';

  const aiOrigin: 'public' | 'original' | null =
    category === 'ai' ? (row.ai_origin === 'public' ? 'public' : 'original') : null;

  const isOriginal = category === 'original' || (category === 'ai' && aiOrigin === 'original');
  const rawInstanceNumber =
    row.instance_number != null
      ? Number(row.instance_number)
      : row.same_name_number != null
      ? Number(row.same_name_number)
      : null;
  const instanceNumber = isOriginal ? null : rawInstanceNumber;

  const speechStyleConfig =
    row.speech_style_config && typeof row.speech_style_config === 'object'
      ? (row.speech_style_config as Persona['speechStyleConfig'])
      : undefined;

  return {
    _id: String(row.id),
    name: String(row.name || '未命名角色'),
    displayName: String(row.display_name || row.name || '未命名角色'),
    description: String(row.description || ''),
    bio: String(row.bio || ''),
    avatar: resolvePersonaAvatar({
      id: row.id ? String(row.id) : null,
      linkedId: row.linked_ai_persona_id ? String(row.linked_ai_persona_id) : null,
      name: row.name ? String(row.name) : null,
      category,
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    }),
    tags: Array.isArray(row.tags) ? row.tags : [],
    status: (row.status as Persona['status']) || 'approved',
    roleMode,
    category,
    aiOrigin,
    baseCharacterKey: row.base_character_key ? String(row.base_character_key) : undefined,
    instanceNumber,
    sameNameNumber: instanceNumber ?? undefined,
    speechStyleConfig,
    linkedAiPersonaId: row.linked_ai_persona_id ? String(row.linked_ai_persona_id) : null,
    isPublic: row.is_public !== false,
    userId: row.user_id ? String(row.user_id) : undefined,
    usageCount: Number(row.usage_count ?? 0),
    viewCount: Number(row.view_count ?? 0),
    likeCount: Number(row.like_count ?? 0),
    postsCount: Number(row.posts_count ?? 0),
    signature: String(row.signature || ''),
    friendCode: row.friend_code ? String(row.friend_code) : undefined,
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : undefined,
    createdBy: {
      _id: String(row.user_id || owner?.id || ''),
      username: String(owner?.display_name || owner?.username || '星海旅人'),
    },
    createdAt: String(row.created_at || new Date().toISOString()),
    reviewComment: row.review_comment ? String(row.review_comment) : undefined,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewer:
      row.reviewer && typeof row.reviewer === 'object'
        ? {
            _id: String((row.reviewer as Record<string, unknown>).id || row.reviewed_by || ''),
            username: String(
              (row.reviewer as Record<string, unknown>).username ||
                (row.reviewer as Record<string, unknown>).display_name ||
                ''
            ),
            displayName: (row.reviewer as Record<string, unknown>).display_name
              ? String((row.reviewer as Record<string, unknown>).display_name)
              : undefined,
            avatar: (row.reviewer as Record<string, unknown>).avatar_url
              ? String((row.reviewer as Record<string, unknown>).avatar_url)
              : undefined,
          }
        : null,
    homepage:
      row.homepage && typeof row.homepage === 'object'
        ? (row.homepage as Persona['homepage'])
        : undefined,
    totalGuardianAmount: Number(row.guardian_value ?? 0),
    relationships: Array.isArray(row.relationships) ? row.relationships : [],
    equipped: {
      avatarFrame: typeof equippedObj.avatarFrame === 'string' ? equippedObj.avatarFrame : undefined,
      ring: typeof equippedObj.ring === 'string' ? equippedObj.ring : undefined,
      relationshipCard:
        typeof equippedObj.relationshipCard === 'string'
          ? equippedObj.relationshipCard
          : undefined,
      avatarFrameUrl:
        typeof equippedObj.avatarFrameUrl === 'string' ? equippedObj.avatarFrameUrl : undefined,
      avatarFrameId:
        typeof equippedObj.avatarFrameId === 'string' ? equippedObj.avatarFrameId : undefined,
    },
    avatarFrame: typeof equippedObj.avatarFrame === 'string' ? equippedObj.avatarFrame : null,
    level: Number(row.level ?? 1),
    exp: Number(row.exp ?? 0),
    title: String(row.title || '初入星海'),
  };
}

export function mapDbRoom(row: Record<string, unknown>): Room {
  const members = Array.isArray(row.room_members) ? row.room_members : [];
  const activeMembers = members.filter((m) => {
    const mr = asRecord(m);
    return !mr?.status || mr.status === 'active';
  });
  const ownerInfo = resolveRoomOwnerPersonaInfo(row);

  return {
    _id: String(row.id),
    name: String(row.name || '未命名房间'),
    description: String(row.description || ''),
    avatar:
      typeof row.avatar_url === 'string' && row.avatar_url ? row.avatar_url : DEFAULT_AVATAR_URL,
    announcement: String(row.announcement || ''),
    createdBy: row.creator_user_id ? String(row.creator_user_id) : undefined,
    creatorUserId: row.creator_user_id ? String(row.creator_user_id) : undefined,
    creatorPersonaId: ownerInfo.creatorPersonaId,
    creatorName: ownerInfo.creatorName,
    creatorAvatar: ownerInfo.creatorAvatar,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
    isPublic: row.is_public !== false,
    requireApproval: Boolean(row.require_approval),
    isActive: row.is_active !== false,
    memberCount: activeMembers.length || Number(row.member_count ?? 0),
    onlineCount: Number(row.online_count ?? 0),
    inviteCode: row.invite_code ? String(row.invite_code) : undefined,
    pinnedMessages: Array.isArray(row.pinned_messages) ? row.pinned_messages : [],
    headerBg: row.header_bg ? String(row.header_bg) : undefined,
    accentColor: row.accent_color ? String(row.accent_color) : undefined,
    bannedWords: normalizeBannedWords(row.banned_words),
    allowSensitiveImages: Boolean(row.allow_sensitive_images),
  };
}

export function mapDbMessage(row: Record<string, unknown>): Message {
  const persona = asRecord(row.personas);
  const equipped = asRecord(persona?.equipped) || {};
  const replyRow = asRecord(row.reply_message);
  const metadata = asRecord(row.metadata) || {};
  const isAiReply = Boolean(metadata.isAiReply) || Boolean(row.ai_persona_id) || persona?.category === 'ai';
  const speakMode: 'character' | 'self' =
    row.speak_mode === 'self' || metadata.speakerMode === 'self' ? 'self' : 'character';

  const rawCategory = persona?.category ?? metadata.personaCategory;
  const rawRoleMode = persona?.role_mode ?? metadata.personaRoleMode;
  const pCategory: 'public' | 'original' | 'ai' =
    rawCategory === 'original' || rawCategory === 'ai' || rawCategory === 'public'
      ? rawCategory
      : rawRoleMode === 'oc'
      ? 'original'
      : 'public';
  const rawAiOrigin = persona?.ai_origin ?? metadata.personaAiOrigin;
  const pAiOrigin: 'public' | 'original' | null =
    pCategory === 'ai' ? (rawAiOrigin === 'public' ? 'public' : 'original') : null;
  const pIsOriginal = pCategory === 'original' || (pCategory === 'ai' && pAiOrigin === 'original');
  const rawMetaInstance = metadata.personaInstanceNumber != null ? Number(metadata.personaInstanceNumber) : undefined;
  const pInstanceNum = pIsOriginal
    ? undefined
    : persona?.instance_number != null
    ? Number(persona.instance_number)
    : persona?.same_name_number != null
    ? Number(persona.same_name_number)
    : Number.isFinite(rawMetaInstance)
    ? rawMetaInstance
    : undefined;

  const resolvedFrame =
    (typeof equipped.avatarFrame === 'string' && equipped.avatarFrame) ||
    (typeof metadata.personaAvatarFrame === 'string' && metadata.personaAvatarFrame) ||
    null;

  return {
    _id: String(row.id),
    content: String(row.content || ''),
    isAction: Boolean(row.is_action),
    isPat: Boolean(row.is_pat),
    patData: asRecord(row.pat_data),
    mentions: Array.isArray(row.mentions) ? row.mentions : [],
    isAudio: Boolean(row.is_audio),
    audioUrl: typeof row.audio_url === 'string' && row.audio_url ? row.audio_url : undefined,
    audioDuration: row.audio_duration != null ? Number(row.audio_duration) : undefined,
    isEmoji: Boolean(row.is_emoji),
    emojiUrl: typeof row.emoji_url === 'string' && row.emoji_url ? row.emoji_url : undefined,
    speakMode,
    aiPersonaId: row.ai_persona_id
      ? String(row.ai_persona_id)
      : metadata.aiPersonaId
      ? String(metadata.aiPersonaId)
      : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    roomId: String(row.room_id || row.dm_key || ''),
    personaId: isAiReply && !persona
      ? {
          _id: String(row.ai_persona_id || metadata.aiPersonaId || `ai-${row.id}`),
          name: String(metadata.aiPersonaName || metadata.personaName || 'AI 伙伴'),
          displayName: String(metadata.aiPersonaName || metadata.personaDisplayName || metadata.personaName || 'AI 伙伴'),
          avatar: resolvePersonaAvatar({
            id: row.ai_persona_id
              ? String(row.ai_persona_id)
              : metadata.aiPersonaId
              ? String(metadata.aiPersonaId)
              : null,
            name: metadata.aiPersonaName ? String(metadata.aiPersonaName) : null,
            category: 'ai',
            isAi: true,
            avatarUrl: metadata.aiPersonaAvatar ? String(metadata.aiPersonaAvatar) : null,
          }),
          category: 'ai',
          roleMode: rawRoleMode === 'oc' ? 'oc' : 'normal',
          aiOrigin: pAiOrigin,
          instanceNumber: pInstanceNum ?? null,
          sameNameNumber: pInstanceNum,
          isAi: true,
          avatarFrame: resolvedFrame || undefined,
          equipped: { avatarFrame: resolvedFrame || undefined },
          level: 1,
          title: 'AI 共演',
        }
      : {
          _id: String(persona?.id || row.persona_id || row.sender_persona_id || ''),
          name: String(persona?.name || metadata.personaName || '旅人'),
          displayName: String(persona?.display_name || persona?.name || metadata.personaDisplayName || metadata.personaName || '旅人'),
          avatar: resolvePersonaAvatar({
            id: persona?.id
              ? String(persona.id)
              : row.persona_id
              ? String(row.persona_id)
              : row.sender_persona_id
              ? String(row.sender_persona_id)
              : null,
            linkedId: row.ai_persona_id
              ? String(row.ai_persona_id)
              : metadata.aiPersonaId
              ? String(metadata.aiPersonaId)
              : null,
            name: persona?.name || metadata.personaName ? String(persona?.name || metadata.personaName) : null,
            category: pCategory,
            isAi: isAiReply,
            avatarUrl: persona?.avatar_url || metadata.personaAvatar ? String(persona?.avatar_url || metadata.personaAvatar) : null,
          }),
          category: pCategory,
          roleMode: rawRoleMode === 'oc' ? 'oc' : 'normal',
          aiOrigin: pAiOrigin,
          instanceNumber: pInstanceNum ?? null,
          sameNameNumber: pInstanceNum,
          isAi: isAiReply,
          avatarFrame: resolvedFrame || undefined,
          equipped: { avatarFrame: resolvedFrame || undefined },
          level: Number(persona?.level ?? 1),
          title: String(persona?.title || '初入星海'),
        },
    userId: {
      _id: String(row.user_id || row.sender_user_id || ''),
    },
    isRecalled: Boolean(row.is_recalled),
    isDeleted: Boolean(row.is_deleted || row.is_deleted_by_sender || row.is_deleted_by_receiver),
    type: row.type ? String(row.type) : metadata.imageUrl ? 'image' : undefined,
    moderationStatus: (() => {
      const col = row.moderation_status;
      const metaStatus = metadata.moderationStatus;
      if (col === 'blocked' || metaStatus === 'blocked') return 'blocked';
      if (col === 'warning' || metaStatus === 'warning') return 'warning';
      if (col === 'pending' || metaStatus === 'pending') return 'pending';
      if (col === 'safe' || metaStatus === 'safe') return 'safe';
      return 'safe';
    })() as MediaModerationStatus,
    mediaPublicIds: Array.isArray(row.media_public_ids)
      ? row.media_public_ids.map((id: unknown) => String(id))
      : [],
    moderationMeta:
      row.moderation_meta && typeof row.moderation_meta === 'object'
        ? (row.moderation_meta as Record<string, unknown>)
        : {},
    replyTo: replyRow
      ? {
          _id: String(replyRow.id),
          content: String(replyRow.content || ''),
          isRecalled: Boolean(replyRow.is_recalled),
          isDeleted: Boolean(replyRow.is_deleted),
          userId: replyRow.user_id ? String(replyRow.user_id) : undefined,
          personaId: replyRow.persona_id ? String(replyRow.persona_id) : undefined,
          aiPersonaId: replyRow.ai_persona_id ? String(replyRow.ai_persona_id) : null,
        }
      : null,
    metadata,
  };
}

export function mapDbPrivateMessage(row: Record<string, unknown>): Message & {
  dmKey: string;
  senderPersonaId: string;
  receiverPersonaId: string;
  senderUserId: string;
  receiverUserId?: string;
  isRead: boolean;
} {
  const senderPersona = asRecord(row.sender_persona) || asRecord(row.personas);

  const normalizedRow: Record<string, unknown> = {
    ...row,
    room_id: row.dm_key || row.room_id || '',
    user_id: row.sender_user_id || row.user_id || '',
    persona_id: row.sender_persona_id || row.persona_id || '',
    personas: senderPersona,
  };

  const base = mapDbMessage(normalizedRow);
  return {
    ...base,
    dmKey: String(row.dm_key || ''),
    senderPersonaId: String(row.sender_persona_id || base.personaId._id || ''),
    receiverPersonaId: String(row.receiver_persona_id || ''),
    senderUserId: String(row.sender_user_id || ''),
    receiverUserId: row.receiver_user_id ? String(row.receiver_user_id) : undefined,
    isRead: Boolean(row.is_read),
  };
}

export function mapDbPost(row: Record<string, unknown>, currentUserId?: string): Post {
  const persona = asRecord(row.personas);
  const equipped = asRecord(persona?.equipped) || {};
  const likesArr = Array.isArray(row.post_likes) ? row.post_likes : [];
  const likedUserIds = likesArr.map((l) => String(asRecord(l)?.user_id ?? ''));
  const author = resolveForegroundPostAuthor(row);

  const modStatus: MediaModerationStatus =
    row.moderation_status === 'pending' ||
    row.moderation_status === 'warning' ||
    row.moderation_status === 'blocked' ||
    row.moderation_status === 'safe'
      ? row.moderation_status
      : 'safe';
  const imageItems = normalizeModeratedImages(
    Array.isArray(row.images) ? row.images : [],
    row.image_items,
    modStatus
  );

  return {
    _id: String(row.id),
    content: String(row.content || ''),
    images: Array.isArray(row.images) ? row.images : [],
    imageItems,
    moderationStatus: modStatus,
    moderationMeta:
      row.moderation_meta && typeof row.moderation_meta === 'object'
        ? (row.moderation_meta as Record<string, unknown>)
        : {},
    userId: {
      _id: String(row.user_id || ''),
      username: author.name,
      avatar: author.avatar || DEFAULT_AVATAR_URL,
    },
    personaId: persona
      ? (() => {
          const pCategory: 'public' | 'original' | 'ai' =
            persona.category === 'ai' || persona.category === 'original' || persona.category === 'public'
              ? persona.category
              : persona.role_mode === 'oc'
              ? 'original'
              : 'public';
          const pRoleMode: 'normal' | 'oc' = persona.role_mode === 'oc' ? 'oc' : 'normal';
          const pAiOrigin: 'public' | 'original' | null =
            pCategory === 'ai' ? (persona.ai_origin === 'public' ? 'public' : 'original') : null;
          const resolvedNum = resolvePersonaNumber({
            category: pCategory,
            roleMode: pRoleMode,
            aiOrigin: pAiOrigin,
            isAi: pCategory === 'ai',
            instanceNumber: persona.instance_number as number | string | null | undefined,
            sameNameNumber: persona.same_name_number as number | string | null | undefined,
          });
          const frame = typeof equipped.avatarFrame === 'string' && equipped.avatarFrame ? equipped.avatarFrame : undefined;
          return {
            _id: String(persona.id),
            name: String(persona.name || '旅人'),
            displayName: String(persona.display_name || persona.name || '旅人'),
            avatar:
              typeof persona.avatar_url === 'string' && persona.avatar_url
                ? persona.avatar_url
                : DEFAULT_AVATAR_URL,
            avatarFrame: frame,
            equipped: { avatarFrame: frame },
            category: pCategory,
            roleMode: pRoleMode,
            aiOrigin: pAiOrigin,
            instanceNumber: resolvedNum,
            sameNameNumber: resolvedNum,
          };
        })()
      : row.persona_id
      ? {
          _id: String(row.persona_id),
          name: '旅人',
          displayName: '旅人',
          avatar: DEFAULT_AVATAR_URL,
        }
      : undefined,
    likes: likedUserIds,
    likeCount: Number(row.likes_count ?? likedUserIds.length ?? 0),
    commentCount: Number(row.comments_count ?? 0),
    isLiked: currentUserId ? likedUserIds.includes(currentUserId) : false,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    isDeleted: Boolean(row.is_deleted),
  };
}

export function mapDbVoiceRoom(row: Record<string, unknown>): VoiceRoom {
  const creator = asRecord(row.personas);
  const equipped = asRecord(creator?.equipped) || {};

  return {
    _id: String(row.id),
    name: String(row.name || '语音聊天室'),
    description: String(row.description || ''),
    category: (row.category as VoiceRoom['category']) || 'chat',
    creatorId: String(row.creator_user_id || ''),
    creatorPersonaId: row.creator_persona_id ? String(row.creator_persona_id) : undefined,
    creatorName: String(creator?.display_name || creator?.name || '房主'),
    creatorAvatar:
      typeof creator?.avatar_url === 'string' && creator.avatar_url
        ? creator.avatar_url
        : DEFAULT_AVATAR_URL,
    creatorAvatarFrame:
      typeof equipped.avatarFrame === 'string' && equipped.avatarFrame
        ? equipped.avatarFrame
        : undefined,
    isPublic: row.is_public !== false,
    isActive: row.is_active !== false,
    memberCount: Number(row.member_count ?? 1),
    state: asRecord(row.state) as VoiceRoom['state'],
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export function mapDbFeedback(row: Record<string, unknown>): Feedback {
  const profile = asRecord(row.profiles);
  return {
    _id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    username: String(profile?.display_name || profile?.username || '匿名旅人'),
    type: (row.type as Feedback['type']) || 'suggestion',
    title: row.title ? String(row.title) : undefined,
    content: String(row.content || ''),
    severity: (row.severity as Feedback['severity']) || 'low',
    contact: row.contact ? String(row.contact) : undefined,
    status: (row.status as Feedback['status']) || 'pending',
    adminNotes: row.admin_notes ? String(row.admin_notes) : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}
