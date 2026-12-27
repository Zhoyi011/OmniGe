// client/src/hooks/usePermissions.ts
import type { User } from '../services/api';
import { useAppData } from '../contexts/appDataContextShared';

type UserRole = 'owner' | 'super_admin' | 'admin' | 'user';

interface UserPermissions {
  role: UserRole;
  isOwner: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  canManageUsers: boolean;
  canManageInvites: boolean;
  canManageRoles: boolean;
  canChangeAccountRoles: boolean;
  canPermanentBanUsers: boolean;
  canFreezeAdmins: boolean;
  canCreateAdminInvites: boolean;
  canCreateSuperOrOwnerInvites: boolean;
  canReviewPersonas: boolean;
  canReviewReports: boolean;
  canManageCoins: boolean;
  loading: boolean;
  user: User | null;
}

export const usePermissions = (): UserPermissions => {
  const { userInfo, isInitialized } = useAppData();
  const role: UserRole = userInfo?.role || 'user';
  const isOwner = role === 'owner';
  const isSuperAdmin = role === 'super_admin';
  const isAdmin = isOwner || isSuperAdmin || role === 'admin';

  return {
    role,
    isOwner,
    isSuperAdmin,
    isAdmin,
    canManageUsers: isAdmin,
    canManageInvites: isAdmin,
    canManageRoles: isOwner,
    canChangeAccountRoles: isOwner,
    canPermanentBanUsers: isOwner || isSuperAdmin,
    canFreezeAdmins: isOwner || isSuperAdmin,
    canCreateAdminInvites: isOwner || isSuperAdmin,
    canCreateSuperOrOwnerInvites: isOwner,
    canReviewPersonas: isAdmin,
    canReviewReports: isAdmin,
    canManageCoins: isOwner || isSuperAdmin,
    loading: !isInitialized,
    user: userInfo,
  };
};