// client/src/utils/userStatus.ts
// 账号状态识别与管理权限层级校验工具

export type UserRoleType = 'owner' | 'super_admin' | 'admin' | 'user';
export type UserStatusType = 'active' | 'online' | 'away' | 'muted' | 'banned';

export function isNormalUserStatus(status?: string | null): boolean {
  if (!status) return true;
  const s = status.toLowerCase();
  return s === 'active' || s === 'online' || s === 'away';
}

export function getUserStatusMeta(status?: string | null): {
  label: string;
  tone: 'normal' | 'muted' | 'banned';
} {
  const s = (status || 'online').toLowerCase();
  if (s === 'banned') {
    return { label: '已封禁', tone: 'banned' };
  }
  if (s === 'muted') {
    return { label: '已禁言', tone: 'muted' };
  }
  if (s === 'away') {
    return { label: '离开', tone: 'normal' };
  }
  return { label: '正常', tone: 'normal' };
}

export function getRoleDisplayMeta(role?: string | null): {
  label: string;
  level: number;
} {
  const r = (role || 'user').toLowerCase();
  switch (r) {
    case 'owner':
      return { label: 'OWNER 站长', level: 4 };
    case 'super_admin':
      return { label: '超级管理员', level: 3 };
    case 'admin':
      return { label: '管理员', level: 2 };
    default:
      return { label: '普通成员', level: 1 };
  }
}

export function canManageTargetUser(
  callerRole?: string | null,
  callerId?: string | null,
  targetRole?: string | null,
  targetId?: string | null
): {
  canChangeStatus: boolean;
  canChangeRole: boolean;
  reason?: string;
} {
  if (targetRole === 'owner') {
    return {
      canChangeStatus: false,
      canChangeRole: false,
      reason: '站长账号受系统保护',
    };
  }
  if (callerId && targetId && callerId === targetId) {
    return {
      canChangeStatus: false,
      canChangeRole: false,
      reason: '不可操作当前登录账号',
    };
  }

  const callerLevel = getRoleDisplayMeta(callerRole).level;
  const targetLevel = getRoleDisplayMeta(targetRole).level;

  if (callerLevel <= 1) {
    return { canChangeStatus: false, canChangeRole: false, reason: '权限不足' };
  }

  // 普通管理员只能封禁/禁言普通成员，不可修改角色身份
  if (callerRole === 'admin') {
    if (targetLevel >= 2) {
      return {
        canChangeStatus: false,
        canChangeRole: false,
        reason: '普通管理员无权操作管理员及以上账号',
      };
    }
    return { canChangeStatus: true, canChangeRole: false };
  }

  // 超级管理员不可操作站长或其他超级管理员
  if (callerRole === 'super_admin') {
    if (targetLevel >= 3) {
      return {
        canChangeStatus: false,
        canChangeRole: false,
        reason: '仅站长可管理超级管理员',
      };
    }
    return { canChangeStatus: true, canChangeRole: true };
  }

  // OWNER 可管理除 OWNER 外的全部账号
  return { canChangeStatus: true, canChangeRole: true };
}
