// client/src/utils/userStatus.ts
// 账号状态识别与 4 级管理权限层级校验工具

export type UserRoleType = 'owner' | 'super_admin' | 'admin' | 'user';
export type UserStatusType = 'active' | 'online' | 'away' | 'muted' | 'banned';

export function isNormalUserStatus(
  status?: string | null,
  frozenUntil?: string | null
): boolean {
  if (!status) return true;
  const s = status.toLowerCase();
  if (s === 'muted' && frozenUntil) {
    const expiresAt = new Date(frozenUntil).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      return true;
    }
  }
  return s === 'active' || s === 'online' || s === 'away';
}

export function getUserStatusMeta(
  status?: string | null,
  frozenUntil?: string | null
): {
  label: string;
  tone: 'normal' | 'muted' | 'banned';
  textClass: string;
} {
  const s = (status || 'online').toLowerCase();
  if (s === 'banned') {
    return {
      label: '已永久封禁',
      tone: 'banned',
      textClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (s === 'muted') {
    if (frozenUntil) {
      const expiresAt = new Date(frozenUntil).getTime();
      if (Number.isFinite(expiresAt)) {
        if (expiresAt <= Date.now()) {
          return {
            label: '正常',
            tone: 'normal',
            textClass: 'text-emerald-600 dark:text-emerald-400',
          };
        }
        const remainMins = Math.max(1, Math.ceil((expiresAt - Date.now()) / 60000));
        const remainLabel =
          remainMins >= 60
            ? `${Math.ceil(remainMins / 60)}小时`
            : `${remainMins}分钟`;
        return {
          label: `冻结中 (剩${remainLabel})`,
          tone: 'muted',
          textClass: 'text-amber-600 dark:text-amber-400',
        };
      }
    }
    return {
      label: '已冻结',
      tone: 'muted',
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (s === 'away') {
    return {
      label: '离开',
      tone: 'normal',
      textClass: 'text-slate-500 dark:text-slate-400',
    };
  }
  return {
    label: '正常',
    tone: 'normal',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  };
}

export function getRoleDisplayMeta(role?: string | null): {
  label: string;
  level: number;
  textClass: string;
} {
  const r = (role || 'user').toLowerCase();
  switch (r) {
    case 'owner':
      return {
        label: 'OWNER 站长',
        level: 4,
        textClass: 'text-amber-600 dark:text-amber-400',
      };
    case 'super_admin':
      return {
        label: '超级管理员',
        level: 3,
        textClass: 'text-indigo-600 dark:text-indigo-400',
      };
    case 'admin':
      return {
        label: '管理员',
        level: 2,
        textClass: 'text-sky-600 dark:text-sky-400',
      };
    default:
      return {
        label: '普通用户',
        level: 1,
        textClass: 'text-slate-600 dark:text-slate-300',
      };
  }
}

export interface TargetUserPermission {
  canChangeStatus: boolean;
  canFreeze: boolean;
  canBan: boolean;
  maxFreezeMinutes: number | null;
  canChangeRole: boolean;
  allowedTargetRoles: UserRoleType[];
  isProtected: boolean;
  reason?: string;
}

export function canManageTargetUser(
  callerRole?: string | null,
  callerId?: string | null,
  targetRole?: string | null,
  targetId?: string | null
): TargetUserPermission {
  const caller = (callerRole || 'user').toLowerCase() as UserRoleType;
  const target = (targetRole || 'user').toLowerCase() as UserRoleType;

  if (target === 'owner') {
    return {
      canChangeStatus: false,
      canFreeze: false,
      canBan: false,
      maxFreezeMinutes: null,
      canChangeRole: false,
      allowedTargetRoles: [],
      isProtected: true,
      reason: '站长账号受系统最高保护',
    };
  }

  if (callerId && targetId && callerId === targetId) {
    return {
      canChangeStatus: false,
      canFreeze: false,
      canBan: false,
      maxFreezeMinutes: null,
      canChangeRole: false,
      allowedTargetRoles: [],
      isProtected: true,
      reason: '不可操作当前登录账号',
    };
  }

  if (caller === 'user') {
    return {
      canChangeStatus: false,
      canFreeze: false,
      canBan: false,
      maxFreezeMinutes: null,
      canChangeRole: false,
      allowedTargetRoles: [],
      isProtected: true,
      reason: '权限不足',
    };
  }

  // 普通管理员：仅可临时冻结普通用户，不可永久封禁，不可更改任何人的 role
  if (caller === 'admin') {
    if (target !== 'user') {
      return {
        canChangeStatus: false,
        canFreeze: false,
        canBan: false,
        maxFreezeMinutes: null,
        canChangeRole: false,
        allowedTargetRoles: [],
        isProtected: true,
        reason: '普通管理员仅可冻结普通用户账号',
      };
    }
    return {
      canChangeStatus: true,
      canFreeze: true,
      canBan: false,
      maxFreezeMinutes: null,
      canChangeRole: false,
      allowedTargetRoles: [],
      isProtected: false,
    };
  }

  // 超级管理员：可冻结或永久封禁普通用户，可冻结管理员最高 1 小时（60 分钟），不可更改任何人的 role
  if (caller === 'super_admin') {
    if (target === 'super_admin') {
      return {
        canChangeStatus: false,
        canFreeze: false,
        canBan: false,
        maxFreezeMinutes: null,
        canChangeRole: false,
        allowedTargetRoles: [],
        isProtected: true,
        reason: '超级管理员不可操作同级账号',
      };
    }
    if (target === 'admin') {
      return {
        canChangeStatus: true,
        canFreeze: true,
        canBan: false,
        maxFreezeMinutes: 60,
        canChangeRole: false,
        allowedTargetRoles: [],
        isProtected: false,
      };
    }
    return {
      canChangeStatus: true,
      canFreeze: true,
      canBan: true,
      maxFreezeMinutes: null,
      canChangeRole: false,
      allowedTargetRoles: [],
      isProtected: false,
    };
  }

  // 站长 (owner)：全部权限，可直接在后台调整权限、可冻结或封禁除 owner 外的所有账号
  return {
    canChangeStatus: true,
    canFreeze: true,
    canBan: true,
    maxFreezeMinutes: null,
    canChangeRole: true,
    allowedTargetRoles: ['user', 'admin', 'super_admin', 'owner'],
    isProtected: false,
  };
}
