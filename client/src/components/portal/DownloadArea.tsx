// client/src/components/portal/DownloadArea.tsx

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  Globe,
  Monitor,
  Smartphone,
  Download,
  Sparkles,
  ArrowRight,
  Share,
  PlusSquare,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { PWAInstallButton } from '../common/PWAStatusPrompt';
import {
  checkForAppUpdate,
  getCurrentAppVersion,
  type UpdateCheckResult,
} from '../../services/appUpdateService';
import { formatDisplayVersion } from '../../services/appUpdateHelpers';
import { openLink } from '../../utils/openLink';
import { createCardScrollMotionProps, createSubCardMotionProps } from '../../utils/cardMotion';

export interface DownloadAreaProps {
  /** 外部统一解析的展示版本号（如 v1.1.2）；缺省时自动取发布版本或当前构建版本 */
  displayVersion?: string;
  /** 由 LandingPage 统一拉取的发布信息，避免重复请求 */
  releaseInfo?: UpdateCheckResult | null;
  loadingRelease?: boolean;
  onRefreshRelease?: () => Promise<void>;
}

export const DownloadArea: React.FC<DownloadAreaProps> = ({
  displayVersion: propDisplayVersion,
  releaseInfo: controlledReleaseInfo,
  loadingRelease: controlledLoadingRelease,
  onRefreshRelease,
}) => {
  const navigate = useNavigate();
  const [showPwaGuide, setShowPwaGuide] = useState(false);
  const [internalReleaseInfo, setInternalReleaseInfo] = useState<UpdateCheckResult | null>(null);
  const [internalLoadingRelease, setInternalLoadingRelease] = useState(
    controlledReleaseInfo === undefined
  );

  const isControlled = controlledReleaseInfo !== undefined;
  const releaseInfo = isControlled ? controlledReleaseInfo : internalReleaseInfo;
  const loadingRelease =
    controlledLoadingRelease !== undefined ? controlledLoadingRelease : internalLoadingRelease;

  const appVersion = getCurrentAppVersion();

  useEffect(() => {
    if (isControlled) return;
    const controller = new AbortController();
    checkForAppUpdate(controller.signal, { silent: true })
      .then((res) => setInternalReleaseInfo(res))
      .catch(() => {})
      .finally(() => setInternalLoadingRelease(false));
    return () => controller.abort();
  }, [isControlled]);

  const refreshRelease = async () => {
    if (onRefreshRelease) {
      await onRefreshRelease();
      return;
    }
    setInternalLoadingRelease(true);
    const res = await checkForAppUpdate();
    setInternalReleaseInfo(res);
    setInternalLoadingRelease(false);
    if (res.status === 'unconfigured') {
      toast('尚未绑定 GitHub 发布仓库，完成后可在此直连下载最新安装包', { icon: 'ℹ️' });
    } else if (res.status === 'error') {
      toast.error(`获取发布版本失败：${res.errorMessage || '网络异常'}`);
    } else {
      toast.success(`已同步最新版本信息 ${formatDisplayVersion(res.latestVersion || res.currentVersion)}`);
    }
  };

  const assets = releaseInfo?.assets || {};
  const releaseFallbackUrl = releaseInfo?.releaseUrl;
  const displayVersion =
    formatDisplayVersion(propDisplayVersion || releaseInfo?.latestVersion || appVersion) || 'v1.0.0';

  return (
    <section
      id="download"
      className="py-16 sm:py-20 px-4 relative scroll-mt-24 bg-gradient-to-b from-transparent via-sky-50/50 dark:via-slate-900/50 to-transparent"
    >
      <div className="max-w-6xl mx-auto space-y-10 sm:space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wide tabular-nums">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>全平台发布 · 当前版本 {displayVersion}</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight [text-wrap:balance]">
            多端体验与客户端矩阵
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-base max-w-xl mx-auto font-medium leading-relaxed">
            全面支持 Web（omnige.ai.studio）、PWA 桌面独立应用、Android APK，以及 Windows / Linux 桌面客户端。
          </p>
        </div>

        {/* Download Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Web & PWA Version */}
          <motion.div
            {...createCardScrollMotionProps({ index: 0 })}
            className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-[border-color,box-shadow] duration-200 flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md shadow-sky-500/20">
                <Globe className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Web / PWA</h3>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                  即刻畅玩
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                托管于 AI Studio Publish（omnige.ai.studio），支持浏览器直开及一键安装为独立离线 PWA 应用。
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate('/chat')}
                className="w-full min-h-[42px] py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>免安装 · 立即进入</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <PWAInstallButton className="w-full" />
            </div>
          </motion.div>

          {/* Desktop Tauri V2 (Windows & Linux) */}
          <motion.div
            {...createCardScrollMotionProps({ index: 1 })}
            className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-[border-color,box-shadow] duration-200 flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white flex items-center justify-center shadow-md">
                <Monitor className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Windows &amp; Linux</h3>
                <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                  Tauri V2
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                基于 Rust + Tauri V2 构建，体积轻巧、启动迅捷，原生提供 Windows (.exe) 与 Linux (.AppImage / .deb)。
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              {assets.exe || assets.appImage || assets.deb || releaseFallbackUrl ? (
                <>
                  {assets.exe && (
                    <button
                      type="button"
                      onClick={() => openLink(assets.exe!)}
                      className="w-full min-h-[42px] py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 rounded-xl font-semibold text-xs transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Windows 安装包 (.exe)</span>
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {assets.appImage && (
                      <button
                        type="button"
                        onClick={() => openLink(assets.appImage!)}
                        className="min-h-[38px] py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>.AppImage</span>
                      </button>
                    )}
                    {assets.deb && (
                      <button
                        type="button"
                        onClick={() => openLink(assets.deb!)}
                        className="min-h-[38px] py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>.deb</span>
                      </button>
                    )}
                  </div>
                  {!assets.exe && !assets.appImage && !assets.deb && releaseFallbackUrl && (
                    <button
                      type="button"
                      onClick={() => openLink(releaseFallbackUrl)}
                      className="w-full min-h-[42px] py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>前往 GitHub Release 下载</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={refreshRelease}
                  disabled={loadingRelease}
                  className="w-full min-h-[42px] py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loadingRelease ? 'animate-spin' : ''}`} />
                  <span>{loadingRelease ? '正在查询桌面端发布...' : '获取桌面端最新版本'}</span>
                </button>
              )}
            </div>
          </motion.div>

          {/* Android APK & PWA Guide */}
          <motion.div
            {...createCardScrollMotionProps({ index: 2 })}
            className="bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl p-7 shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-[border-color,box-shadow] duration-200 flex flex-col justify-between group"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
                <Smartphone className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Android APK</h3>
                <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                  Capacitor
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                正式签名 Android Release APK，支持深度链接登录回跳与触控震动反馈；iOS 推荐使用 Safari PWA 安装。
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              {assets.apk || releaseFallbackUrl ? (
                <button
                  type="button"
                  onClick={() => openLink(assets.apk || releaseFallbackUrl!)}
                  className="w-full min-h-[42px] py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{assets.apk ? '下载 Android 安装包 (.apk)' : '前往 Release 查看 APK'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={refreshRelease}
                  disabled={loadingRelease}
                  className="w-full min-h-[42px] py-2.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-xl font-semibold text-xs shadow-md shadow-sky-500/20 hover:opacity-95 transition-all flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loadingRelease ? 'animate-spin' : ''}`} />
                  <span>{loadingRelease ? '正在检查 APK 发布...' : '检查 Android APK 更新'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPwaGuide(!showPwaGuide)}
                className="w-full min-h-[40px] py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <PlusSquare className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{showPwaGuide ? '收起桌面添加教程' : 'PWA 添加至桌面教程'}</span>
              </button>
            </div>
          </motion.div>
        </div>

        {/* PWA Add to Homescreen Step-by-Step Card */}
        <AnimatePresence>
          {showPwaGuide && (
            <motion.div
              key="pwa-guide-card"
              {...createSubCardMotionProps({ y: 12, scale: 0.98, duration: 0.3 })}
              className="p-6 sm:p-7 bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl border border-sky-200/80 dark:border-slate-800 rounded-3xl space-y-4 shadow-sm"
            >
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
              <span>如何将“万物阁”添加至手机桌面（独立 App 体验）</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
              <div className="p-4 bg-slate-50/90 dark:bg-slate-800/70 rounded-2xl border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <div className="font-bold text-slate-800 dark:text-white">
                  iOS (Safari 浏览器)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-400 leading-relaxed">
                  <li>在 Safari 浏览器中打开万物阁网站；</li>
                  <li>
                    点击底部工具栏中间的 <Share className="w-3.5 h-3.5 inline text-sky-500" />{' '}
                    <strong>分享</strong> 按钮；
                  </li>
                  <li>
                    向下滑动找到并点击 <PlusSquare className="w-3.5 h-3.5 inline text-sky-500" />{' '}
                    <strong>添加到主屏幕</strong>；
                  </li>
                  <li>确认名称“万物阁”后点击右上角“添加”即可。</li>
                </ol>
              </div>

              <div className="p-4 bg-slate-50/90 dark:bg-slate-800/70 rounded-2xl border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <div className="font-bold text-slate-800 dark:text-white">
                  Android (Chrome / Edge)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-400 leading-relaxed">
                  <li>使用 Chrome 或 Edge 打开万物阁网页；</li>
                  <li>
                    点击右上角 <strong>三点菜单</strong>；
                  </li>
                  <li>
                    选择 <strong>安装应用</strong> 或 <strong>添加到主屏幕</strong>；
                  </li>
                  <li>回到桌面，即可像原生 App 一样独立打开畅玩。</li>
                </ol>
              </div>
            </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
