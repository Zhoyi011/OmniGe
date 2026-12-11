// client/src/components/portal/DownloadArea.tsx

import React, { useEffect, useState } from 'react';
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
import { openLink } from '../../utils/openLink';

export const DownloadArea: React.FC = () => {
  const navigate = useNavigate();
  const [showPwaGuide, setShowPwaGuide] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<UpdateCheckResult | null>(null);
  const [loadingRelease, setLoadingRelease] = useState(true);

  const appVersion = getCurrentAppVersion();

  useEffect(() => {
    const controller = new AbortController();
    checkForAppUpdate(controller.signal)
      .then((res) => setReleaseInfo(res))
      .catch(() => {})
      .finally(() => setLoadingRelease(false));
    return () => controller.abort();
  }, []);

  const refreshRelease = async () => {
    setLoadingRelease(true);
    const res = await checkForAppUpdate();
    setReleaseInfo(res);
    setLoadingRelease(false);
    if (res.status === 'unconfigured') {
      toast('尚未绑定 GitHub 发布仓库，完成后可在此直连下载最新安装包', { icon: 'ℹ️' });
    } else if (res.status === 'error') {
      toast.error(`获取发布版本失败：${res.errorMessage || '网络异常'}`);
    } else {
      toast.success(`已同步最新版本信息 v${res.latestVersion || res.currentVersion}`);
    }
  };

  const assets = releaseInfo?.assets || {};
  const releaseFallbackUrl = releaseInfo?.releaseUrl;
  const displayVersion = releaseInfo?.latestVersion || appVersion;

  return (
    <section
      id="download"
      className="py-20 px-4 relative bg-gradient-to-b from-transparent via-sky-50/80 dark:via-slate-900/80 to-transparent"
    >
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-xs font-bold border border-sky-200 dark:border-sky-800">
            <Sparkles className="w-3.5 h-3.5" />
            <span>全平台发布 · 当前版本 v{displayVersion}</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            多端体验与客户端矩阵
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            全面支持 Web（omnige.ai.studio）、PWA 桌面独立应用、Android APK，以及 Windows / Linux 桌面客户端。
          </p>
        </div>

        {/* Download Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Web & PWA Version */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-sky-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/30">
                <Globe className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">🌐 Web / PWA</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  即刻畅玩
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                托管于 AI Studio Publish（omnige.ai.studio），支持浏览器直开及一键安装为独立离线 PWA 应用。
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate('/chat')}
                className="w-full py-3 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-2xl font-bold text-xs shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
              >
                <span>免安装 · 立即进入</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <PWAInstallButton className="w-full rounded-2xl" compact />
            </div>
          </div>

          {/* Desktop Tauri V2 (Windows & Linux) */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-indigo-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white flex items-center justify-center shadow-lg">
                <Monitor className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">🖥️ Windows & Linux</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  Tauri V2
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                基于 Rust + Tauri V2 构建，体积轻巧、启动迅捷，原生提供 Windows (.exe) 与 Linux (.AppImage / .deb)。
              </p>
            </div>

            <div className="mt-6 space-y-2">
              {assets.exe || assets.appImage || assets.deb || releaseFallbackUrl ? (
                <>
                  {assets.exe && (
                    <button
                      type="button"
                      onClick={() => openLink(assets.exe!)}
                      className="w-full py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Windows 安装包 (.exe)</span>
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {assets.appImage && (
                      <button
                        type="button"
                        onClick={() => openLink(assets.appImage!)}
                        className="py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-[11px] transition flex items-center justify-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>.AppImage</span>
                      </button>
                    )}
                    {assets.deb && (
                      <button
                        type="button"
                        onClick={() => openLink(assets.deb!)}
                        className="py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-[11px] transition flex items-center justify-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>.deb</span>
                      </button>
                    )}
                  </div>
                  {!assets.exe && !assets.appImage && !assets.deb && releaseFallbackUrl && (
                    <button
                      type="button"
                      onClick={() => openLink(releaseFallbackUrl)}
                      className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>前往 GitHub Release 下载</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={refreshRelease}
                  disabled={loadingRelease}
                  className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingRelease ? 'animate-spin' : ''}`} />
                  <span>{loadingRelease ? '正在查询桌面端发布...' : '获取桌面端最新版本'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Android APK & PWA Guide */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-purple-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 text-white flex items-center justify-center shadow-lg shadow-purple-500/30">
                <Smartphone className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">📱 Android APK</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                  Capacitor
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                正式签名 Android Release APK，支持深度链接登录回跳与触控震动反馈；iOS 推荐使用 Safari PWA 安装。
              </p>
            </div>

            <div className="mt-6 space-y-2">
              {assets.apk || releaseFallbackUrl ? (
                <button
                  type="button"
                  onClick={() => openLink(assets.apk || releaseFallbackUrl!)}
                  className="w-full py-3 bg-gradient-to-r from-purple-500 to-pink-500 text-white rounded-2xl font-bold text-xs shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>{assets.apk ? '下载 Android 安装包 (.apk)' : '前往 Release 查看 APK'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={refreshRelease}
                  disabled={loadingRelease}
                  className="w-full py-2.5 bg-purple-600 text-white hover:bg-purple-700 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingRelease ? 'animate-spin' : ''}`} />
                  <span>{loadingRelease ? '正在检查 APK 发布...' : '检查 Android APK 更新'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPwaGuide(!showPwaGuide)}
                className="w-full py-2.5 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-1.5"
              >
                <PlusSquare className="w-4 h-4" />
                <span>{showPwaGuide ? '收起桌面添加教程' : '📱 PWA 添加至桌面教程'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* PWA Add to Homescreen Step-by-Step Drawer / Card */}
        {showPwaGuide && (
          <div className="p-6 bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl border border-purple-200 dark:border-purple-900 rounded-3xl space-y-4 shadow-xl animate-fadeIn">
            <h4 className="text-sm font-bold text-purple-800 dark:text-purple-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              <span>📱 如何将“万物阁”添加至手机桌面（独立 APP 体验）</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 space-y-2">
                <div className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <span>🍏 iOS (Safari 浏览器)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-500 dark:text-slate-400 leading-relaxed">
                  <li>在 Safari 浏览器中打开万物阁网站；</li>
                  <li>
                    点击底部工具栏中间的 <Share className="w-3.5 h-3.5 inline text-sky-500" />{' '}
                    <strong>【分享】</strong> 按钮；
                  </li>
                  <li>
                    向下滑动找到并点击 <PlusSquare className="w-3.5 h-3.5 inline text-sky-500" />{' '}
                    <strong>【添加到主屏幕】</strong>；
                  </li>
                  <li>确认名称“万物阁”后点击右上角【添加】即可！</li>
                </ol>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 space-y-2">
                <div className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <span>🤖 Android (Chrome / Edge)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-500 dark:text-slate-400 leading-relaxed">
                  <li>使用 Chrome 或 Edge 打开万物阁网页；</li>
                  <li>
                    点击右上角 <strong>【⋮ 三点菜单】</strong>；
                  </li>
                  <li>
                    选择 <strong>【安装应用】</strong> 或 <strong>【添加到主屏幕】</strong>；
                  </li>
                  <li>回到桌面，即可像普通 APP 一样独立打开畅玩！</li>
                </ol>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
