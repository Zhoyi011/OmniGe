// client/src/components/admin/CosmeticsAdminPanel.tsx
// 管理员后台装扮/头像框管理模块（严格限制 admin 及以上角色访问）

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Gift,
  ImagePlus,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  COSMETIC_CATEGORY_LABELS,
  COSMETIC_RARITY_LABELS,
  COSMETIC_SLOT_LABELS,
  type CosmeticCategory,
  type CosmeticItem,
  type CosmeticRarity,
  type CosmeticSlot,
} from '../../types/cosmetics';
import { GRANT_ACCOUNT_PAGE_SIZE, adminApi } from '../../services/adminApi';
import { cosmeticsApi, formatCosmeticsError } from '../../services/cosmeticsApi';
import { uploadCosmeticAssetToCloudinary } from '../../services/cloudinaryUpload';
import {
  DEFAULT_FRAME_CALIBRATION,
  canAccessCosmeticsAdmin,
  formatGrantAccountLabel,
  getCosmeticAssetUrl,
  isValidUuid,
  normalizeCalibration,
  type AccountGrantCandidate,
} from '../../utils/cosmeticHelpers';
import { useAppData } from '../../contexts/appDataContextShared';
import AvatarFrame from '../common/AvatarFrame';
import CosmeticCalibrator from './CosmeticCalibrator';
import CosmeticCutoutEditor from './CosmeticCutoutEditor';

interface FormState {
  id?: string;
  slot: CosmeticSlot;
  name: string;
  slug: string;
  description: string;
  category: CosmeticCategory;
  rarity: CosmeticRarity;
  levelTier: number;
  priceDiamonds: string;
  imageUrl: string;
  cloudinaryPublicId: string;
  assetVersion: number;
  calibration: CosmeticItem['calibration'];
  isActive: boolean;
  sortOrder: number;
}

const EMPTY_FORM: FormState = {
  slot: 'frame',
  name: '',
  slug: '',
  description: '',
  category: 'purchasable',
  rarity: 'rare',
  levelTier: 1,
  priceDiamonds: '',
  imageUrl: '',
  cloudinaryPublicId: '',
  assetVersion: 1,
  calibration: { ...DEFAULT_FRAME_CALIBRATION },
  isActive: true,
  sortOrder: 0,
};

