// client/src/components/chat/GroupSensitiveMediaPanel.tsx
// 群组高敏感与违规图片展示策略配置面板（GroupSettings 与 RoomSettings 共用）

import React from 'react';
import { ShieldAlert, Eye, Loader2, Save, CheckCircle2, Lock } from 'lucide-react';
import { useI18n } from '../../i18n/i18nContextShared';

interface GroupSensitiveMediaPanelProps {
  enabled: boolean;
  canManage: boolean;
  saving?: boolean;
  onChange: (nextEnabled: boolean) => void;
  onSave: (nextEnabled: boolean) => Promise<void>;
}

export const GroupSensitiveMediaPanel: React.FC<GroupSensitiveMediaPanelProps> = ({
  enabled,
  canManage,
  saving = false,
  onChange,
  onSave,
}) => {
  const { t } = useI18n();

  return (
    <section
      aria-label={t('groupModeration.sensitiveImagesTitle', '高敏感与违规图片策略')}
      className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl rounded-2xl border border-slate-200/70 dark:border-slate-700/70 shadow-sm p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              enabled
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/60'
                : 'bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border border-sky-200/70 dark:border-sky-800/60'
            }`}
          >
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t('groupModeration.sensitiveImagesTitle', '高敏感与违规图片策略')}
              </h3>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                  enabled
                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {enabled
                  ? t('groupModeration.statusAllowed', '已开启隔离查看')
                  : t('groupModeration.statusStrict', '默认严格拦截')}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {t(
                'groupModeration.sensitiveImagesDesc',
                '默认关闭：严重违规图片会被系统直接拦截并撤回。开启后，高敏感图片将改用压缩 Base64 本地存库（不上传外部图床），默认全图模糊隔离，需手动点击确认方可查看，且不向发送者下发违规警告。'
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t('groupModeration.toggleLabel', '允许群聊发送高敏感图片')}
          disabled={!canManage || saving}
          onClick={() => canManage && onChange(!enabled)}
          className={`relative inline-flex min-h-[44px] min-w-[56px] items-center justify-center rounded-xl px-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${
            enabled
              ? 'bg-rose-50 dark:bg-rose-950/40'
              : 'bg-slate-100 dark:bg-slate-800'
          }`}
        >
          <span
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              enabled
                ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>
      </div>

      {/* 机制与安全边界说明 */}
      <div className="rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-3.5 py-3 space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        <div className="flex items-start gap-2">
          <Eye className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
          <span>
            {t(
              'groupModeration.noteIsolation',
              '群内所有轻度敏感图及高敏感图均在前端自动压缩为 ≤500KB WebP Base64，零触碰外部图床，且严禁传入任何 AI 多模态看图模型。'
            )}
          </span>
        </div>
        <div className="flex items-start gap-2">
          {enabled ? (
            <CheckCircle2 className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          )}
          <span>
            {enabled
              ? t(
                  'groupModeration.noteEnabledState',
                  '当前规则：高敏感图将展示「该图片为高敏感图片……点击查看」遮罩；若后续关闭此开关，历史高敏感图片也将立即恢复拦截与清理本地缓存。'
                )
              : t(
                  'groupModeration.noteDisabledState',
                  '当前规则：严重违规图片不落库并触发系统撤回提示与安全警告通知；轻度敏感图仅以 Base64 形式展示普通提示遮罩。'
                )}
          </span>
        </div>
      </div>

      {canManage ? (
        <button
          type="button"
          onClick={() => void onSave(enabled)}
          disabled={saving}
          className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('common.saving', '保存中...')}</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>{t('groupModeration.saveSensitivePolicy', '保存图片安全策略')}</span>
            </>
          )}
        </button>
      ) : (
        <p className="text-xs text-slate-400 dark:text-slate-500">
          {t('groupModeration.adminOnlyNotice', '仅群主与管理员可调整群图片安全策略')}
        </p>
      )}
    </section>
  );
};

export default GroupSensitiveMediaPanel;
