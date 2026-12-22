// client/src/components/common/WaveTransition.tsx
import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface WaveTransitionContextType {
  triggerWave: (onPeak?: () => void | Promise<void>, message?: string, subtext?: string) => void;
  isWaveActive: boolean;
}

const WaveTransitionContext = createContext<WaveTransitionContextType | undefined>(undefined);

export const useWaveTransition = () => {
  const context = useContext(WaveTransitionContext);
  if (!context) {
    throw new Error('useWaveTransition must be used within a WaveTransitionProvider');
  }
  return context;
};

export const WaveTransitionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isActive, setIsActive] = useState(false);
  const [message, setMessage] = useState('正在精心准备中...');
  const [subtext, setSubtext] = useState('万物阁 · 开启全新旅程 ✨');
  const [phase, setPhase] = useState<'rising' | 'covered' | 'receding'>('rising');
  const activeRef = useRef(false);

  const triggerWave = useCallback((onPeak?: () => void | Promise<void>, msg?: string, sub?: string) => {
    if (activeRef.current) return;
    activeRef.current = true;

    setMessage(msg || '正在精心准备中...');
    setSubtext(sub || '万物阁 · 开启全新旅程 ✨');
    setIsActive(true);
    setPhase('rising');

    // 第一阶段：400ms 浪花快速涌上占满全屏 (GPU 硬件加速)
    setTimeout(async () => {
      setPhase('covered');

      if (onPeak) {
        try {
          await onPeak();
        } catch (e) {
          console.error('Wave transition peak error:', e);
        }
      }

      // 第二阶段：在遮罩掩护下，等待 React 渲染/路由切换（200ms）
      setTimeout(() => {
        setPhase('receding');

        // 第三阶段：450ms 浪花平滑向顶部冲刷退出
        setTimeout(() => {
          setIsActive(false);
          activeRef.current = false;
        }, 450);
      }, 200);
    }, 400);
  }, []);

  return (
    <WaveTransitionContext.Provider value={{ triggerWave, isWaveActive: isActive }}>
      {children}

      <AnimatePresence>
        {isActive && (
          <div className="fixed inset-0 z-[999999] pointer-events-auto overflow-hidden select-none translate-gpu">
            {/* 全屏柔和深色暗化底图 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: phase === 'receding' ? 0 : 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: 'linear' }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-xl"
            />

            {/* 深色底部浪花基底 (潮水初涌) */}
            <motion.div
              initial={{ y: '100%' }}
              animate={{
                y: phase === 'rising' ? '0%' : phase === 'covered' ? '0%' : '-100%'
              }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              style={{ willChange: 'transform' }}
              className="absolute inset-0 w-full h-full bg-gradient-to-t from-indigo-950 via-slate-900 to-indigo-900 flex flex-col justify-between"
            >
              {/* 波涛顶边 */}
              <div className="w-full -mt-20 overflow-hidden leading-none rotate-180">
                <svg
                  className="relative block w-full h-24 text-indigo-950 fill-current opacity-90"
                  viewBox="0 0 1200 120"
                  preserveAspectRatio="none"
                >
                  <path d="M0,0 C150,90 350,-40 500,50 C650,140 900,10 1200,40 L1200,120 L0,120 Z" />
                </svg>
              </div>
            </motion.div>

            {/* 主浪花 (翡翠绿/青蓝发光波涛 - 错位快速冲刷全屏) */}
            <motion.div
              initial={{ y: '100%' }}
              animate={{
                y: phase === 'rising' ? '0%' : phase === 'covered' ? '0%' : '-100%'
              }}
              transition={{ duration: 0.48, delay: 0.03, ease: [0.22, 1, 0.36, 1] }}
              style={{ willChange: 'transform' }}
              className="absolute inset-0 w-full h-full bg-gradient-to-br from-teal-900/95 via-cyan-950/95 to-slate-950 flex flex-col items-center justify-center p-6"
            >
              {/* 顶部有机水波线 */}
              <div className="absolute top-0 left-0 w-full -translate-y-[95%] overflow-hidden leading-none">
                <svg
                  className="relative block w-full h-28 text-teal-900/95 fill-current"
                  viewBox="0 0 1200 120"
                  preserveAspectRatio="none"
                >
                  <path d="M0,30 C200,100 450,-10 700,60 C950,120 1100,10 1200,40 L1200,120 L0,120 Z" />
                </svg>
              </div>

              {/* 水汽与散落发光粒子 */}
              <div className="absolute inset-0 pointer-events-none opacity-70">
                {[...Array(12)].map((_, i) => (
                  <motion.div
                    key={i}
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{
                      scale: [0, 1.2, 0],
                      opacity: [0, 0.9, 0],
                      y: [-20, -100 - (i * 8)]
                    }}
                    transition={{
                      duration: 1.1,
                      repeat: Infinity,
                      delay: (i % 4) * 0.2
                    }}
                    className="absolute w-2.5 h-2.5 rounded-full bg-gradient-to-r from-teal-200 via-cyan-100 to-white blur-[1px] shadow-lg"
                    style={{
                      left: `${10 + (i * 8)}%`,
                      top: `${55 + (i % 3) * 10}%`
                    }}
                  />
                ))}
              </div>

              {/* 核心文案与发光徽章 */}
              <motion.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{
                  scale: phase === 'covered' ? 1.02 : 1,
                  opacity: 1
                }}
                exit={{ scale: 0.9, opacity: 0 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className="relative z-10 flex flex-col items-center text-center max-w-sm p-6 sm:p-8 rounded-3xl bg-white/10 border border-white/20 shadow-2xl backdrop-blur-2xl"
              >
                {/* 发光中心 Icon */}
                <div className="relative mb-4">
                  <div className="absolute inset-0 rounded-3xl bg-gradient-to-r from-cyan-400 via-teal-400 to-purple-500 blur-xl opacity-80 animate-pulse" />
                  <div className="relative w-16 h-16 sm:w-20 sm:h-20 bg-white/15 rounded-2xl border border-white/30 backdrop-blur-md flex items-center justify-center p-3 shadow-2xl">
                    <img src="/icons/favicon.svg" alt="万物阁" className="w-10 h-10 sm:w-12 sm:h-12 drop-shadow-md animate-bounce" />
                  </div>
                </div>

                <h3 className="text-xl sm:text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-200 via-white to-purple-200 mb-1.5">
                  {message}
                </h3>
                <p className="text-xs sm:text-sm text-cyan-100/75 mb-4 font-medium">{subtext}</p>

                {/* 极速进退进度条 */}
                <div className="w-44 h-1.5 bg-white/15 rounded-full overflow-hidden border border-white/10 relative">
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '0%' }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="h-full bg-gradient-to-r from-teal-300 via-cyan-200 to-purple-300 rounded-full"
                  />
                </div>
              </motion.div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </WaveTransitionContext.Provider>
  );
};

