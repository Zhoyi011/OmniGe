// client/src/components/admin/AdminWorkbench.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { copyTextWithPermission } from '../../utils/clipboard';
import {
  BarChart3,
  Users,
  Sparkles,
  Server,
  Megaphone,
  Search,
  CheckCircle2,
  Lock,
  Unlock,
  Send,
  Shield,
  ArrowLeft,
  ExternalLink,
  Copy,
  Trash2,
  RefreshCw,
  Key,
  CalendarClock,
  Check,
  AlertTriangle,
  Bot,
  User as UserIcon,
  Flag,
  UserCheck,
  Crown,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminApi, type Persona, type User } from '../../services/api';
import { personaApi } from '../../services/personaApi';
import { reportApi, type ReportItem } from '../../services/reportApi';
import { type InviteCodeType, type InviteQuotaInfo } from '../../services/inviteApi';
import {
  DEFAULT_LANDING_CONFIG,
  getLandingConfig,
  normalizeLandingConfig,
  resolveLandingDisplayVersion,
  saveLandingConfig,
  type LandingConfig,
} from '../../services/portalConfig';
import {
  checkForAppUpdate,
  getBuildAppVersion,
  type UpdateCheckResult,
} from '../../services/appUpdateService';
import { supabase } from '../../lib/supabase';
import { dispatchSystemBroadcastFcmPush } from '../../services/fcmPushDispatch';
import { DEFAULT_AVATAR_URL, resolvePersonaAvatar } from '../../constants/assets';
import { readSystemSetting, upsertSystemSetting } from '../../utils/systemSettings';
import {
  canManageTargetUser,
  getRoleDisplayMeta,
  getUserStatusMeta,
  isNormalUserStatus,
} from '../../utils/userStatus';
import { useAppData } from '../../contexts/appDataContextShared';
import PendingPersonaReviewPanel from '../persona/PendingPersonaReviewPanel';
import PersonaAppealReviewPanel from '../persona/PersonaAppealReviewPanel';
import { personaManagementApi } from '../../services/personaManagementApi';
import { isPlatformSuperAdminOrOwner } from '../../utils/personaManagementHelpers';
import { recordClientLog } from '../../services/clientLogService';
import { extractSupabaseErrorInfo } from '../../utils/adminErrorHelpers';
import MaintenanceControl from './MaintenanceControl';
import MaintenanceScheduler from './MaintenanceScheduler';
import ClientLogsPanel from './ClientLogsPanel';
import CosmeticsAdminPanel from './CosmeticsAdminPanel';
import { canAccessCosmeticsAdmin } from '../../utils/cosmeticHelpers';

export type AdminModuleTab =
  | 'overview'
  | 'users'
  | 'personas'
  | 'cosmetics'
  | 'reports'
  | 'landing'
  | 'operations'
  | 'broadcast';

interface InviteCodeRecord {
  _id: string;
  code: string;
  type: InviteCodeType;
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

interface SelectableCharacter {
  key: string;
  source: 'persona' | 'ai';
  id: string;
  name: string;
  avatar: string;
  subtitle: string;
}

interface AdminWorkbenchProps {
  initialTab?: AdminModuleTab;
  onClose?: () => void;
}

const MODULE_NAV: Array<{
  id: AdminModuleTab;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: '概览指标', subtitle: '全站实时统计', icon: BarChart3 },
  { id: 'users', label: '用户与权限', subtitle: '4级权限与冻结封禁', icon: Users },
  { id: 'personas', label: '角色审核', subtitle: '去重名单与 AI 辅助', icon: UserCheck },
  { id: 'cosmetics', label: '装扮与头像框', subtitle: '抠图精修与全局校准', icon: Crown },
  { id: 'reports', label: '举报审核', subtitle: '社区违规举报处理', icon: Flag },
  { id: 'landing', label: '落地页配置', subtitle: '品牌内容与展示角色', icon: Sparkles },
  { id: 'operations', label: '运维与邀请码', subtitle: '维护计划与邀请配额', icon: Server },
  { id: 'broadcast', label: '全站广播', subtitle: '系统通知推送', icon: Megaphone },
];