export const CosmeticsAdminPanel: React.FC = () => {
  const { userInfo } = useAppData();
  const canAdmin = canAccessCosmeticsAdmin(userInfo?.role);

  const [items, setItems] = useState<CosmeticItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [slotFilter, setSlotFilter] = useState<'all' | 'frame' | 'ring'>('all');
  const [showEditor, setShowEditor] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [previousImageUrl, setPreviousImageUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>('');
  const [showCutoutEditor, setShowCutoutEditor] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 赠礼 / 发放到指定账号背包弹窗
  const [grantTarget, setGrantTarget] = useState<CosmeticItem | null>(null);
  const [grantAccountInput, setGrantAccountInput] = useState('');
  const [grantSearchQuery, setGrantSearchQuery] = useState('');
  const [grantPage, setGrantPage] = useState(1);
  const [grantTotal, setGrantTotal] = useState(0);
  const [grantTotalPages, setGrantTotalPages] = useState(1);
  const [grantHasPrev, setGrantHasPrev] = useState(false);
  const [grantHasNext, setGrantHasNext] = useState(false);
  const [grantNote, setGrantNote] = useState('');
  const [grantAllowDuplicate, setGrantAllowDuplicate] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);
  const [accountOptions, setAccountOptions] = useState<AccountGrantCandidate[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // 停用 / 删除确认弹窗（附可选原因写入站内邮件）
  const [actionConfirm, setActionConfirm] = useState<{
    type: 'deactivate' | 'delete';
    item: CosmeticItem;
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const grantFetchSeqRef = useRef(0);

  const loadList = useCallback(async () => {
    if (!canAdmin) return;
    setLoading(true);
    try {
      const list = await cosmeticsApi.listAllForAdmin();
      setItems(list);
    } catch (err) {
      toast.error(formatCosmeticsError(err, '加载装扮列表失败'));
    } finally {
      setLoading(false);
    }
  }, [canAdmin]);

  const fetchGrantAccounts = useCallback(
    async (query: string, page: number) => {
      if (!canAdmin) return;
      const seq = ++grantFetchSeqRef.current;
      setLoadingAccounts(true);
      try {
        const res = await adminApi.searchGrantAccounts({
          query,
          page,
          pageSize: GRANT_ACCOUNT_PAGE_SIZE,
        });
        if (seq !== grantFetchSeqRef.current) return;
        setAccountOptions(res.items);
        setGrantTotal(res.total);
        setGrantTotalPages(res.totalPages);
        setGrantHasPrev(res.hasPrev);
        setGrantHasNext(res.hasNext);
      } catch {
        if (seq !== grantFetchSeqRef.current) return;
        // 检索列表失败时仍允许直接粘贴目标账号 UUID 发放
      } finally {
        if (seq === grantFetchSeqRef.current) {
          setLoadingAccounts(false);
        }
      }
    },
    [canAdmin]
  );

  useEffect(() => {
    if (!grantTarget?.id) return undefined;
    const timer = window.setTimeout(() => {
      void fetchGrantAccounts(grantSearchQuery, grantPage);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchGrantAccounts, grantPage, grantSearchQuery, grantTarget?.id]);

  useEffect(() => {
    if (!showEditor && !grantTarget && !actionConfirm) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showCutoutEditor) return;
      if (actionConfirm) {
        if (!actionBusy) {
          setActionConfirm(null);
          setActionReason('');
        }
        return;
      }
      if (grantTarget) {
        if (!granting) {
          setGrantTarget(null);
          setGrantAccountInput('');
          setGrantNote('');
          setGrantError(null);
        }
        return;
      }
      if (showEditor && !saving && !uploading) {
        setShowEditor(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionBusy, actionConfirm, grantTarget, granting, saving, showCutoutEditor, showEditor, uploading]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadList();
    });
    return () => {
      active = false;
    };
  }, [loadList]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  if (!canAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
          仅管理员及以上角色可访问装扮管理模块。
        </p>
      </div>
    );
  }

  const openCreateModal = () => {
    setForm({ ...EMPTY_FORM, calibration: { ...DEFAULT_FRAME_CALIBRATION } });
    setPreviousImageUrl('');
    setPendingBlob(null);
    setLocalPreviewUrl('');
    setFormError(null);
    setShowEditor(true);
  };

  const openEditModal = (item: CosmeticItem) => {
    setForm({
      id: item.id,
      slot: item.slot,
      name: item.name,
      slug: item.slug || '',
      description: item.description || '',
      category: item.category,
      rarity: item.rarity,
      levelTier: item.levelTier,
      priceDiamonds: item.priceDiamonds !== null ? String(item.priceDiamonds) : '',
      imageUrl: item.imageUrl,
      cloudinaryPublicId: item.cloudinaryPublicId || '',
      assetVersion: item.assetVersion,
      calibration: normalizeCalibration(item.calibration),
      isActive: item.isActive,
      sortOrder: item.sortOrder,
    });
    setPreviousImageUrl(item.imageUrl);
    setPendingBlob(null);
    setLocalPreviewUrl('');
    setFormError(null);
    setShowEditor(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'image/png' && file.type !== 'image/webp' && file.type !== 'image/jpeg') {
      toast.error('请上传 PNG（推荐 2000×2000 透明底）、WebP 或 JPG 图片');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    if (localPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(localPreviewUrl);
    }
    setPendingBlob(file);
    setLocalPreviewUrl(nextUrl);
    setFormError(null);
    toast.success('已载入本地素材，可先智能抠图精修，或直接点「确认创建」自动上传保存');
  };

  const handleUploadAsset = async (blobToUpload?: Blob) => {
    const targetBlob = blobToUpload || pendingBlob;
    if (!targetBlob) {
      toast.error('请先选择待上传的图片文件');
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadCosmeticAssetToCloudinary(targetBlob, {
        onProgress: (p) => setUploadProgress(p),
      });
      setForm((prev) => ({
        ...prev,
        imageUrl: uploaded.url,
        cloudinaryPublicId: uploaded.publicId,
      }));
      setPendingBlob(null);
      if (localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
      setLocalPreviewUrl('');
      setFormError(null);
      toast.success('素材已直传 Cloudinary（跳过审核，保留透明通道）');
    } catch (err) {
      const msg = formatCosmeticsError(err, '上传至 Cloudinary 失败');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleCutoutApply = (blob: Blob, dataUrl: string) => {
    if (localPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(localPreviewUrl);
    }
    setPendingBlob(blob);
    setLocalPreviewUrl(dataUrl);
    setShowCutoutEditor(false);
    toast.success('已应用精修 PNG，点击「上传到 Cloudinary」即可同步生效');
  };

  const handleSave = async () => {
    setFormError(null);
    if (!form.name.trim()) {
      const msg = '请填写装扮名称';
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (!pendingBlob && !form.imageUrl.trim()) {
      const msg = '请先选择并上传装扮图片';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    setSaving(true);
    let finalImageUrl = form.imageUrl.trim();
    let finalPublicId = form.cloudinaryPublicId.trim() || null;

    try {
      // 若有尚未上传的本地素材/精修 PNG，自动先上传至 Cloudinary 再入库
      if (pendingBlob) {
        setUploading(true);
        setUploadProgress(0);
        const uploaded = await uploadCosmeticAssetToCloudinary(pendingBlob, {
          onProgress: (p) => setUploadProgress(p),
        });
        finalImageUrl = uploaded.url;
        finalPublicId = uploaded.publicId || null;
        setForm((prev) => ({
          ...prev,
          imageUrl: uploaded.url,
          cloudinaryPublicId: uploaded.publicId,
        }));
        setPendingBlob(null);
        if (localPreviewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(localPreviewUrl);
        }
        setLocalPreviewUrl('');
        setUploading(false);
      }

      const parsedPrice = form.priceDiamonds.trim();
      const priceValue =
        parsedPrice === ''
          ? null
          : Number.isFinite(Number(parsedPrice))
          ? Math.max(0, Math.round(Number(parsedPrice)))
          : null;

      await cosmeticsApi.saveCosmetic(
        {
          id: form.id,
          slot: form.slot,
          name: form.name.trim(),
          slug: form.slug.trim() || null,
          description: form.description.trim(),
          category: form.category,
          rarity: form.rarity,
          levelTier: form.levelTier,
          priceDiamonds: priceValue,
          imageUrl: finalImageUrl,
          cloudinaryPublicId: finalPublicId,
          assetVersion: form.assetVersion,
          calibration: form.calibration,
          isActive: form.isActive,
          sortOrder: form.sortOrder,
        },
        previousImageUrl
      );
      toast.success(form.id ? '装扮已更新并刷新全站版本缓存' : '装扮已创建');
      setShowEditor(false);
      await loadList();
    } catch (err) {
      const msg = formatCosmeticsError(err, '保存失败，请稍后重试');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      setSaving(false);
    }
  };

  const handleOpenGrantModal = (item: CosmeticItem) => {
    setGrantTarget(item);
    setGrantAccountInput('');
    setGrantSearchQuery('');
    setGrantPage(1);
    setGrantTotal(0);
    setGrantTotalPages(1);
    setGrantHasPrev(false);
    setGrantHasNext(false);
    setGrantNote('');
    setGrantAllowDuplicate(false);
    setGrantError(null);
    setAccountOptions([]);
  };

  const handleToggleActive = (item: CosmeticItem) => {
    if (item.isActive) {
      setActionReason('');
      setActionConfirm({ type: 'deactivate', item });
      return;
    }
    void (async () => {
      try {
        await cosmeticsApi.toggleCosmeticActive(item.id, true);
        toast.success('已重新启用');
        await loadList();
      } catch (err) {
        toast.error(formatCosmeticsError(err, '更新状态失败'));
      }
    })();
  };

  const handleDelete = (item: CosmeticItem) => {
    setActionReason('');
    setActionConfirm({ type: 'delete', item });
  };

  const handleConfirmAction = async () => {
    if (!actionConfirm || actionBusy) return;
    setActionBusy(true);
    try {
      if (actionConfirm.type === 'deactivate') {
        const res = await cosmeticsApi.toggleCosmeticActive(
          actionConfirm.item.id,
          false,
          actionReason
        );
        toast.success(
          res.notifiedCount > 0
            ? `已停用并通知 ${res.notifiedCount} 位受影响账号（已自动回退无框）`
            : '已停用，前台将自动静默回退无框'
        );
      } else {
        const res = await cosmeticsApi.deleteCosmetic(actionConfirm.item.id, actionReason);
        toast.success(
          res.notifiedCount > 0
            ? `已删除「${actionConfirm.item.name}」并通知 ${res.notifiedCount} 位受影响账号`
            : `已删除「${actionConfirm.item.name}」`
        );
      }
      setActionConfirm(null);
      setActionReason('');
      await loadList();
    } catch (err) {
      toast.error(
        formatCosmeticsError(
          err,
          actionConfirm.type === 'deactivate' ? '停用失败' : '删除失败'
        )
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleGrant = async () => {
    if (!grantTarget) return;
    setGrantError(null);
    const cleanUserId = grantAccountInput.trim();
    if (!isValidUuid(cleanUserId)) {
      const msg = '请选择有效账号或输入正确的账号 UUID';
      setGrantError(msg);
      toast.error(msg);
      return;
    }
    setGranting(true);
    try {
      const res = await cosmeticsApi.grantToAccount({
        userId: cleanUserId,
        cosmeticId: grantTarget.id,
        note: grantNote,
        allowDuplicate: grantAllowDuplicate,
      });
      if (res.duplicateBlocked) {
        const msg =
          res.message || '该账号背包中已持有未使用的同款装扮，已拦截重复发放。';
        setGrantError(msg);
        toast.error(msg);
        return;
      }
      toast.success(res.message || '已发放到目标账号背包并发送站内邮件通知');
      setGrantTarget(null);
      setGrantAccountInput('');
      setGrantNote('');
      setGrantAllowDuplicate(false);
      setGrantError(null);
    } catch (err) {
      const msg = formatCosmeticsError(err, '发放到账号背包失败');
      setGrantError(msg);
      toast.error(msg);
    } finally {
      setGranting(false);
    }
  };

  const filteredItems = items.filter((it) => slotFilter === 'all' || it.slot === slotFilter);
  const activePreviewUrl = localPreviewUrl || form.imageUrl;

  return (
    <div className="space-y-5">
      {/* 顶部工具栏 */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(
              [
                { id: 'all', label: '全部槽位' },
                { id: 'frame', label: '头像框' },
                { id: 'ring', label: '戒指（预留）' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSlotFilter(tab.id)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  slotFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadList()}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>新增装扮 / 头像框</span>
        </button>
      </div>

      {/* 列表区域 */}
      {loading ? (
        <div className="py-16 flex items-center justify-center text-slate-400 gap-2 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
          <span>正在加载装扮库...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 p-12 text-center space-y-2">
          <Sparkles className="w-8 h-8 mx-auto text-sky-400" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">暂无装扮记录</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            点击右上角「新增装扮 / 头像框」，上传 2000×2000 PNG 即可智能抠图与全局校准。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 space-y-3 transition ${
                item.isActive
                  ? 'border-slate-200/80 dark:border-slate-800'
                  : 'border-slate-200/50 dark:border-slate-800/60 opacity-65'
              }`}
            >
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 flex items-center justify-center shrink-0">
                  {item.slot === 'frame' ? (
                    <AvatarFrame
                      avatarUrl="/icons/favicon.svg"
                      frameName={getCosmeticAssetUrl(item.imageUrl, 'md', item.assetVersion)}
                      calibrationOverride={item.calibration}
                      size="md"
                    />
                  ) : (
                    <img
                      src={getCosmeticAssetUrl(item.imageUrl, 'md', item.assetVersion)}
                      alt={item.name}
                      className="w-14 h-14 object-contain"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {item.name}
                    </span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60">
                      {COSMETIC_SLOT_LABELS[item.slot]}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{COSMETIC_CATEGORY_LABELS[item.category]}</span>
                    <span>·</span>
                    <span>{COSMETIC_RARITY_LABELS[item.rarity]}</span>
                    <span>·</span>
                    <span>Lv.{item.levelTier}</span>
                    <span>·</span>
                    <span className="font-mono">v{item.assetVersion}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">
                    X:{item.calibration.offsetX}% Y:{item.calibration.offsetY}% S:{item.calibration.scale}×
                  </div>
                </div>
              </div>

              {item.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {item.description}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span
                  className={`text-[11px] font-semibold ${
                    item.isActive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {item.isActive ? '生效中' : '已停用（静默回退无框）'}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenGrantModal(item)}
                    disabled={!item.isActive}
                    title={item.isActive ? '赠礼 / 发放到账号背包' : '停用中不可发放'}
                    aria-label={`发放到账号 ${item.name}`}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Gift className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    title="编辑与校准"
                    aria-label={`编辑 ${item.name}`}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(item)}
                    title={item.isActive ? '停用' : '启用'}
                    aria-label={`${item.isActive ? '停用' : '启用'} ${item.name}`}
                    className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg flex items-center justify-center cursor-pointer ${
                      item.isActive
                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    title="删除装扮"
                    aria-label={`删除 ${item.name}`}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 新增/编辑弹窗 */}
      {showEditor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cosmetic-editor-modal-title"
          className="fixed inset-0 z-[10000] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        >
          <div className="w-full max-w-4xl max-h-[92dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3
                id="cosmetic-editor-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                {form.id ? `编辑装扮 · ${form.name}` : '新增装扮 / 头像框'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                aria-label="关闭弹窗"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* 基础属性 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    装扮名称 *
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="例如：星海银环"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    槽位类型
                  </label>
                  <select
                    value={form.slot}
                    onChange={(e) => setForm((p) => ({ ...p, slot: e.target.value as CosmeticSlot }))}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none"
                  >
                    <option value="frame">头像框（frame）</option>
                    <option value="ring">戒指（ring · 预留）</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    分类
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, category: e.target.value as CosmeticCategory }))
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none"
                  >
                    <option value="purchasable">可购买</option>
                    <option value="limited">限定</option>
                    <option value="event">活动</option>
                    <option value="system">系统</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    稀有度
                  </label>
                  <select
                    value={form.rarity}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, rarity: e.target.value as CosmeticRarity }))
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none"
                  >
                    <option value="common">普通</option>
                    <option value="rare">稀有</option>
                    <option value="epic">史诗</option>
                    <option value="legendary">传说</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    装扮等级 (1–10)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={form.levelTier}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        levelTier: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    预留定价（可选 · 暂不扣款）
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.priceDiamonds}
                    onChange={(e) => setForm((p) => ({ ...p, priceDiamonds: e.target.value }))}
                    placeholder="留空表示未定价"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  装扮描述
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="简要说明设计灵感或获取来源..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none resize-none"
                />
              </div>

              {/* 素材上传与智能抠图 */}
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      素材上传（推荐 2000×2000 PNG，直传 Cloudinary 不经敏感审核）
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      当前版本：v{form.assetVersion} · 更新图片后自动递增版本号刷新客户端缓存
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-sky-500" />
                      <span>选择图片</span>
                    </button>
                    {activePreviewUrl && (
                      <button
                        type="button"
                        onClick={() => setShowCutoutEditor(true)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>智能抠图 / 精修</span>
                      </button>
                    )}
                    {pendingBlob && (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => void handleUploadAsset()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {uploading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>上传中 {uploadProgress}%</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>上传到 Cloudinary</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 精细全局校准器 */}
              {form.slot === 'frame' && activePreviewUrl && (
                <CosmeticCalibrator
                  imageUrl={activePreviewUrl}
                  assetVersion={localPreviewUrl ? undefined : form.assetVersion}
                  value={form.calibration}
                  onChange={(next) => setForm((p) => ({ ...p, calibration: next }))}
                />
              )}

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                  className="rounded accent-sky-600"
                />
                <span>启用此装扮（停用后前台将自动静默回退无框）</span>
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <span className="break-words leading-relaxed">{formError}</span>
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={() => void handleSave()}
                  className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {(saving || uploading) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {uploading
                      ? `上传素材中 ${uploadProgress}%`
                      : saving
                      ? '保存中...'
                      : form.id
                      ? '保存修改'
                      : '确认创建'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 按需挂载：智能抠图精修编辑器 */}
      {showCutoutEditor && activePreviewUrl && (
        <CosmeticCutoutEditor
          isOpen={showCutoutEditor}
          sourceUrl={
            localPreviewUrl || getCosmeticAssetUrl(form.imageUrl, 'original', form.assetVersion)
          }
          onClose={() => setShowCutoutEditor(false)}
          onApplyBlob={handleCutoutApply}
        />
      )}

      {/* 管理员赠礼 / 发放到指定账号背包 */}
      {grantTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cosmetic-grant-modal-title"
          className="fixed inset-0 z-[10010] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 flex flex-col gap-4 shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-2 shrink-0">
              <div>
                <h4
                  id="cosmetic-grant-modal-title"
                  className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5"
                >
                  <Gift className="w-4 h-4 text-sky-500" />
                  <span>赠礼 / 发放到指定账号</span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  「{grantTarget.name}」将作为一次性道具进入目标账号背包，并自动发送站内邮件通知。
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGrantTarget(null);
                  setGrantAccountInput('');
                  setGrantNote('');
                  setGrantError(null);
                }}
                aria-label="关闭发放弹窗"
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
              {/* 账号搜索（服务端检索 + 分页） */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  按账号检索（昵称 / 用户名 / 邮箱 / UUID）
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={grantSearchQuery}
                    onChange={(e) => {
                      setGrantSearchQuery(e.target.value);
                      setGrantPage(1);
                    }}
                    placeholder="搜索目标账号..."
                    className="w-full min-h-[40px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/60 dark:bg-slate-950/30">
                  {loadingAccounts ? (
                    <div className="p-3 text-xs text-slate-400 flex items-center justify-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                      <span>正在检索云端账号...</span>
                    </div>
                  ) : accountOptions.length === 0 ? (
                    <div className="p-3 text-xs text-slate-400 text-center">
                      未找到匹配账号，也可直接粘贴下方账号 UUID
                    </div>
                  ) : (
                    accountOptions.map((acc) => {
                      const isPicked = grantAccountInput.trim() === acc.id;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            setGrantAccountInput(acc.id);
                            setGrantError(null);
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                            isPicked
                              ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {formatGrantAccountLabel(acc)}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate font-mono">
                              {acc.username ? `@${acc.username} · ` : ''}
                              {acc.email || acc.id}
                            </div>
                          </div>
                          {isPicked && <UserCheck className="w-4 h-4 shrink-0 text-sky-500" />}
                        </button>
                      );
                    })
                  )}
                </div>

                {grantTotal > 0 && (
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums">
                      第 {grantPage} / {grantTotalPages} 页 · 共 {grantTotal} 个账号
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={loadingAccounts || !grantHasPrev}
                        onClick={() => setGrantPage((p) => Math.max(1, p - 1))}
                        aria-label="上一页账号"
                        className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[28px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center gap-0.5 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={loadingAccounts || !grantHasNext}
                        onClick={() => setGrantPage((p) => p + 1)}
                        aria-label="下一页账号"
                        className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[28px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center gap-0.5 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 直接输入账号 UUID */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  目标账号 UUID *
                </label>
                <input
                  type="text"
                  value={grantAccountInput}
                  onChange={(e) => {
                    setGrantAccountInput(e.target.value);
                    setGrantError(null);
                  }}
                  placeholder="粘贴或点击上方列表填入账号 UUID..."
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm sm:text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-sky-500"
                />
              </div>

              {/* 可选附言 */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  赠礼附言（选填，将写入站内邮件）
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={grantNote}
                  onChange={(e) => setGrantNote(e.target.value)}
                  placeholder="例如：感谢参与星海活动，前往背包挑选角色使用吧～"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                />
              </div>

              {/* 防重复 / 幂等开关 */}
              <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer rounded-xl border border-slate-200/70 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 p-2.5">
                <input
                  type="checkbox"
                  checked={grantAllowDuplicate}
                  onChange={(e) => setGrantAllowDuplicate(e.target.checked)}
                  className="mt-0.5 rounded accent-sky-600"
                />
                <span>
                  允许同账号追加发放（默认关闭以防止误发重复份数；勾选后可为同账号追加第 2 份用于解锁多个角色）
                </span>
              </label>

              {grantError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <span className="break-words leading-relaxed">{grantError}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGrantTarget(null);
                  setGrantAccountInput('');
                  setGrantNote('');
                  setGrantError(null);
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={granting || !grantAccountInput.trim()}
                onClick={() => void handleGrant()}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 text-white text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                {granting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{granting ? '发放中...' : '确认发放到背包'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 停用 / 删除确认弹窗（向受影响账号派发站内邮件） */}
      {actionConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cosmetic-action-confirm-title"
          className="fixed inset-0 z-[10015] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl">
            <h4
              id="cosmetic-action-confirm-title"
              className="text-sm font-bold text-slate-900 dark:text-white"
            >
              {actionConfirm.type === 'deactivate'
                ? `确认停用「${actionConfirm.item.name}」？`
                : `确认删除「${actionConfirm.item.name}」？`}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {actionConfirm.type === 'deactivate'
                ? '停用后，当前佩戴该头像框的角色将自动回退为默认无框，并向所有持有/佩戴账号发送站内邮件通知。'
                : '删除后不可恢复，所有关联的背包道具、解锁与佩戴记录会被移除并安全回退无框，同时向受影响账号发送站内邮件通知。'}
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                通知说明（选填，将附带在站内邮件中）
              </label>
              <input
                type="text"
                maxLength={200}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  actionConfirm.type === 'deactivate'
                    ? '例如：素材优化维护中，敬请期待重新上架'
                    : '例如：版本调整下架'
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setActionConfirm(null);
                  setActionReason('');
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleConfirmAction()}
                className={`min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                  actionConfirm.type === 'deactivate'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {actionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{actionConfirm.type === 'deactivate' ? '确认停用并通知' : '确认删除并通知'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CosmeticsAdminPanel;
