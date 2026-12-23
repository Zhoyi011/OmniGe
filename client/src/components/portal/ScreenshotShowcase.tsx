// client/src/components/portal/ScreenshotShowcase.tsx

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Monitor, Smartphone, Maximize2, X, Sparkles, Image as ImageIcon, ExternalLink } from 'lucide-react';
import { openMoXiangGe } from '../../constants/externalLinks';

interface ScreenshotItem {
  id: string;
  title: string;
  tag: string;
  description: string;
  src: string;
  fallbackSrc?: string;
  formatTags: string[];
}

export const ScreenshotShowcase: React.FC = () => {
  const [deviceMode, setDeviceMode] = useState<'desktop' | 'mobile'>('desktop');
  const [selectedImage, setSelectedImage] = useState<ScreenshotItem | null>(null);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const screenshots: ScreenshotItem[] = [
    {
      id: 'shot-1',
      title: 'AI 智能角色聊天与即时倾诉',
      tag: '核心聊天室',
      description: '多重性格大模型驱动，极速响应，实时记录亲密度与心动记忆。',
      src: '/screenshot/screenshot1.png',
      fallbackSrc: '/screenshot/screenshot1.png',
      formatTags: ['SVG', 'PNG', 'JPEG']
    },
    {
      id: 'shot-2',
      title: '墨香阁独立创作站联动',
      tag: '独立旗舰站',
      description: '已全面升级为独立文学创作平台（moxiangge.ai.studio），专注沉浸式连载阅读与灵感共创。',
      src: '/screenshot/screenshot2.png',
      fallbackSrc: '/screenshot/screenshot2.png',
      formatTags: ['SVG', 'PNG']
    },
    {
      id: 'shot-3',
      title: '信封邮箱与时空传信',
      tag: '角色来信',
      description: '离线好感度事件触发，角色为你寄送信件与钻石福利礼包。',
      src: '/screenshot/screenshot3.svg',
      fallbackSrc: '/screenshot/screenshot3.png',
      formatTags: ['SVG', 'JPEG']
    },
    {
      id: 'shot-4',
      title: 'CP 专属小窝与教堂大厅',
      tag: '社交誓约',
      description: '与 AI 角色或契约伙伴共同建设浪漫小窝，解锁专属教堂大厅。',
      src: '/screenshot/screenshot4.svg',
      fallbackSrc: '/screenshot/screenshot4.png',
      formatTags: ['SVG', 'PNG', 'JPG']
    }
  ];

  const handleImageError = (id: string) => {
    setImgErrors(prev => ({ ...prev, [id]: true }));
  };

  return (
    <section id="showcase" className="py-16 sm:py-20 px-4 relative scroll-mt-24 bg-gradient-to-b from-transparent via-sky-50/40 dark:via-slate-900/40 to-transparent">
      <div className="max-w-6xl mx-auto space-y-10 sm:space-y-12">
        {/* Section Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400 tracking-wide">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>视觉盛宴 · 全景预览</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight [text-wrap:balance]">
            全场景功能截图展台
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm sm:text-base max-w-xl mx-auto font-medium leading-relaxed">
            支持桌面与移动端双视图切换，点击任意卡片可放大查看高清界面细节。
          </p>

          {/* Device Frame Toggle */}
          <div className="inline-flex bg-slate-200/75 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700 mt-2">
            <button
              type="button"
              onClick={() => setDeviceMode('desktop')}
              className={`min-h-[34px] px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                deviceMode === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span>桌面视界</span>
            </button>
            <button
              type="button"
              onClick={() => setDeviceMode('mobile')}
              className={`min-h-[34px] px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                deviceMode === 'mobile'
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>移动端视图</span>
            </button>
          </div>
        </div>

        {/* Screenshot Grid */}
        <div className={`grid gap-6 ${deviceMode === 'desktop' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
          {screenshots.map((item, index) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.4, delay: index * 0.06, ease: [0.16, 1, 0.3, 1] }}
              className="group relative bg-white/85 dark:bg-slate-900/85 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm hover:border-sky-300/80 dark:hover:border-sky-700/70 transition-all duration-200 flex flex-col cursor-pointer"
              onClick={() => setSelectedImage(item)}
            >
              {/* Window Header Bar (Desktop Mode) */}
              {deviceMode === 'desktop' && (
                <div className="bg-slate-100/90 dark:bg-slate-800/80 px-4 py-2.5 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate max-w-[220px]">
                    https://omnige.ai.studio/{item.id}
                  </span>
                  <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                    {item.formatTags.join(' / ')}
                  </span>
                </div>
              )}

              {/* Image Container */}
              <div className={`relative overflow-hidden bg-slate-100/60 dark:bg-slate-950/60 ${deviceMode === 'mobile' ? 'aspect-[9/16]' : 'aspect-[16/10]'}`}>
                {!imgErrors[item.id] ? (
                  <img
                    src={item.src}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    onError={() => handleImageError(item.id)}
                    className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-slate-800 dark:to-slate-900">
                    <ImageIcon className="w-10 h-10 text-sky-500 mb-2 opacity-80" />
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">{item.title}</h4>
                    <span className="text-xs text-sky-600 dark:text-sky-400 mt-1 font-medium">{item.tag}</span>
                  </div>
                )}

                {/* Hover overlay */}
                <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center backdrop-blur-[2px]">
                  <span className="px-4 py-2 bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold shadow-lg flex items-center gap-1.5">
                    <Maximize2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    <span>放大查看高精截图</span>
                  </span>
                </div>
              </div>

              {/* Card Footer Info */}
              <div className="p-5 sm:p-6 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                    <span className="font-semibold text-sky-600 dark:text-sky-400">{item.tag}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] tabular-nums">1080P HD</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2 mt-1.5">
                    {item.description}
                  </p>
                  {item.id === 'shot-2' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openMoXiangGe();
                      }}
                      className="mt-3 min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold border border-slate-900 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>前往墨香阁</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Lightbox Modal */}
      <AnimatePresence>
        {selectedImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setSelectedImage(null)}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-5xl w-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl overflow-hidden shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                aria-label="Close"
                className="absolute top-4 right-4 z-10 w-10 h-10 bg-slate-900/70 text-white hover:bg-slate-900 rounded-xl flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="p-2 bg-slate-950 flex items-center justify-center max-h-[75dvh]">
                <img
                  src={selectedImage.src}
                  alt={selectedImage.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[70dvh] w-auto object-contain rounded-2xl"
                />
              </div>

              <div className="p-6 bg-white dark:bg-slate-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold text-sky-600 dark:text-sky-400">{selectedImage.tag}</span>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{selectedImage.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{selectedImage.description}</p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {selectedImage.id === 'shot-2' && (
                    <button
                      type="button"
                      onClick={() => openMoXiangGe()}
                      className="min-h-[40px] px-4 py-2 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 hover:opacity-95 text-white text-xs font-semibold rounded-xl transition-all inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>前往墨香阁独立站</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedImage(null)}
                    className="min-h-[40px] px-5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
                  >
                    关闭预览
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
