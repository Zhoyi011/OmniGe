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
      src: '/screenshot/screenshot1.svg',
      fallbackSrc: '/screenshot/screenshot1.png',
      formatTags: ['SVG', 'PNG', 'JPEG']
    },
    {
      id: 'shot-2',
      title: '墨香阁独立创作站联动',
      tag: '独立旗舰站',
      description: '已全面升级为独立文学创作平台（moxiangge.ai.studio），专注沉浸式连载阅读与灵感共创。',
      src: '/screenshot/screenshot2.svg',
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
    <section id="showcase" className="py-20 px-4 relative bg-gradient-to-b from-transparent via-sky-50/50 dark:via-slate-900/50 to-transparent">
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Section Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-xs font-bold border border-sky-200">
            <Sparkles className="w-3.5 h-3.5" />
            <span>视觉盛宴 · 渐变浮现</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            全场景功能截图展台
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm max-w-xl mx-auto font-medium">
            向下滚动以见证渐变卡片平滑上升浮现，支持桌面与移动端渲染视图及多格式图源。
          </p>

          {/* Device Frame Toggle */}
          <div className="inline-flex bg-slate-200/80 dark:bg-slate-800 p-1 rounded-2xl border border-slate-300/60 dark:border-slate-700 mt-2">
            <button
              onClick={() => setDeviceMode('desktop')}
              className={`px-4 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 ${
                deviceMode === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>桌面视界</span>
            </button>
            <button
              onClick={() => setDeviceMode('mobile')}
              className={`px-4 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 ${
                deviceMode === 'mobile'
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>移动端视图</span>
            </button>
          </div>
        </div>

        {/* Screenshot Grid with Scroll Fade-in & Scale-up Effect */}
        <div className={`grid gap-8 ${deviceMode === 'desktop' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
          {screenshots.map((item, index) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 60, scale: 0.92 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, margin: '-50px' }}
              transition={{ duration: 0.5, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
              className="group relative bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl shadow-sky-500/5 hover:shadow-2xl hover:shadow-sky-500/15 transition-all duration-300 flex flex-col cursor-pointer"
              onClick={() => setSelectedImage(item)}
            >
              {/* Window Header Bar (Desktop Mode) */}
              {deviceMode === 'desktop' && (
                <div className="bg-slate-100/90 dark:bg-slate-800/90 px-4 py-2.5 border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate max-w-[200px]">
                    https://omnige.com/{item.id}
                  </span>
                  <div className="flex gap-1">
                    {item.formatTags.map(tag => (
                      <span key={tag} className="text-[9px] font-extrabold px-1.5 py-0.2 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Image Container */}
              <div className={`relative overflow-hidden bg-slate-950/5 dark:bg-slate-950/40 ${deviceMode === 'mobile' ? 'aspect-[9/16]' : 'aspect-[16/10]'}`}>
                {!imgErrors[item.id] ? (
                  <img
                    src={item.src}
                    alt={item.title}
                    onError={() => handleImageError(item.id)}
                    className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  /* Fallback vector container if image fails to render */
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-sky-100 to-indigo-100 dark:from-slate-800 dark:to-indigo-950">
                    <ImageIcon className="w-12 h-12 text-sky-500 mb-2 opacity-80" />
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">{item.title}</h4>
                    <span className="text-xs text-sky-600 dark:text-sky-400 mt-1 font-medium">{item.tag}</span>
                  </div>
                )}

                {/* Hover overlay */}
                <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                  <button className="px-4 py-2 bg-white/90 text-slate-800 rounded-xl text-xs font-bold shadow-lg flex items-center gap-1.5">
                    <Maximize2 className="w-3.5 h-3.5 text-sky-500" />
                    <span>放大查看高精截图</span>
                  </button>
                </div>
              </div>

              {/* Card Footer Info */}
              <div className="p-5 space-y-1.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300">
                      {item.tag}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">1080P HD</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-800 dark:text-white group-hover:text-sky-600 transition">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2 mt-1">
                    {item.description}
                  </p>
                  {item.id === 'shot-2' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openMoXiangGe();
                      }}
                      className="mt-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/25 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-bold border border-amber-200/70 dark:border-amber-700/40 transition cursor-pointer"
                    >
                      <span>前往墨香阁</span>
                      <ExternalLink className="w-3 h-3" />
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
            className="fixed inset-0 z-[9999] bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setSelectedImage(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-5xl w-full bg-white dark:bg-slate-900 border border-white/20 rounded-3xl overflow-hidden shadow-2xl"
            >
              <button
                onClick={() => setSelectedImage(null)}
                className="absolute top-4 right-4 z-10 w-9 h-9 bg-slate-900/60 text-white hover:bg-slate-900 rounded-full flex items-center justify-center transition"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="p-2 bg-slate-950 flex items-center justify-center max-h-[75vh]">
                <img
                  src={selectedImage.src}
                  alt={selectedImage.title}
                  className="max-h-[70vh] w-auto object-contain rounded-xl"
                />
              </div>

              <div className="p-6 bg-white dark:bg-slate-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-sky-600 dark:text-sky-400">{selectedImage.tag}</span>
                  <h3 className="text-xl font-bold text-slate-800 dark:text-white">{selectedImage.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{selectedImage.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedImage.id === 'shot-2' && (
                    <button
                      type="button"
                      onClick={() => openMoXiangGe()}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>前往墨香阁独立站</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedImage(null)}
                    className="px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition"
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
