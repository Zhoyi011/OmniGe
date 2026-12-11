// client/src/hooks/usePermissions.ts
import type { User } from '../services/api';
import { useAppData } from '../contexts/AppDataContext';

type UserRole = 'owner' | 'super_admin' | 'admin' | 'user';

interface UserPermissions {
  role: UserRole;
  isOwner: boolean;
  isAdmin: boolean;
  canManageUsers: boolean;
  canManageInvites: boolean;
  canManageRoles: boolean;
  canManageCoins: boolean;
  loading: boolean;
  user: User | null;
}

export const usePermissions = (): UserPermissions => {
  const { userInfo, isInitialized } = useAppData();
  const role: UserRole = userInfo?.role || 'user';
  const isOwner = role === 'owner';
  const isAdmin = role === 'owner' || role === 'super_admin' || role === 'admin';

  return {
    role,
    isOwner,
    isAdmin,
    canManageUsers: isAdmin,
    canManageInvites: isAdmin,
    canManageRoles: isOwner || role === 'super_admin',
    canManageCoins: isOwner || role === 'super_admin',
    loading: !isInitialized,
    user: userInfo,
  };
};