// client/src/utils/personaIdentityHelpers.ts
// Pure role-masking & foreground identity helpers (no DOM/Supabase dependencies).

export interface PersonaIdentityLike {
  _id?: string;
  id?: string;
  name?: string | null;
  displayName?: string | null;
  display_name?: string | null;
  avatar?: string | null;
  avatar_url?: string | null;
  status?: string | null;
  category?: string | null;
}

interface RawMemberPersona {
  id?: unknown;
  name?: unknown;
  display_name?: unknown;
  avatar_url?: unknown;
}

interface RawRoomMember {
  role?: unknown;
  persona_id?: unknown;
  personas?: RawMemberPersona | null;
}

interface RawRoomSettings {
  creatorPersonaId?: unknown;
  creatorPersonaName?: unknown;
  creatorPersonaAvatar?: unknown;
}

/**
 * Filter personas eligible to act as a chat room owner or admin:
 * must be approved and must NOT be an AI persona.
 */
export function filterEligibleRoomOwnerPersonas<T extends PersonaIdentityLike>(
  personas: readonly T[]
): T[] {
  return personas.filter((p) => {
    if (!p) return false;
    if (p.status && p.status !== 'approved') return false;
    if (p.category === 'ai') return false;
    return true;
  });
}

/**
 * Pick the default owner persona ID from eligible personas, honoring a preferred ID if still valid.
 */
export function pickDefaultRoomOwnerPersonaId<T extends PersonaIdentityLike>(
  personas: readonly T[],
  preferredId?: string | null
): string {
  const eligible = filterEligibleRoomOwnerPersonas(personas);
  if (eligible.length === 0) return '';
  if (preferredId) {
    const matched = eligible.find((p) => (p._id || p.id) === preferredId);
    if (matched) return String(matched._id || matched.id || '');
  }
  return String(eligible[0]._id || eligible[0].id || '');
}

/**
 * Resolve a display name strictly from a Persona object.
 * Never falls back to account-level displayName, username, or email.
 */
export function resolveForegroundPersonaName(
  persona?: PersonaIdentityLike | null,
  fallback = '旅人'
): string {
  if (!persona) return fallback;
  const display =
    typeof persona.displayName === 'string'
      ? persona.displayName.trim()
      : typeof persona.display_name === 'string'
      ? persona.display_name.trim()
      : '';
  if (display) return display;
  const name = typeof persona.name === 'string' ? persona.name.trim() : '';
  return name || fallback;
}

/**
 * Resolve room owner identity strictly from Persona / room settings metadata.
 * Intentionally ignores account `profiles`, `creator`, and `ownerMember.profiles` fields
 * so account displayName/username can never leak into foreground room lists or headers.
 */
export function resolveRoomOwnerPersonaInfo(
  row: Record<string, unknown>,
  fallbackName?: string
): {
  creatorPersonaId?: string;
  creatorName?: string;
  creatorAvatar?: string;
} {
  const members: RawRoomMember[] = Array.isArray(row?.room_members)
    ? (row.room_members as RawRoomMember[])
    : [];
  const ownerMember = members.find((m) => m?.role === 'owner') || null;
  const memberPersona: RawMemberPersona | null =
    ownerMember?.personas && typeof ownerMember.personas === 'object'
      ? ownerMember.personas
      : null;
  const joinedOwnerPersona: RawMemberPersona | null =
    row?.owner_persona && typeof row.owner_persona === 'object'
      ? (row.owner_persona as RawMemberPersona)
      : null;
  const settings: RawRoomSettings =
    row?.settings && typeof row.settings === 'object'
      ? (row.settings as RawRoomSettings)
      : {};

  const creatorPersonaIdRaw =
    memberPersona?.id ||
    ownerMember?.persona_id ||
    joinedOwnerPersona?.id ||
    settings?.creatorPersonaId;
  const creatorPersonaId = creatorPersonaIdRaw ? String(creatorPersonaIdRaw) : undefined;

  const creatorNameRaw =
    (typeof memberPersona?.display_name === 'string' && memberPersona.display_name.trim()) ||
    (typeof memberPersona?.name === 'string' && memberPersona.name.trim()) ||
    (typeof joinedOwnerPersona?.display_name === 'string' &&
      joinedOwnerPersona.display_name.trim()) ||
    (typeof joinedOwnerPersona?.name === 'string' && joinedOwnerPersona.name.trim()) ||
    (typeof settings?.creatorPersonaName === 'string' && settings.creatorPersonaName.trim()) ||
    (typeof fallbackName === 'string' && fallbackName.trim()) ||
    undefined;

  const creatorAvatarRaw =
    memberPersona?.avatar_url ||
    joinedOwnerPersona?.avatar_url ||
    settings?.creatorPersonaAvatar ||
    undefined;

  return {
    creatorPersonaId,
    creatorName: creatorNameRaw ? String(creatorNameRaw) : undefined,
    creatorAvatar: creatorAvatarRaw ? String(creatorAvatarRaw) : undefined,
  };
}

/**
 * Resolve foreground author info for posts strictly from the linked persona,
 * never from account `profiles`.
 */
export function resolveForegroundPostAuthor(row: Record<string, unknown>): {
  id: string;
  name: string;
  avatar?: string;
} {
  const persona =
    row?.personas && typeof row.personas === 'object'
      ? (row.personas as PersonaIdentityLike)
      : null;
  const name = resolveForegroundPersonaName(persona, '旅人');
  const avatar =
    typeof persona?.avatar_url === 'string' && persona.avatar_url.trim()
      ? persona.avatar_url.trim()
      : undefined;
  return {
    id: String(persona?.id || row?.persona_id || row?.user_id || ''),
    name,
    avatar,
  };
}

/**
 * Mask "As Self" / OOC speaker hint label in foreground chat so account displayName/username
 * is not exposed in chat UI banners or AI prompts.
 */
export function resolveSelfSpeakerHintName(
  persona?: PersonaIdentityLike | null,
  maskedFallback = '已隐藏账号名'
): string {
  const personaName = resolveForegroundPersonaName(persona, '');
  return personaName ? `${personaName} · 本人` : maskedFallback;
}