export const AdminWorkbench: React.FC<AdminWorkbenchProps> = ({
  initialTab = 'overview',
  onClose,
}) => {
  const navigate = useNavigate();
  const { userInfo } = useAppData();
  const currentRole = userInfo?.role || 'user';
  const currentUserId = userInfo?._id || '';
  const isOwner = currentRole === 'owner';
  const isSuperOrOwner = isPlatformSuperAdminOrOwner(currentRole);

  const [activeTab, setActiveTab] = useState<AdminModuleTab>(initialTab);

  // Overview stats
  const [stats, setStats] = useState<{
    totalUsers: number;
    totalApprovedPersonas: number;
    totalAiPersonas: number;
    totalChatMessages: number;
    totalGroups: number;
    activeInvites: number;
    pendingPersonas: number;
    pendingReports: number;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // Users & permissions
  const [users, setUsers] = useState<User[]>([]);
  const [allUsersCache, setAllUsersCache] = useState<User[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'owner' | 'super_admin' | 'admin' | 'user'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'normal' | 'muted' | 'banned'>('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [showFreezeModal, setShowFreezeModal] = useState(false);
  const [freezeDuration, setFreezeDuration] = useState('1h');
  const [freezeReason, setFreezeReason] = useState('违规发言与扰乱秩序');
  const [freezing, setFreezing] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);

  // Pending Personas review & Appeals
  const [pendingPersonas, setPendingPersonas] = useState<Persona[]>([]);
  const [pendingPersonasLoading, setPendingPersonasLoading] = useState(false);
  const [personasSubTab, setPersonasSubTab] = useState<'pending' | 'appeals'>('pending');
  const [pendingAppealsCount, setPendingAppealsCount] = useState<number>(0);

  // Reports review
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportFilter, setReportFilter] = useState<'pending' | 'resolved' | 'dismissed' | 'all'>('pending');
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(null);
  const [reportsSubTab, setReportsSubTab] = useState<'community' | 'client_logs'>('community');

  // Landing Page config
  const [landingConfig, setLandingConfig] = useState<LandingConfig>(() => getLandingConfig());
  const [landingLoading, setLandingLoading] = useState(false);
  const [savingLanding, setSavingLanding] = useState(false);
  const [availableChars, setAvailableChars] = useState<SelectableCharacter[]>([]);
  const [latestReleaseInfo, setLatestReleaseInfo] = useState<UpdateCheckResult | null>(null);

  // Operations: Invites
  const [inviteCodes, setInviteCodes] = useState<InviteCodeRecord[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [inviteQuota, setInviteQuota] = useState<InviteQuotaInfo | null>(null);
  const [inviteType, setInviteType] = useState<InviteCodeType>('user');
  const [customCode, setCustomCode] = useState('');
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Broadcast
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastContent, setBroadcastContent] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);

  const loadOverviewStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const [
        { count: userCount },
        { count: personaCount },
        { count: aiPersonaCount },
        { count: messageCount },
        { count: roomCount },
        { count: inviteCount },
        { count: pendingPersonaCount },
        reportsPendingRes,
      ] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('personas').select('id', { count: 'exact', head: true }).eq('status', 'approved'),
        supabase.from('ai_personas').select('id', { count: 'exact', head: true }),
        supabase.from('messages').select('id', { count: 'exact', head: true }).eq('is_deleted', false),
        supabase.from('rooms').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('invite_codes').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('personas').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      setStats({
        totalUsers: userCount || 0,
        totalApprovedPersonas: personaCount || 0,
        totalAiPersonas: aiPersonaCount || 0,
        totalChatMessages: messageCount || 0,
        totalGroups: roomCount || 0,
        activeInvites: inviteCount || 0,
        pendingPersonas: pendingPersonaCount || 0,
        pendingReports: reportsPendingRes.count || 0,
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载全站统计失败');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const applyUserFilters = useCallback(
    (source: User[], targetPage: number) => {
      const q = userSearch.trim().toLowerCase();
      const filtered = source.filter((u) => {
        if (q) {
          const hit =
            u.username.toLowerCase().includes(q) ||
            (u.displayName || '').toLowerCase().includes(q) ||
            (u.email || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (roleFilter !== 'all' && u.role !== roleFilter) return false;
        const normal = isNormalUserStatus(u.status, u.frozenUntil);
        if (statusFilter === 'normal' && !normal) return false;
        if (statusFilter === 'muted' && (String(u.status).toLowerCase() !== 'muted' || normal)) return false;
        if (statusFilter === 'banned' && String(u.status).toLowerCase() !== 'banned') return false;
        return true;
      });
      const pageSize = 20;
      const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
      const safePage = Math.min(targetPage, pages);
      setTotalPages(pages);
      setUsers(filtered.slice((safePage - 1) * pageSize, safePage * pageSize));
    },
    [roleFilter, statusFilter, userSearch]
  );

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const all = await adminApi.getUsers();
      setAllUsersCache(all);
      applyUserFilters(all, page);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载用户列表失败');
    } finally {
      setUsersLoading(false);
    }
  }, [applyUserFilters, page]);

  useEffect(() => {
    if (allUsersCache.length === 0) return undefined;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        applyUserFilters(allUsersCache, page);
      }
    });
    return () => {
      active = false;
    };
  }, [allUsersCache, applyUserFilters, page]);

  const loadLandingSection = useCallback(async () => {
    setLandingLoading(true);
    try {
      const [{ data: landingRemote }, { data: legacyRemote }, personasRes, aiRes, releaseRes] =
        await Promise.all([
          readSystemSetting<Partial<LandingConfig> | null>('landing_config', null),
          readSystemSetting<Partial<LandingConfig> | null>('portal_config', null),
          supabase
            .from('personas')
            .select('id, name, avatar_url, description, personality, category, linked_ai_persona_id')
            .eq('is_public', true)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('ai_personas')
            .select('id, name, avatar_url, description, personality, is_default, linked_persona_id')
            .or('is_public.eq.true,is_default.eq.true')
            .order('created_at', { ascending: false })
            .limit(30),
          checkForAppUpdate(undefined, { silent: true }).catch(() => null),
        ]);

      if (releaseRes) {
        setLatestReleaseInfo(releaseRes);
      }

      const sourceConfig =
        landingRemote && Object.keys(landingRemote).length > 0
          ? landingRemote
          : legacyRemote && Object.keys(legacyRemote).length > 0
          ? legacyRemote
          : getLandingConfig();
      const merged = normalizeLandingConfig(sourceConfig);
      saveLandingConfig(merged);
      setLandingConfig(merged);

      const chars: SelectableCharacter[] = [];
      for (const row of aiRes.data || []) {
        chars.push({
          key: `ai:${row.id}`,
          source: 'ai',
          id: String(row.id),
          name: String(row.name || '未命名 AI'),
          avatar: resolvePersonaAvatar({
            id: String(row.id),
            linkedId: row.linked_persona_id ? String(row.linked_persona_id) : null,
            name: row.name ? String(row.name) : null,
            category: 'ai',
            isAi: true,
            isDefault: Boolean(row.is_default),
            avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
          }),
          subtitle: String(row.personality || row.description || 'AI 共演伙伴'),
        });
      }
      for (const row of personasRes.data || []) {
        chars.push({
          key: `persona:${row.id}`,
          source: 'persona',
          id: String(row.id),
          name: String(row.name || '未命名角色'),
          avatar: resolvePersonaAvatar({
            id: String(row.id),
            linkedId: row.linked_ai_persona_id ? String(row.linked_ai_persona_id) : null,
            name: row.name ? String(row.name) : null,
            category: row.category ? String(row.category) : null,
            avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
          }),
          subtitle: String(row.description || row.personality || '用户创作角色'),
        });
      }
      setAvailableChars(chars);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载落地页配置失败');
    } finally {
      setLandingLoading(false);
    }
  }, []);

  const loadOperationsData = useCallback(async () => {
    setLoadingInvites(true);
    try {
      const [codes, quota] = await Promise.all([
        adminApi.getInviteCodes(),
        adminApi.getInviteQuota().catch(() => null),
      ]);
      setInviteCodes(codes as InviteCodeRecord[]);
      if (quota) setInviteQuota(quota);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载运维与邀请码数据失败');
    } finally {
      setLoadingInvites(false);
    }
  }, []);

  const loadPendingPersonas = useCallback(async () => {
    setPendingPersonasLoading(true);
    try {
      const list = await personaApi.getPending();
      setPendingPersonas(list);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载待审核角色失败');
    } finally {
      setPendingPersonasLoading(false);
    }
    if (isSuperOrOwner) {
      try {
        const appeals = await personaManagementApi.getPersonaAppeals('pending');
        setPendingAppealsCount(appeals.length);
      } catch {
        // 迁移未执行时静默忽略，避免阻断原有角色审核列表
      }
    }
  }, [isSuperOrOwner]);

  const loadReports = useCallback(async (status: 'pending' | 'resolved' | 'dismissed' | 'all') => {
    setReportsLoading(true);
    try {
      const list = await reportApi.listReports(status);
      setReports(list);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载举报记录失败');
    } finally {
      setReportsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (activeTab === 'overview') void loadOverviewStats();
      else if (activeTab === 'users') void loadUsers();
      else if (activeTab === 'personas') void loadPendingPersonas();
      else if (activeTab === 'reports') void loadReports(reportFilter);
      else if (activeTab === 'landing') void loadLandingSection();
      else if (activeTab === 'operations') void loadOperationsData();
    });
    return () => {
      active = false;
    };
  }, [
    activeTab,
    loadLandingSection,
    loadOperationsData,
    loadOverviewStats,
    loadPendingPersonas,
    loadReports,
    loadUsers,
    reportFilter,
  ]);

  const handleExit = () => {
    if (onClose) {
      onClose();
    } else {
      navigate('/chat');
    }
  };

  const handleRoleChange = async (
    u: User,
    newRole: 'user' | 'admin' | 'super_admin' | 'owner'
  ) => {
    if (!isOwner) {
      toast.error('仅站长可直接调整账号权限等级');
      return;
    }
    if (u.role === newRole) return;
    setUpdatingRoleId(u._id);
    try {
      const res = await adminApi.updateUserRole(u._id, newRole);
      const finalRole = res.user?.role || newRole;
      setUsers((prev) => prev.map((item) => (item._id === u._id ? { ...item, role: finalRole } : item)));
      setAllUsersCache((prev) =>
        prev.map((item) => (item._id === u._id ? { ...item, role: finalRole } : item))
      );
      toast.success(`已将 ${u.username} 的身份更新为 ${getRoleDisplayMeta(finalRole).label}`);
    } catch (err: unknown) {
      const info = extractSupabaseErrorInfo(err, '更新角色等级失败');
      console.error('[AdminWorkbench.handleRoleChange] failed:', info);
      recordClientLog({
        level: 'error',
        module: 'AdminWorkbench.handleRoleChange',
        message: info.debugSummary,
        meta: {
          targetUserId: u._id,
          targetUsername: u.username,
          fromRole: u.role,
          toRole: newRole,
          code: info.code,
          details: info.details,
          hint: info.hint,
        },
      });
      const userMessage =
        info.code && !info.message.includes(info.code)
          ? `${info.message} (${info.code})`
          : info.message;
      toast.error(userMessage);
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const getFreezeOptionsForTarget = (target: User | null) => {
    if (!target) return [];
    const perm = canManageTargetUser(currentRole, currentUserId, target.role, target._id);
    const options: Array<{
      value: string;
      label: string;
      status: 'muted' | 'banned';
      minutes?: number;
    }> = [];

    if (perm.canFreeze) {
      if (perm.maxFreezeMinutes === 60) {
        options.push(
          { value: '15m', label: '临时冻结账号 (15 分钟)', status: 'muted', minutes: 15 },
          { value: '30m', label: '临时冻结账号 (30 分钟)', status: 'muted', minutes: 30 },
          { value: '1h', label: '临时冻结账号 (1 小时上限)', status: 'muted', minutes: 60 }
        );
      } else {
        options.push(
          { value: '15m', label: '临时冻结账号 (15 分钟)', status: 'muted', minutes: 15 },
          { value: '1h', label: '临时冻结账号 (1 小时)', status: 'muted', minutes: 60 },
          { value: '24h', label: '临时冻结账号 (24 小时)', status: 'muted', minutes: 1440 },
          { value: '7d', label: '临时冻结账号 (7 天)', status: 'muted', minutes: 10080 }
        );
      }
    }

    if (perm.canBan) {
      options.push({ value: 'perm', label: '永久封禁账号', status: 'banned' });
    }
    return options;
  };

  const openFreezeDialog = (u: User) => {
    const opts = getFreezeOptionsForTarget(u);
    setSelectedUser(u);
    setFreezeDuration(opts.find((o) => o.value === '1h')?.value || opts[0]?.value || '1h');
    setFreezeReason('违规发言与扰乱秩序');
    setShowFreezeModal(true);
  };

  const handleFreezeUser = async () => {
    if (!selectedUser) return;
    const opts = getFreezeOptionsForTarget(selectedUser);
    const picked = opts.find((o) => o.value === freezeDuration) || opts[0];
    if (!picked) {
      toast.error('当前账号等级无权对该用户执行冻结或封禁');
      return;
    }

    setFreezing(true);
    try {
      await adminApi.updateUserStatus(selectedUser._id, picked.status, {
        freezeMinutes: picked.minutes,
        reason: freezeReason,
      });
      toast.success(`已更新风控状态：${picked.label}`);
      setShowFreezeModal(false);
      await loadUsers();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setFreezing(false);
    }
  };

  const handleUnbanUser = async (u: User) => {
    try {
      await adminApi.updateUserStatus(u._id, 'active');
      toast.success(`用户 ${u.username} 已恢复正常状态`);
      await loadUsers();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '恢复账号失败');
    }
  };

  const handleReviewReport = async (
    report: ReportItem,
    nextStatus: 'resolved' | 'dismissed'
  ) => {
    setReviewingReportId(report._id);
    try {
      const note = (reportNotes[report._id] || '').trim();
      await reportApi.reviewReport(report._id, nextStatus, note);
      toast.success(nextStatus === 'resolved' ? '举报已标记为已处理' : '已驳回该举报');
      await loadReports(reportFilter);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '处理举报失败');
    } finally {
      setReviewingReportId(null);
    }
  };

  const handleSaveLanding = async () => {
    setSavingLanding(true);
    try {
      const normalized = normalizeLandingConfig(landingConfig);
      saveLandingConfig(normalized);
      const res = await upsertSystemSetting(
        'landing_config',
        normalized as unknown as Record<string, unknown>
      );
      if (!res.ok) throw new Error(res.errorMessage);
      setLandingConfig(normalized);
      toast.success('落地页配置已保存并同步全站');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存落地页配置失败');
    } finally {
      setSavingLanding(false);
    }
  };

  const toggleFeaturedChar = (charKey: string) => {
    setLandingConfig((prev) => {
      const exists = prev.featuredPersonaIds.includes(charKey);
      if (exists) {
        return {
          ...prev,
          featuredPersonaIds: prev.featuredPersonaIds.filter((k) => k !== charKey),
        };
      }
      if (prev.featuredPersonaIds.length >= 6) {
        toast.error('最多可精选 6 个展示角色');
        return prev;
      }
      return {
        ...prev,
        featuredPersonaIds: [...prev.featuredPersonaIds, charKey],
      };
    });
  };

  const handleCreateInviteCode = async () => {
    if (currentRole === 'admin' && inviteType !== 'user') {
      toast.error('普通管理员仅允许创建普通用户邀请码');
      return;
    }
    if (
      currentRole === 'super_admin' &&
      inviteType === 'admin' &&
      inviteQuota &&
      inviteQuota.adminInviteMonthlyLimit !== null &&
      (inviteQuota.adminInviteRemaining ?? 0) <= 0
    ) {
      toast.error('超级管理员本月仅可创建 1 个管理员邀请码，额度已用完');
      return;
    }
    if ((inviteType === 'super_admin' || inviteType === 'owner') && !isOwner) {
      toast.error('仅站长可创建超级管理员或站长邀请码');
      return;
    }

    setCreatingInvite(true);
    try {
      const res = await adminApi.generateInviteCode(
        customCode.trim() || undefined,
        inviteType,
        expiresInDays,
        maxUses
      );
      toast.success(`邀请码已创建：${res.code}`);
      setCustomCode('');
      await loadOperationsData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '创建邀请码失败');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleDeleteInviteCode = async (codeId: string) => {
    try {
      await adminApi.deleteInviteCode(codeId);
      setInviteCodes((prev) => prev.filter((c) => c._id !== codeId));
      toast.success('邀请码已删除');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除邀请码失败');
    }
  };

  const handleCopyInvite = async (codeId: string, code: string) => {
    const ok = await copyTextWithPermission(code);
    if (ok) {
      setCopiedId(codeId);
      toast.success('已复制邀请码');
      setTimeout(() => setCopiedId((curr) => (curr === codeId ? null : curr)), 1800);
    } else {
      toast.error('复制失败，请手动复制');
    }
  };

  const handleSendBroadcast = async () => {
    if (!broadcastTitle.trim() || !broadcastContent.trim()) {
      toast.error('请填写完整的广播标题与正文');
      return;
    }

    setBroadcasting(true);
    try {
      const targetUsers = allUsersCache.length > 0 ? allUsersCache : await adminApi.getUsers();
      const cleanTitle = broadcastTitle.trim();
      const cleanContent = broadcastContent.trim();
      const rows = targetUsers.map((u) => ({
        user_id: u._id,
        type: 'system',
        title: cleanTitle,
        message: cleanContent,
        content: cleanContent,
        metadata: {
          broadcast: true,
          senderName: '万物阁官方',
        },
      }));
      if (rows.length > 0) {
        const { error } = await supabase.from('notifications').insert(rows);
        if (error) throw error;
        void dispatchSystemBroadcastFcmPush({
          targetUserIds: targetUsers.map((u) => u._id),
          title: broadcastTitle.trim(),
          content: broadcastContent.trim(),
        });
      }
      toast.success(`全站广播已推送给 ${rows.length} 位用户`);
      setBroadcastTitle('');
      setBroadcastContent('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '发送全站广播失败');
    } finally {
      setBroadcasting(false);
    }
  };

  const canManageCosmetics = canAccessCosmeticsAdmin(currentRole);
  const visibleModuleNav = MODULE_NAV.filter((m) => m.id !== 'cosmetics' || canManageCosmetics);
  const activeNavMeta = visibleModuleNav.find((m) => m.id === activeTab) || visibleModuleNav[0];
  const currentRoleMeta = getRoleDisplayMeta(currentRole);

  const superAdminMonthlyExhausted =
    currentRole === 'super_admin' &&
    inviteQuota !== null &&
    inviteQuota.adminInviteMonthlyLimit !== null &&
    (inviteQuota.adminInviteRemaining ?? 0) <= 0;

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row overflow-x-clip"
    >
      {/* 桌面端左侧固定侧边栏 */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-[100dvh] bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-r border-slate-200/80 dark:border-slate-800">
        <div className="px-5 h-16 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/60 flex items-center justify-center shrink-0">
            <Shield className="w-4.5 h-4.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white truncate whitespace-nowrap">
              万物阁管理后台
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              OmniGe Console
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleModuleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold border border-sky-200/80 dark:border-sky-800/70'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span className="text-sm whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 shrink-0">
          {userInfo && (
            <div className="flex items-center gap-2.5 px-2">
              <img
                src={userInfo.avatar || DEFAULT_AVATAR_URL}
                alt={userInfo.username}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {userInfo.displayName || userInfo.username}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {currentRoleMeta.label}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExit}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>返回聊天大厅</span>
          </button>
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 顶部标题栏 */}
        <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleExit}
                className="lg:hidden min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                aria-label="返回"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                  {activeNavMeta.label}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                  管理后台 / {activeNavMeta.label} · {activeNavMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>品牌落地页</span>
              </button>
            </div>
          </div>

          {/* 移动端横向滚动单行胶囊导航 */}
          <div className="lg:hidden border-t border-slate-200/70 dark:border-slate-800 px-3 py-2 overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-2 min-w-max">
              {visibleModuleNav.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* 工作台内容主体 */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* ==================== 1. 概览指标 ==================== */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>注册总用户数</span>
                    <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  </div>
                  <div className="mt-3 text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                    {statsLoading ? '—' : stats?.totalUsers ?? 0}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    含站长、管理员与社区成员
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>已审批角色 · AI 伙伴</span>
                    <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="mt-3 text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                    {statsLoading
                      ? '—'
                      : `${stats?.totalApprovedPersonas ?? 0} / ${stats?.totalAiPersonas ?? 0}`}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    用户角色与 AI 共演角色总数
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>群组房间 · 全站消息</span>
                    <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="mt-3 text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                    {statsLoading
                      ? '—'
                      : `${stats?.totalGroups ?? 0} · ${stats?.totalChatMessages ?? 0}`}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    活跃聊天室与有效消息统计
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">快捷管理入口</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      常用运维、权限管控与落地页内容配置
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadOverviewStats()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
                    <span>刷新数据</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">用户与风控</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      按 4 级权限执行冻结、封禁或身份调整
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('personas')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      角色审核（{stats?.pendingPersonas ?? 0} 待审）
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      去重角色名录核查与 AI 辅助审核
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('reports')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      举报审核（{stats?.pendingReports ?? 0} 待处理）
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      受理社区举报并记录处置结论
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('landing')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">品牌落地页</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      编辑主标题、双模式介绍与首页精选角色
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('operations')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      邀请码（{stats?.activeInvites ?? 0} 生效中）
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      生成邀请码、管理维护开关与定时计划
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('broadcast')}
                    className="min-h-[44px] p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-left transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">全站广播</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      向全站用户信箱推送公告或活动提醒
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 2. 用户与权限 ==================== */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: '全部状态' },
                        { id: 'normal', label: '正常' },
                        { id: 'muted', label: '已禁言' },
                        { id: 'banned', label: '已封禁' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setStatusFilter(st.id);
                          setPage(1);
                        }}
                        className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          statusFilter === st.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={roleFilter}
                    onChange={(e) => {
                      setRoleFilter(
                        e.target.value as 'all' | 'owner' | 'super_admin' | 'admin' | 'user'
                      );
                      setPage(1);
                    }}
                    className="min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200 outline-none"
                  >
                    <option value="all">全部身份</option>
                    <option value="owner">站长 (Owner)</option>
                    <option value="super_admin">超级管理员</option>
                    <option value="admin">管理员</option>
                    <option value="user">普通用户</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 w-full md:w-72">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="搜索用户名、昵称或邮箱..."
                      value={userSearch}
                      onChange={(e) => {
                        setUserSearch(e.target.value);
                        setPage(1);
                      }}
                      className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-3.5 pr-9 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-500"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadUsers()}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer"
                    title="刷新用户列表"
                  >
                    <RefreshCw className={`w-4 h-4 ${usersLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* 桌面端表格 */}
              <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 font-semibold">用户</th>
                      <th className="py-3 px-4 font-semibold">身份权限</th>
                      <th className="py-3 px-4 font-semibold">账号状态</th>
                      <th className="py-3 px-4 font-semibold">注册时间</th>
                      <th className="py-3 px-4 font-semibold text-right">管理操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {usersLoading ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400">
                          正在加载用户数据...
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400">
                          没有找到符合筛选条件的用户
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const statusMeta = getUserStatusMeta(u.status, u.frozenUntil);
                        const roleMeta = getRoleDisplayMeta(u.role);
                        const perm = canManageTargetUser(currentRole, currentUserId, u.role, u._id);
                        const isNormal = isNormalUserStatus(u.status, u.frozenUntil);

                        return (
                          <tr key={u._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={u.avatar || DEFAULT_AVATAR_URL}
                                  alt={u.username}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-white truncate">
                                    {u.displayName || u.username}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                    @{u.username} {u.email ? `· ${u.email}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              {perm.canChangeRole && isOwner ? (
                                <select
                                  value={u.role || 'user'}
                                  disabled={updatingRoleId === u._id}
                                  onChange={(e) =>
                                    void handleRoleChange(
                                      u,
                                      e.target.value as 'user' | 'admin' | 'super_admin' | 'owner'
                                    )
                                  }
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 outline-none"
                                >
                                  <option value="user">普通用户</option>
                                  <option value="admin">管理员</option>
                                  <option value="super_admin">超级管理员</option>
                                  <option value="owner">站长 (Owner)</option>
                                </select>
                              ) : (
                                <span className={`font-semibold ${roleMeta.textClass}`}>
                                  {roleMeta.label}
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-4">
                              <span className={`inline-flex items-center gap-1.5 font-semibold ${statusMeta.textClass}`}>
                                {statusMeta.label}
                              </span>
                            </td>

                            <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                            </td>

                            <td className="py-3 px-4 text-right">
                              {perm.isProtected ? (
                                <span className="text-xs text-slate-400 dark:text-slate-500">
                                  {perm.reason || '受系统保护'}
                                </span>
                              ) : (
                                <div className="inline-flex items-center gap-2">
                                  {isNormal ? (
                                    <button
                                      type="button"
                                      onClick={() => openFreezeDialog(u)}
                                      className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>{perm.canBan ? '冻结 / 封禁' : '临时冻结'}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleUnbanUser(u)}
                                      className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <Unlock className="w-3.5 h-3.5" />
                                      <span>解除限制</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* 移动端卡片列表 */}
              <div className="md:hidden space-y-3">
                {usersLoading ? (
                  <div className="p-8 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                    正在加载用户数据...
                  </div>
                ) : users.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                    没有找到符合筛选条件的用户
                  </div>
                ) : (
                  users.map((u) => {
                    const statusMeta = getUserStatusMeta(u.status, u.frozenUntil);
                    const roleMeta = getRoleDisplayMeta(u.role);
                    const perm = canManageTargetUser(currentRole, currentUserId, u.role, u._id);
                    const isNormal = isNormalUserStatus(u.status, u.frozenUntil);

                    return (
                      <div
                        key={u._id}
                        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={u.avatar || DEFAULT_AVATAR_URL}
                              alt={u.username}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {u.displayName || u.username}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                                @{u.username}
                              </div>
                            </div>
                          </div>
                          <span className={`text-xs font-semibold shrink-0 ${statusMeta.textClass}`}>
                            {statusMeta.label}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <span className={`font-semibold ${roleMeta.textClass}`}>{roleMeta.label}</span>
                          <span className="font-mono tabular-nums">
                            {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                          </span>
                        </div>

                        {perm.isProtected ? (
                          <div className="text-xs text-slate-400 dark:text-slate-500">
                            {perm.reason || '受系统保护账号'}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {perm.canChangeRole && isOwner && (
                              <select
                                value={u.role || 'user'}
                                disabled={updatingRoleId === u._id}
                                onChange={(e) =>
                                  void handleRoleChange(
                                    u,
                                    e.target.value as 'user' | 'admin' | 'super_admin' | 'owner'
                                  )
                                }
                                className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                              >
                                <option value="user">普通用户</option>
                                <option value="admin">管理员</option>
                                <option value="super_admin">超级管理员</option>
                                <option value="owner">站长 (Owner)</option>
                              </select>
                            )}
                            {isNormal ? (
                              <button
                                type="button"
                                onClick={() => openFreezeDialog(u)}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>{perm.canBan ? '冻结 / 封禁' : '临时冻结'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleUnbanUser(u)}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>解除限制</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                <span className="font-mono tabular-nums">
                  第 {page} / {totalPages} 页
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPage(Math.max(1, page - 1))}
                    disabled={page <= 1}
                    className="min-h-[40px] px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl disabled:opacity-40 font-medium cursor-pointer"
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage(Math.min(totalPages, page + 1))}
                    disabled={page >= totalPages}
                    className="min-h-[40px] px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl disabled:opacity-40 font-medium cursor-pointer"
                  >
                    下一页
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ==================== 2.5 角色审核与角色申诉 ==================== */}
          {activeTab === 'personas' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2">
                <button
                  type="button"
                  onClick={() => setPersonasSubTab('pending')}
                  className={`min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    personasSubTab === 'pending'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  待审角色（{pendingPersonas.length || stats?.pendingPersonas || 0}）
                </button>
                <button
                  type="button"
                  onClick={() => setPersonasSubTab('appeals')}
                  data-testid="admin-persona-appeals-tab"
                  className={`min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
                    personasSubTab === 'appeals'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>角色申诉</span>
                  {pendingAppealsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        personasSubTab === 'appeals'
                          ? 'bg-white/25 text-white'
                          : 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-200'
                      }`}
                    >
                      {pendingAppealsCount}
                    </span>
                  )}
                </button>
              </div>

              {personasSubTab === 'pending' ? (
                <PendingPersonaReviewPanel
                  pendingPersonas={pendingPersonas}
                  loading={pendingPersonasLoading}
                  onReviewed={loadPendingPersonas}
                />
              ) : (
                <PersonaAppealReviewPanel
                  isSuperAdminOrOwner={isSuperOrOwner}
                  onPendingCountChange={setPendingAppealsCount}
                />
              )}
            </div>
          )}

          {/* ==================== 2.6 举报审核 ==================== */}
          {activeTab === 'reports' && (
            <div className="space-y-4">
              {/* 顶部数据源切换：社区举报 vs 客户端日志 / 错误日志 */}
              <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2">
                <button
                  type="button"
                  onClick={() => setReportsSubTab('community')}
                  className={`min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    reportsSubTab === 'community'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  社区举报
                </button>
                <button
                  type="button"
                  onClick={() => setReportsSubTab('client_logs')}
                  className={`min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    reportsSubTab === 'client_logs'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  客户端日志 / 错误日志
                </button>
              </div>

              {reportsSubTab === 'client_logs' ? (
                <ClientLogsPanel />
              ) : (
                <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'pending', label: '待处理' },
                      { id: 'resolved', label: '已处理' },
                      { id: 'dismissed', label: '已驳回' },
                      { id: 'all', label: '全部记录' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setReportFilter(st.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        reportFilter === st.id
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void loadReports(reportFilter)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reportsLoading ? 'animate-spin' : ''}`} />
                  <span>刷新举报</span>
                </button>
              </div>

              {reportsLoading ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
                  正在加载举报列表...
                </div>
              ) : reports.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    当前筛选下暂无举报记录
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((report) => {
                    const targetTypeMap: Record<string, string> = {
                      room: '聊天室',
                      persona: '角色档案',
                      post: '社区动态',
                      comment: '评论留言',
                      user: '用户账号',
                    };
                    const statusLabelMap: Record<string, string> = {
                      pending: '待处理',
                      resolved: '已处理',
                      dismissed: '已驳回',
                    };
                    const statusColor =
                      report.status === 'resolved'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : report.status === 'dismissed'
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-amber-600 dark:text-amber-400';

                    return (
                      <div
                        key={report._id}
                        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              [{targetTypeMap[report.targetType] || report.targetType}] {report.targetName || report.targetId}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                            <span className={`text-xs font-semibold ${statusColor}`}>
                              {statusLabelMap[report.status] || report.status}
                            </span>
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-400">
                            {new Date(report.createdAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 rounded-xl p-3 space-y-1">
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">举报原因：</span>
                            {report.reason}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">详细说明：</span>
                            {report.description}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                            举报人：{report.reporterName || report.reporterUserId}
                            {report.resolutionNote ? ` · 处理备注：${report.resolutionNote}` : ''}
                          </div>
                        </div>

                        {report.status === 'pending' && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={reportNotes[report._id] || ''}
                              onChange={(e) =>
                                setReportNotes((prev) => ({
                                  ...prev,
                                  [report._id]: e.target.value,
                                }))
                              }
                              placeholder="填写核查结论或处置备注（可选）..."
                              className="flex-1 min-h-[40px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleReviewReport(report, 'resolved')}
                                disabled={reviewingReportId === report._id}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {reviewingReportId === report._id ? '处理中...' : '确认违规并结案'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReviewReport(report, 'dismissed')}
                                disabled={reviewingReportId === report._id}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                驳回举报
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
                </>
              )}
            </div>
          )}

          {/* ==================== 3. 落地页配置 ==================== */}
          {activeTab === 'landing' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    万物阁 OmniGe 品牌落地页配置
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    实时同步至首页 `/` 的品牌标语、公告横幅、双模式玩法说明及精选角色展示。
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLandingConfig({ ...DEFAULT_LANDING_CONFIG })}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    恢复默认文案
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveLanding()}
                    disabled={savingLanding || landingLoading}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{savingLanding ? '保存中...' : '保存并发布落地页'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 品牌主视觉文案 */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">品牌定位与主标语</h3>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        顶部引导标语
                      </label>
                      <input
                        type="text"
                        value={landingConfig.heroBadge}
                        onChange={(e) => setLandingConfig({ ...landingConfig, heroBadge: e.target.value })}
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                      />
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                      {(() => {
                        const resolved = resolveLandingDisplayVersion({
                          config: landingConfig,
                          buildVersion: getBuildAppVersion(),
                          latestReleaseVersion: latestReleaseInfo?.latestVersion,
                        });
                        const autoBuildVersion = resolveLandingDisplayVersion({
                          config: { version: '', versionAutoSync: true },
                          buildVersion: getBuildAppVersion(),
                          latestReleaseVersion: latestReleaseInfo?.latestVersion,
                        });
                        const sourceLabel =
                          resolved.source === 'manual'
                            ? '手动覆盖'
                            : resolved.source === 'release'
                            ? '自动跟随最新发布'
                            : resolved.source === 'build'
                            ? '自动跟随当前构建'
                            : '默认兜底版本';
                        return (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  展示版本号
                                </label>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                  当前生效：<span className="font-mono font-semibold text-sky-600 dark:text-sky-400">{resolved.displayVersion}</span> · {sourceLabel}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                  自动同步
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={landingConfig.versionAutoSync}
                                  aria-label="自动同步最新版本号"
                                  onClick={() =>
                                    setLandingConfig((prev) => ({
                                      ...prev,
                                      versionAutoSync: !prev.versionAutoSync,
                                      version:
                                        prev.versionAutoSync && !prev.version
                                          ? autoBuildVersion.displayVersion
                                          : prev.version,
                                    }))
                                  }
                                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                                    landingConfig.versionAutoSync
                                      ? 'bg-sky-600'
                                      : 'bg-slate-300 dark:bg-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                      landingConfig.versionAutoSync ? 'translate-x-6' : 'translate-x-1'
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={landingConfig.versionAutoSync ? '' : landingConfig.version}
                                disabled={landingConfig.versionAutoSync}
                                placeholder={
                                  landingConfig.versionAutoSync
                                    ? `已自动跟随：${autoBuildVersion.displayVersion}`
                                    : `留空将回退自动版本（${autoBuildVersion.displayVersion}）`
                                }
                                onChange={(e) =>
                                  setLandingConfig({ ...landingConfig, version: e.target.value })
                                }
                                className="flex-1 min-w-0 min-h-[40px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white font-mono outline-none focus:border-sky-500 disabled:bg-slate-100/80 disabled:dark:bg-slate-800/70 disabled:text-slate-500 disabled:cursor-not-allowed"
                              />
                              {landingConfig.versionAutoSync ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLandingConfig((prev) => ({
                                      ...prev,
                                      versionAutoSync: false,
                                      version: prev.version || autoBuildVersion.displayVersion,
                                    }))
                                  }
                                  className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-sky-400 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  手动覆盖
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLandingConfig((prev) => ({
                                      ...prev,
                                      versionAutoSync: true,
                                    }))
                                  }
                                  className="min-h-[40px] px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-medium text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  恢复自动同步
                                </button>
                              )}
                            </div>

                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              开启自动同步时，自动取当前构建版本（v{getBuildAppVersion()}）与最新发布版本中较高者；关闭并填写自定义值时优先展示手动版本号。
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      主标题 Slogan（支持以 · 分行突出）
                    </label>
                    <input
                      type="text"
                      value={landingConfig.slogan}
                      onChange={(e) => setLandingConfig({ ...landingConfig, slogan: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white outline-none focus:border-sky-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      副标题阐述
                    </label>
                    <textarea
                      rows={3}
                      value={landingConfig.subSlogan}
                      onChange={(e) => setLandingConfig({ ...landingConfig, subSlogan: e.target.value })}
                      className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500 resize-none"
                    />
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        顶部运营公告横幅
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setLandingConfig({
                            ...landingConfig,
                            announcementEnabled: !landingConfig.announcementEnabled,
                          })
                        }
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                          landingConfig.announcementEnabled ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            landingConfig.announcementEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={landingConfig.announcement}
                      onChange={(e) => setLandingConfig({ ...landingConfig, announcement: e.target.value })}
                      placeholder="输入首页顶部公告文案（开启开关后展示）"
                      className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {/* 双模式玩法文案 */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">双模式玩法介绍</h3>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        模式一标题（角色说）
                      </label>
                      <input
                        type="text"
                        value={landingConfig.characterModeTitle}
                        onChange={(e) =>
                          setLandingConfig({ ...landingConfig, characterModeTitle: e.target.value })
                        }
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        模式一说明
                      </label>
                      <textarea
                        rows={2}
                        value={landingConfig.characterModeDesc}
                        onChange={(e) =>
                          setLandingConfig({ ...landingConfig, characterModeDesc: e.target.value })
                        }
                        className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500 resize-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        模式二标题（本人说）
                      </label>
                      <input
                        type="text"
                        value={landingConfig.selfModeTitle}
                        onChange={(e) =>
                          setLandingConfig({ ...landingConfig, selfModeTitle: e.target.value })
                        }
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        模式二说明
                      </label>
                      <textarea
                        rows={2}
                        value={landingConfig.selfModeDesc}
                        onChange={(e) =>
                          setLandingConfig({ ...landingConfig, selfModeDesc: e.target.value })
                        }
                        className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500 resize-none"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 精选展示角色（从真实 Supabase 公开角色/AI角色勾选） */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      落地页特色角色展示（已选 {landingConfig.featuredPersonaIds.length} / 6）
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      直接从云端已审核公开角色与 AI 共演伙伴中挑选；若未指定，首页将自动拉取最新公开角色。
                    </p>
                  </div>
                  {landingConfig.featuredPersonaIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLandingConfig({ ...landingConfig, featuredPersonaIds: [] })}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      清空手选（使用自动推荐）
                    </button>
                  )}
                </div>

                {landingLoading ? (
                  <div className="py-8 text-center text-xs text-slate-400">正在同步云端公开角色...</div>
                ) : availableChars.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    暂无已审核的公开角色或 AI 伙伴可供展示
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[360px] overflow-y-auto pr-1">
                    {availableChars.map((ch) => {
                      const selected = landingConfig.featuredPersonaIds.includes(ch.key);
                      return (
                        <button
                          key={ch.key}
                          type="button"
                          onClick={() => toggleFeaturedChar(ch.key)}
                          className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                            selected
                              ? 'bg-sky-50/90 dark:bg-sky-950/50 border-sky-400 dark:border-sky-600'
                              : 'bg-slate-50/80 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <img
                            src={ch.avatar || DEFAULT_AVATAR_URL}
                            alt={ch.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {ch.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {ch.source === 'ai' ? 'AI 伙伴' : '社区角色'} · {ch.subtitle}
                            </div>
                          </div>
                          {selected && <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== 4. 运维与邀请码 ==================== */}
          {activeTab === 'operations' && (
            <div className="space-y-6">
              {/* 邀请码创建 & 配额 */}
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Key className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">创建邀请码</h2>
                    </div>
                  </div>

                  {/* 本月配额状态提示 */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-xs space-y-1">
                    {isOwner ? (
                      <div className="text-slate-700 dark:text-slate-200 font-medium">
                        站长权限 · 可无限制创建普通用户、管理员、超级管理员及站长邀请码
                      </div>
                    ) : currentRole === 'super_admin' ? (
                      <>
                        <div className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                          本月管理员邀请码配额：已用 {inviteQuota?.adminInviteUsedThisMonth ?? 0} / 1
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          超级管理员可无限创建普通用户邀请码，每月最多生成 1 个管理员邀请码。
                        </div>
                      </>
                    ) : (
                      <div className="text-slate-600 dark:text-slate-300">
                        普通管理员仅可创建「普通用户」邀请码，管理员及以上邀请码需由超级管理员或站长生成。
                      </div>
                    )}
                  </div>

                  {/* 邀请码类型选择 */}
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                      邀请码类型
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setInviteType('user')}
                        className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          inviteType === 'user'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <UserIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>普通用户</span>
                      </button>

                      {isSuperOrOwner && (
                        <button
                          type="button"
                          onClick={() => setInviteType('admin')}
                          disabled={superAdminMonthlyExhausted}
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                            inviteType === 'admin'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5 shrink-0" />
                          <span>管理员</span>
                        </button>
                      )}

                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => setInviteType('super_admin')}
                            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                              inviteType === 'super_admin'
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>超级管理员</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInviteType('owner')}
                            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                              inviteType === 'owner'
                                ? 'bg-rose-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Crown className="w-3.5 h-3.5 shrink-0" />
                            <span>站长 (Owner)</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      自定义邀请码（可选）
                    </label>
                    <input
                      type="text"
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                      placeholder="留空自动生成，如 OMNIGE2026"
                      maxLength={30}
                      className="w-full min-h-[40px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <span>最大使用次数</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{maxUses} 次</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={maxUses}
                      onChange={(e) => setMaxUses(parseInt(e.target.value, 10))}
                      className="w-full accent-sky-600 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <span>有效天数</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{expiresInDays} 天</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="365"
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(parseInt(e.target.value, 10))}
                      className="w-full accent-sky-600 cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCreateInviteCode()}
                    disabled={
                      creatingInvite || (inviteType === 'admin' && superAdminMonthlyExhausted)
                    }
                    className="w-full min-h-[44px] py-2.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {creatingInvite ? '生成中...' : '生成邀请码'}
                  </button>
                </div>

                {/* 邀请码列表 */}
                <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        已生成邀请码（<span className="font-mono tabular-nums">{inviteCodes.length}</span>）
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        点击复制分享给新成员或受邀管理员
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadOperationsData()}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingInvites ? 'animate-spin' : ''}`} />
                      <span>刷新</span>
                    </button>
                  </div>

                  {loadingInvites ? (
                    <div className="py-12 text-center text-xs text-slate-400">正在加载邀请码列表...</div>
                  ) : inviteCodes.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400">
                      暂无邀请码，可在左侧创建第一枚邀请码
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                      {inviteCodes.map((code) => {
                        const isExpired =
                          new Date(code.expiresAt) < new Date() && code.usesCount < code.maxUses;
                        const isFullyUsed = code.usesCount >= code.maxUses;
                        const typeLabel =
                          code.type === 'owner'
                            ? '站长 (Owner)'
                            : code.type === 'super_admin'
                            ? '超级管理员'
                            : code.type === 'admin'
                            ? '管理员'
                            : '普通用户';
                        const statusLabel = isFullyUsed
                          ? '已用尽'
                          : isExpired
                          ? '已过期'
                          : '生效中';
                        const statusClass = isFullyUsed
                          ? 'text-slate-500 dark:text-slate-400'
                          : isExpired
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400';

                        return (
                          <div
                            key={code._id}
                            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <code className="text-sm font-mono font-bold text-slate-900 dark:text-white tracking-wide">
                                  {code.code}
                                </code>
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {typeLabel}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                  ·
                                </span>
                                <span className={`text-xs font-semibold ${statusClass}`}>
                                  {statusLabel}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                                <span>创建者：{code.createdBy?.username || '系统'}</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  次数 {code.usesCount}/{code.maxUses}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>到期 {new Date(code.expiresAt).toLocaleDateString()}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleCopyInvite(code._id, code.code)}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                {copiedId === code._id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedId === code._id ? '已复制' : '复制'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteInviteCode(code._id)}
                                className="min-w-[36px] min-h-[36px] p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                                title="删除邀请码"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 系统维护模式 & 定时计划（仅超级管理员与站长可见） */}
              {isSuperOrOwner && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div>
                    <MaintenanceControl isSuperAdmin={isSuperOrOwner} />
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">定时维护计划</h2>
                    </div>
                    <MaintenanceScheduler />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== 5. 全站广播 ==================== */}
          {activeTab === 'broadcast' && (
            <div className="max-w-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">全站公告广播推送</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  公告将直接投递至全站所有已注册成员的系统通知信箱。
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    广播标题
                  </label>
                  <input
                    type="text"
                    placeholder="例如：万物阁版本更新与新功能上线公告"
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    className="w-full min-h-[42px] px-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    正文内容
                  </label>
                  <textarea
                    rows={5}
                    placeholder="请输入需要通知全站成员的完整说明..."
                    value={broadcastContent}
                    onChange={(e) => setBroadcastContent(e.target.value)}
                    className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white outline-none focus:border-sky-500 resize-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSendBroadcast()}
                    disabled={broadcasting || !broadcastTitle.trim() || !broadcastContent.trim()}
                    className="min-h-[44px] px-6 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-semibold text-xs rounded-xl transition-colors flex items-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>{broadcasting ? '广播推送中...' : '发送全站广播'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
          {/* ==================== 6. 装扮与头像框（仅 admin 及以上） ==================== */}
          {activeTab === 'cosmetics' && canManageCosmetics && <CosmeticsAdminPanel />}
        </main>
      </div>

      {/* 风控处罚确认弹窗 */}
      {showFreezeModal && selectedUser && (() => {
        const freezeOpts = getFreezeOptionsForTarget(selectedUser);
        const targetPerm = canManageTargetUser(
          currentRole,
          currentUserId,
          selectedUser.role,
          selectedUser._id
        );
        return (
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setShowFreezeModal(false)}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h4 className="text-sm font-bold">账号风控处置：{selectedUser.username}</h4>
              </div>

              {targetPerm.maxFreezeMinutes === 60 && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200">
                  超级管理员对管理员账号仅可执行最高 1 小时（60 分钟）的临时冻结。
                </div>
              )}
              {!targetPerm.canBan && targetPerm.maxFreezeMinutes === null && (
                <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 text-[11px] text-sky-800 dark:text-sky-200">
                  普通管理员仅可执行临时冻结，永久封禁需由超级管理员或站长操作。
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-slate-600 dark:text-slate-300 block mb-1.5 font-medium">
                    处罚类型与时长
                  </label>
                  <select
                    value={freezeDuration}
                    onChange={(e) => setFreezeDuration(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  >
                    {freezeOpts.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-300 block mb-1.5 font-medium">
                    处罚原因说明
                  </label>
                  <input
                    type="text"
                    value={freezeReason}
                    onChange={(e) => setFreezeReason(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFreezeModal(false)}
                  className="min-h-[40px] px-4 py-2 bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 rounded-xl font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleFreezeUser()}
                  disabled={freezing || freezeOpts.length === 0}
                  className="min-h-[40px] px-4 py-2 bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {freezing ? '提交中...' : '确认处置'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default AdminWorkbench;
