// client/src/components/common/MaintenancePage.tsx
// 万物阁统一跨平台维护页面：适配桌面/平板/手机及安全区，展示维护说明、24h 倒计时、返回首页、官方社群入口与受控管理员/24h通行密码入口

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Clock,
  Home,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/i18nContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import { useLogout } from '../../contexts/logoutContextShared';
import {
  DISCORD_COMMUNITY_INVITE_URL,
  DISCORD_COMMUNITY_NAME,
} from '../../constants/community';
import { DiscordBrandIcon } from './DiscordCommunityLink';
import { openLink } from '../../utils/openLink';
import { isCapacitorApp, isTauriDesktop } from '../../utils/platform';
import {
  computeMaintenanceCountdown,
  format24HourDateTime,
  normalizeMaintenanceRole,
  type MaintenanceCountdown,
} from '../../utils/maintenanceHelpers';
import {
  fetchMaintenanceConfig,
  verifyMaintenancePasscode,
  writeMaintenanceBypassFlag,
} from '../../services/maintenanceService';

interface MaintenancePageProps {
  message?: string;
  endTime?: string | null;
  blockReason?: 'none' | 'guest' | 'user' | 'admin_disallowed';
  onAdminLoginSuccess?: () => void;
}

const MaintenancePage: React.FC<MaintenancePageProps> = ({
  message,
  endTime,
  blockReason = 'guest',
  onAdminLoginSuccess,
}) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { isAuthenticated, userInfo } = useAppData();
  const { logoutWithTransition } = useLogout();

  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [activeTab, setActiveTab] = useState<'passcode' | 'account'>('passcode');
  const [passcode, setPasscode] = useState('');
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const formattedEndTime = format24HourDateTime(endTime);
  const timeLeft: MaintenanceCountdown | null = endTime
    ? computeMaintenanceCountdown(endTime, nowMs)
    : null;

  useEffect(() => {
    if (!endTime) return undefined;
    const endMs = Date.parse(endTime);
    if (!Number.isFinite(endMs) || endMs <= Date.now()) return undefined;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= endMs) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [endTime]);

  const handleGoLanding = () => {
    navigate('/?portal=1', { replace: false });
  };

  const handleDiscordClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isTauriDesktop() || isCapacitorApp()) {
      e.preventDefault();
      void openLink(DISCORD_COMMUNITY_INVITE_URL);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passcode.trim();
    if (!trimmed) {
      toast.error('请输入 24h 维护通行密码');
      return;
    }
    setVerifyingPasscode(true);
    try {
      const res = await verifyMaintenancePasscode(trimmed);
      if (!res.valid) {
        toast.error(res.errorMessage || '通行密码无效，请核对后重试');
        return;
      }
      writeMaintenanceBypassFlag(24 * 60 * 60 * 1000);
      toast.success('通行密码验证通过，已解锁 24 小时白名单访问权限');
      setShowAdminLogin(false);
      setPasscode('');
      window.dispatchEvent(new CustomEvent('maintenanceToggled'));
      onAdminLoginSuccess?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '验证失败，请稍后重试');
    } finally {
      setVerifyingPasscode(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmail.trim() || !adminPassword.trim()) {
      toast.error('请输入管理员邮箱和密码');
      return;
    }

    setLoggingIn(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: adminEmail.trim(),
        password: adminPassword,
      });
      if (error || !data.user) {
        throw new Error(error?.message || '登录失败');
      }

      const [{ data: profile }, latestConfig] = await Promise.all([
        supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle(),
        fetchMaintenanceConfig(),
      ]);

      const role = normalizeMaintenanceRole(profile?.role, true);
      const isAlwaysExempt = role === 'owner' || role === 'super_admin';
      const isAllowedAdmin = role === 'admin' && latestConfig.allow_admin_during_maintenance;

      if (!isAlwaysExempt && !isAllowedAdmin) {
        await supabase.auth.signOut().catch(() => {});
        if (role === 'admin') {
          throw new Error('当前维护期间未开启「允许 Admin 访问」，请使用 24h 通行密码或联系站长');
        }
        throw new Error('维护期间暂停普通账号登录，仅限站长、超级管理员及授权通行人员进入');
      }

      toast.success('管理员身份验证通过');
      setShowAdminLogin(false);
      setAdminPassword('');
      window.dispatchEvent(new CustomEvent('maintenanceToggled'));
      onAdminLoginSuccess?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '管理员验证失败');
    } finally {
      setLoggingIn(false);
    }
  };

  const formatTwoDigits = (num: number) => String(num).padStart(2, '0');

  return (
    <div
      data-unified-ui="true"
      className="min-h-[100dvh] w-full overflow-x-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-slate-100 relative flex flex-col"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 16px)',
        paddingLeft: 'max(env(safe-area-inset-left, 0px), 16px)',
        paddingRight: 'max(env(safe-area-inset-right, 0px), 16px)',
      }}
    >
      {/* 柔和氛围光晕 */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-24 -left-24 w-72 h-72 sm:w-96 sm:h-96 bg-sky-500/20 rounded-full blur-3xl" />
        <div className="absolute -bottom-24 -right-24 w-72 h-72 sm:w-96 sm:h-96 bg-indigo-500/20 rounded-full blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] sm:w-[480px] sm:h-[480px] bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      {/* 顶部栏：左侧品牌标识，右侧受控通行入口 */}
      <header className="relative z-10 w-full max-w-4xl mx-auto flex items-center justify-between gap-3 py-2">
        <button
          type="button"
          onClick={handleGoLanding}
          className="inline-flex items-center gap-2 min-h-[40px] px-2.5 rounded-xl text-slate-200 hover:text-white hover:bg-white/10 transition cursor-pointer min-w-0"
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-md shrink-0">
            <Wrench className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold tracking-tight truncate">万物阁 OmniGe</span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated && userInfo && (
            <button
              type="button"
              onClick={() => void logoutWithTransition()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer"
              title="退出当前账号"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">退出</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdminLogin(true)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0 text-sky-300" />
            <span>{t('maintenance.adminChannel')}</span>
          </button>
        </div>
      </header>

      {/* 主体居中卡片 */}
      <main className="relative z-10 flex-1 flex items-center justify-center py-6 sm:py-10">
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-lg rounded-3xl bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-2xl p-5 sm:p-8 text-center space-y-6"
        >
          {/* 图标 */}
          <div className="mx-auto w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-sky-500/25">
            <Wrench className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
          </div>

          {/* 标题与提示消息 */}
          <div className="space-y-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {t('maintenance.title')}
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
              {message || t('maintenance.defaultMsg')}
            </p>
            {blockReason === 'admin_disallowed' && (
              <div className="inline-flex items-start gap-2 text-left px-3.5 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs leading-relaxed">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>当前维护窗口未开启「允许 Admin 访问」，待站长恢复服务或放行权限后将自动进入。</span>
              </div>
            )}
          </div>

          {/* 预计恢复时间（24 小时制）与倒计时 */}
          {(formattedEndTime || timeLeft) && (
            <div className="rounded-2xl bg-slate-950/50 border border-white/10 p-4 sm:p-5 space-y-4">
              {formattedEndTime && (
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm text-slate-300">
                  <Clock className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="text-slate-400">{t('maintenance.estimatedEnd')}：</span>
                  <span className="font-semibold text-white tabular-nums">{formattedEndTime}</span>
                </div>
              )}

              {timeLeft ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-400 flex items-center justify-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>{t('maintenance.countdownLabel')}</span>
                  </p>
                  <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-xs sm:max-w-sm mx-auto">
                    {[
                      { val: formatTwoDigits(timeLeft.days), label: t('maintenance.dayUnit') },
                      { val: formatTwoDigits(timeLeft.hours), label: t('maintenance.hourUnit') },
                      { val: formatTwoDigits(timeLeft.minutes), label: t('maintenance.minUnit') },
                      { val: formatTwoDigits(timeLeft.seconds), label: t('maintenance.secUnit') },
                    ].map((unit) => (
                      <div
                        key={unit.label}
                        className="rounded-xl bg-gradient-to-b from-sky-500/20 to-indigo-500/10 border border-sky-400/25 py-2.5 px-1 sm:py-3"
                      >
                        <div className="text-lg sm:text-2xl font-bold text-white tabular-nums leading-none">
                          {unit.val}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1.5">{unit.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                formattedEndTime && (
                  <p className="text-xs text-sky-300/90">
                    已接近预计恢复时间，服务恢复后本页面将自动进入。
                  </p>
                )
              )}
            </div>
          )}

          {/* 核心操作按钮：返回首页 + 官方社群 */}
          <div className="space-y-3 pt-1">
            <a
              href={DISCORD_COMMUNITY_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDiscordClick}
              className="group flex items-center justify-between gap-3 w-full px-4 py-3.5 rounded-2xl bg-[#5865F2] hover:bg-[#4752C4] text-white shadow-lg shadow-indigo-500/25 transition"
            >
              <div className="flex items-center gap-3 min-w-0 text-left">
                <div className="w-10 h-10 rounded-xl bg-white text-[#5865F2] flex items-center justify-center shrink-0 shadow-sm">
                  <DiscordBrandIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-snug break-words">
                    {DISCORD_COMMUNITY_NAME}
                  </div>
                  <div className="text-xs text-indigo-100/85 mt-0.5 leading-snug">
                    {t('maintenance.discordHint')}
                  </div>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white/15 group-hover:bg-white/25 transition shrink-0 whitespace-nowrap">
                加入
              </span>
            </a>

            <button
              type="button"
              onClick={handleGoLanding}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>返回首页（Landing Page）</span>
            </button>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed pt-1">
            维护期间登录、注册及社区功能暂停使用；维护结束后本页面将实时自动恢复。
          </p>
        </motion.div>
      </main>

      {/* 受控通行弹窗：24h 维护通行密码 / 管理员账号登录 */}
      <AnimatePresence>
        {showAdminLogin && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              className="bg-slate-900 border border-white/15 rounded-3xl p-5 sm:p-7 w-full max-w-md text-white shadow-2xl relative"
            >
              <button
                type="button"
                onClick={() => setShowAdminLogin(false)}
                className="absolute top-4 right-4 w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                aria-label="关闭弹窗"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="text-center mb-5 pr-6 pl-6">
                <div className="w-11 h-11 bg-sky-500/20 text-sky-300 rounded-2xl flex items-center justify-center mx-auto mb-3 border border-sky-400/30">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-bold text-white">{t('maintenance.adminModalTitle')}</h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {t('maintenance.adminModalDesc')}
                </p>
              </div>

              <div className="grid grid-cols-2 bg-white/5 p-1 rounded-xl mb-5 border border-white/10 gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('passcode')}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                    activeTab === 'passcode'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  24h 通行密码
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('account')}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                    activeTab === 'account'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  管理员账号登录
                </button>
              </div>

              {activeTab === 'passcode' ? (
                <form onSubmit={(e) => void handlePasscodeSubmit(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs text-slate-300 font-medium mb-1.5">
                      24 小时维护通行密码
                    </label>
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="请输入 24h 通行密码"
                      className="w-full px-4 py-3 bg-white/5 border border-white/15 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-sky-400 transition"
                      autoFocus
                    />
                    <p className="text-[11px] text-emerald-300/85 mt-1.5 leading-relaxed">
                      仅限受控白名单使用，验证通过后可在当前设备通行 24 小时。
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={verifyingPasscode}
                    className="w-full min-h-[44px] py-2.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 font-semibold rounded-xl text-white text-sm shadow-lg shadow-sky-500/20 transition disabled:opacity-50 cursor-pointer"
                  >
                    {verifyingPasscode ? '正在校验...' : '验证通行密码'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleAdminLogin(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs text-slate-300 font-medium mb-1.5">
                      管理员邮箱
                    </label>
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="请输入站长或管理员邮箱"
                      className="w-full px-4 py-3 bg-white/5 border border-white/15 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-sky-400 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 font-medium mb-1.5">
                      登录密码
                    </label>
                    <input
                      type="password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="请输入密码"
                      className="w-full px-4 py-3 bg-white/5 border border-white/15 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-sky-400 transition"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loggingIn}
                    className="w-full min-h-[44px] py-2.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 font-semibold rounded-xl text-white text-sm shadow-lg shadow-sky-500/20 transition disabled:opacity-50 cursor-pointer"
                  >
                    {loggingIn ? '验证中...' : '登录并进入后台'}
                  </button>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default MaintenancePage;