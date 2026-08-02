// client/src/components/onboarding/DesktopOnboardingModal.tsx
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  User, BookOpen, Compass, MessageSquare, Sparkles, 
  ChevronRight, ChevronLeft, CheckCircle2, X, Command, Flame
} from 'lucide-react';

interface DesktopOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete?: () => void;
}

interface TourStep {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  badge: string;
  accentColor: string;
  bgGradient: string;
  highlights: { title: string; desc: string; icon: string }[];
  shortcutTip?: string;
  demoContent?: React.ReactNode;
}

export const DesktopOnboardingModal: React.FC<DesktopOnboardingModalProps> = ({
  isOpen,
  onClose,
  onComplete,
}) => {
  const [currentStep, setCurrentStep] = useState(0);

  const steps: TourStep[] = [
    {
      title: '🎭 角色神格管理 (Persona Center)',
      subtitle: '自由创建与无缝切换多维度角色身份，赋予独特人设与高光体验',
      icon: <User className="w-6 h-6 text-purple-400" />,
      badge: '角色主控',
      accentColor: 'from-purple-500 to-indigo-600',
      bgGradient: 'from-purple-900/30 via-indigo-900/20 to-gray-900',
      shortcutTip: '💡 桌面端快捷键：按下 Alt + S (Mac: Option + S) 即可召唤无缝角色卡快捷切换面板！',
      highlights: [
        {
          title: '多角色卡管理',
          desc: '支持为你创建的每个角色独立设置个性签名、对戏背景图、专属人设标签与立绘。',
          icon: '🎭'
        },
        {
          title: '守护勋章与装扮',
          desc: '为角色佩戴个性化头像框、情缘对戒以及千层名片框，展现尊贵守护身份。',
          icon: '👑'
        },
        {
          title: '经验与等级提升',
          desc: '在聊群中参与对戏或小说互动可提升角色经验与等级，解锁更多限定专属玩法。',
          icon: '⚡'
        }
      ]
    },
    {
      title: '📖 墨香阁 (Novel & Fanfiction)',
      subtitle: '角色扮演网文创作社群，与 AI 共创或发布剧情连载',
      icon: <BookOpen className="w-6 h-6 text-amber-400" />,
      badge: '网文发布',
      accentColor: 'from-amber-500 to-orange-600',
      bgGradient: 'from-amber-900/30 via-orange-900/20 to-gray-900',
      highlights: [
        {
          title: 'AI 协同小说连载',
          desc: '角色扮演玩家专属的网文创作平台，支持 AI 辅助撰写精彩大纲与章节高潮。',
          icon: '✍️'
        },
        {
          title: '角色同人与剧本',
          desc: '将聊群中的绝妙对戏整理并一键投稿至墨香阁，吸引全站读者点赞与投递鲜花。',
          icon: '📚'
        },
        {
          title: '作者工作台',
          desc: '完善的章节管理、评论互动与稿费打赏系统，让你的创作才华获得丰厚回报。',
          icon: '💰'
        }
      ]
    },
    {
      title: '🌌 天仪阁 (3D Cosmos Universe)',
      subtitle: '沉浸式 3D 星系空间，探索角色间交织的情缘与羁绊星图',
      icon: <Compass className="w-6 h-6 text-cyan-400" />,
      badge: '3D 宇宙观',
      accentColor: 'from-cyan-500 to-blue-600',
      bgGradient: 'from-cyan-900/30 via-blue-900/20 to-gray-900',
      highlights: [
        {
          title: '3D 星图可视化',
          desc: '借助 WebGL 渲染技术，在浩瀚的三维星海中观赏角色与亲密友人的羁绊星轨。',
          icon: '🌟'
        },
        {
          title: '自由相机视角',
          desc: '支持鼠标拖拽旋转、滚轮缩放，无死角探索世界观阵营与星系归属。',
          icon: '🪐'
        },
        {
          title: '羁绊能量矩阵',
          desc: '互动越深，角色在天仪阁中的星芒越发璀璨，激活星系联结共鸣特效。',
          icon: '✨'
        }
      ]
    },
    {
      title: '💬 沉浸式对戏与剧情演练',
      subtitle: '剧本化消息格式、AI 台词生成与动态角色互动',
      icon: <MessageSquare className="w-6 h-6 text-emerald-400" />,
      badge: '对戏引擎',
      accentColor: 'from-emerald-500 to-teal-600',
      bgGradient: 'from-emerald-900/30 via-teal-900/20 to-gray-900',
      highlights: [
        {
          title: '动作模式 (/me)',
          desc: '输入 /me 加上动作描写，即可渲染高质感的斜体剧本演绎框，展现张力十足的动作场景。',
          icon: '🎬'
        },
        {
          title: 'AI 灵感台词助手',
          desc: '点击输入框旁边的智力灯泡，让 AI 结合上文灵感生成最契合你角色的惊艳台词。',
          icon: '💡'
        },
        {
          title: '贴纸包与音乐点播',
          desc: '解锁丰富的角色专属 GIF 贴纸包，并在房间内共享背景音乐，营造极致沉浸氛围。',
          icon: '🎵'
        }
      ]
    }
  ];

  if (!isOpen) return null;

  const stepData = steps[currentStep];

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(prev => prev + 1);
    } else {
      onComplete?.();
      onClose();
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(prev => prev - 1);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          className="relative w-full max-w-3xl bg-gray-900/95 border border-gray-700/80 rounded-3xl shadow-2xl overflow-hidden text-white flex flex-col max-h-[90vh]"
        >
          {/* Top Header Bar */}
          <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between bg-gray-950/60 flex-shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-purple-600 flex items-center justify-center text-white shadow-md">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                  万物阁桌面大屏深度功能指南
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30">
                    Step {currentStep + 1} / {steps.length}
                  </span>
                </h3>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-white p-1.5 rounded-full hover:bg-gray-800 transition"
              title="关闭指南"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Modal Body */}
          <div className={`p-6 sm:p-8 flex-1 overflow-y-auto bg-gradient-to-b ${stepData.bgGradient}`}>
            <AnimatePresence mode="wait">
              <motion.div
                key={currentStep}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                {/* Title Section */}
                <div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-xs font-semibold mb-3">
                    {stepData.icon}
                    <span>{stepData.badge}</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white mb-2">
                    {stepData.title}
                  </h2>
                  <p className="text-sm sm:text-base text-gray-300 leading-relaxed">
                    {stepData.subtitle}
                  </p>
                </div>

                {/* Shortcut Tip banner if present */}
                {stepData.shortcutTip && (
                  <div className="p-3.5 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center gap-3 text-purple-200 text-xs sm:text-sm font-medium shadow-inner">
                    <Command className="w-5 h-5 text-purple-400 flex-shrink-0" />
                    <span>{stepData.shortcutTip}</span>
                  </div>
                )}

                {/* Highlights Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  {stepData.highlights.map((item, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, y: 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.1 }}
                      className="p-4 rounded-2xl bg-gray-800/60 border border-gray-700/60 hover:border-gray-600 transition flex flex-col justify-between"
                    >
                      <div>
                        <div className="text-2xl mb-2.5">{item.icon}</div>
                        <h4 className="text-sm font-bold text-gray-100 mb-1.5">{item.title}</h4>
                        <p className="text-xs text-gray-400 leading-relaxed">{item.desc}</p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Footer Controls */}
          <div className="px-6 py-4 border-t border-gray-800 bg-gray-950/80 flex items-center justify-between flex-shrink-0">
            {/* Step indicators */}
            <div className="flex items-center gap-2">
              {steps.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrentStep(i)}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    i === currentStep ? 'w-8 bg-blue-500' : 'w-2 bg-gray-700 hover:bg-gray-600'
                  }`}
                  title={`跳至第 ${i + 1} 步`}
                />
              ))}
            </div>

            {/* Buttons */}
            <div className="flex items-center gap-3">
              {currentStep > 0 && (
                <button
                  onClick={handleBack}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 hover:text-white bg-gray-800 hover:bg-gray-700 transition flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" /> 上一步
                </button>
              )}
              <button
                onClick={handleNext}
                className={`px-5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r ${stepData.accentColor} hover:opacity-90 transition shadow-lg flex items-center gap-1.5`}
              >
                {currentStep === steps.length - 1 ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> 开启体验
                  </>
                ) : (
                  <>
                    下一步 <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default DesktopOnboardingModal;
