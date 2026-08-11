// client/src/components/portal/DownloadArea.tsx

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Globe, Monitor, Smartphone, Download, CheckCircle, Sparkles, ArrowRight, Share, PlusSquare } from 'lucide-react';
import toast from 'react-hot-toast';

export const DownloadArea: React.FC = () => {
  const navigate = useNavigate();
  const [showPwaGuide, setShowPwaGuide] = useState(false);

  const handleWindowsClick = () => {
    toast('🚀 Windows 原生桌面版正处于高精内测中，敬请期待！', {
      icon: '💻',
      style: {
        borderRadius: '16px',
        background: '#0f172a',
        color: '#fff',
        fontSize: '13px'
      }
    });
  };

  return (
    <section id="download" className="py-20 px-4 relative bg-gradient-to-b from-transparent via-sky-50/80 dark:via-slate-900/80 to-transparent">
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-xs font-bold border border-sky-200">
            <Sparkles className="w-3.5 h-3.5" />
            <span>无缝跨端 · 随时随地</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            多端体验与客户端矩阵
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            选择最适合你的终端方式，随时与二次元 AI 角色建立心动陪伴。
          </p>
        </div>

        {/* Download Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Web Version */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-sky-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/30">
                <Globe className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">🌐 Web 网页完整版</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200">
                  即刻畅玩
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                无需下载任何安装包，使用 Chrome、Edge、Safari 或任何标准浏览器均可瞬间载入。
              </p>
            </div>

            <button
              onClick={() => navigate('/chat')}
              className="mt-6 w-full py-3 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white rounded-2xl font-bold text-xs shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
            >
              <span>免安装 · 立即体验</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Windows Desktop */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-amber-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white flex items-center justify-center shadow-lg">
                <Monitor className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">🖥️ Windows 客户端</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200">
                  🚀 研发中
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                支持系统托盘悬浮挂载、独立通知弹窗、键盘快捷唤醒与高清全屏剧场模式。
              </p>
            </div>

            <button
              onClick={handleWindowsClick}
              className="mt-6 w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-2"
            >
              <span>内测预约中 · 提醒我</span>
            </button>
          </div>

          {/* Android / PWA App */}
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl p-7 shadow-xl shadow-sky-500/5 hover:border-purple-300 transition-all duration-300 flex flex-col justify-between group">
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 text-white flex items-center justify-center shadow-lg shadow-purple-500/30">
                <Smartphone className="w-6 h-6" />
              </div>
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-slate-800 dark:text-white">📱 Android / PWA 移动版</h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200">
                  原生质感
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                完美支持 PWA 独立窗口添至桌面，离线缓存与 Capacitor 原生触控震动反馈。
              </p>
            </div>

            <div className="mt-6 space-y-2">
              <button
                onClick={() => setShowPwaGuide(!showPwaGuide)}
                className="w-full py-3 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-1.5"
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
                  <li>点击底部工具栏中间的 <Share className="w-3.5 h-3.5 inline text-sky-500" /> <strong>【分享】</strong> 按钮；</li>
                  <li>向下滑动找到并点击 <PlusSquare className="w-3.5 h-3.5 inline text-sky-500" /> <strong>【添加到主屏幕】</strong>；</li>
                  <li>确认名称“万物阁”后点击右上角【添加】即可！</li>
                </ol>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 space-y-2">
                <div className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <span>🤖 Android (Chrome / 微信 / 夸克)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-500 dark:text-slate-400 leading-relaxed">
                  <li>使用 Chrome 或手机系统自带浏览器打开网页；</li>
                  <li>点击右上角 <strong>【⋮ 三点菜单】</strong>；</li>
                  <li>选择 <strong>【安装应用】</strong> 或 <strong>【添加到主屏幕】</strong>；</li>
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
