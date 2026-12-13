// client/src/constants/assets.ts
// 万物阁公共静态视觉常量与默认结构定义（无 Mock 业务数据）

export const DEFAULT_AVATAR_URL =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23e0f2fe'/%3E%3Cstop offset='50%25' stop-color='%23bae6fd'/%3E%3Cstop offset='100%25' stop-color='%23ddd6fe'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='120' height='120' rx='60' fill='url(%23g)'/%3E%3Ccircle cx='60' cy='46' r='20' fill='%23ffffff' fill-opacity='0.92'/%3E%3Cpath d='M26 102c4-20 19-30 34-30s30 10 34 30' fill='%23ffffff' fill-opacity='0.92'/%3E%3Ccircle cx='90' cy='30' r='5' fill='%2338bdf8'/%3E%3C/svg%3E";

export const OFFICIAL_WEIMING_PERSONA_ID = '22222222-2222-4222-8222-222222222299';
export const OFFICIAL_WEIMING_AI_PERSONA_ID = '11111111-1111-4111-8111-111111111199';
export const OFFICIAL_WEIMING_AVATAR_URL =
  'https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg';

export function resolvePersonaAvatar(params: {
  id?: string | null;
  linkedId?: string | null;
  name?: string | null;
  category?: string | null;
  isAi?: boolean | null;
  isDefault?: boolean | null;
  avatarUrl?: string | null;
}): string {
  const id = params.id ? String(params.id) : '';
  const linkedId = params.linkedId ? String(params.linkedId) : '';
  const name = params.name ? String(params.name).trim() : '';
  const isOfficialWeiming =
    id === OFFICIAL_WEIMING_PERSONA_ID ||
    id === OFFICIAL_WEIMING_AI_PERSONA_ID ||
    linkedId === OFFICIAL_WEIMING_PERSONA_ID ||
    linkedId === OFFICIAL_WEIMING_AI_PERSONA_ID ||
    ((Boolean(params.isAi) || params.category === 'ai' || Boolean(params.isDefault)) && name === '未明');

  if (isOfficialWeiming) {
    return OFFICIAL_WEIMING_AVATAR_URL;
  }
  return params.avatarUrl || DEFAULT_AVATAR_URL;
}

export const DEFAULT_USER_EQUIPPED_ITEMS = {
  avatarFrame: undefined as string | undefined,
  bubbleStyle: undefined as string | undefined,
  chatBackground: undefined as string | undefined,
  badge: undefined as string | undefined,
  profileEffect: undefined as string | undefined,
  relationshipCard: undefined as string | undefined,
};
