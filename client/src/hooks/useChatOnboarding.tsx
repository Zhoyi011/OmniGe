// client/src/hooks/useChatOnboarding.tsx
// 万物阁 (OmniGe) — 三端统一 Onboarding 与 react-joyride 导览 Hook（从 ChatHome.tsx 拆出）

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { EventData, Step as JoyrideStep } from 'react-joyride';
import toast from 'react-hot-toast';
import { ONBOARDING_CROP_SCOPE, ONBOARDING_DRAFT_KEY } from '../components/onboarding/OnboardingModal';
import { userApi } from '../services/userApi';
import type { Room, User } from '../services/api';

export interface UseChatOnboardingOptions {
  isInitialized: boolean;
  isAuthenticated: boolean;
  loading: boolean;
  userInfo: User | null | undefined;
  uKey?: string;
  roomId?: string;
  selectedRoom: Room | null;
  showChatWindow: boolean;
  isMobile: boolean;
  isTablet: boolean;
  refreshUserInfo: () => Promise<unknown>;
  getDraft: <T>(key: string) => T | null;
  hasCropResult: (scope: string) => boolean;
  clearDraft: (key: string) => void;
}

export interface UseChatOnboardingResult {
  showOnboardingModal: boolean;
  setShowOnboardingModal: Dispatch<SetStateAction<boolean>>;
  runLobbyTour: boolean;
  runRoomTour: boolean;
  activeLobbySteps: JoyrideStep[];
  activeRoomSteps: JoyrideStep[];
  lobbyTourSteps: JoyrideStep[];
  roomTourSteps: JoyrideStep[];
  handleOnboardingClose: () => void;
  handleOnboardingComplete: () => Promise<void>;
  handleLobbyTourCallback: (data: EventData) => void;
  handleRoomTourCallback: (data: EventData) => void;
}

export function useChatOnboarding({
  isInitialized,
  isAuthenticated,
  loading,
  userInfo,
  uKey,
  roomId,
  selectedRoom,
  showChatWindow,
  isMobile,
  isTablet,
  refreshUserInfo,
  getDraft,
  hasCropResult,
  clearDraft,
}: UseChatOnboardingOptions): UseChatOnboardingResult {
  const [showOnboardingModal, setShowOnboardingModal] = useState<boolean>(() => {
    return (
      Boolean(getDraft<{ isOpen?: boolean }>(ONBOARDING_DRAFT_KEY)?.isOpen) ||
      hasCropResult(ONBOARDING_CROP_SCOPE)
    );
  });
  const onboardingTriggeredRef = useRef<string | null>(null);
  const [runLobbyTour, setRunLobbyTour] = useState(false);
  const [runRoomTour, setRunRoomTour] = useState(false);
  const [activeLobbySteps, setActiveLobbySteps] = useState<JoyrideStep[]>([]);
  const [activeRoomSteps, setActiveRoomSteps] = useState<JoyrideStep[]>([]);

  const viewportMode = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop';

  const filterVisibleJoyrideSteps = useCallback((steps: JoyrideStep[]): JoyrideStep[] => {
    if (typeof document === 'undefined') return steps;
    return steps.filter((step) => {
      if (!step.target || step.target === 'body' || typeof step.target !== 'string') {
        return true;
      }
      const el = document.querySelector(step.target) as HTMLElement | null;
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }, []);

  // 大厅引导步骤（严格适配手机 / 平板 / 电脑三端）
  const lobbyTourSteps: JoyrideStep[] = useMemo(() => {
    if (isMobile) {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
                欢迎来到万物阁手机版
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                接下来带您快速了解移动端的菜单入口、扫一扫加群以及底部切换栏。
              </p>
            </div>
          ),
          skipBeacon: true,
        },
        {
          target: '.tour-mobile-menu-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                顶部系统抽屉
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                点击此处可管理角色卡、好友、背包、墨香阁及系统设置。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-qr-scanner',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                万物阁扫一扫
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                支持摄像头实时扫码与相册识别，一键加入好友或公开语C群聊。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-mobile-tabs',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                底部核心导航栏
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                随时在【聊天大厅】、【动态广场】与【主页中心】之间一键切换。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                群聊、私聊与 AI 伙伴
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                在上方页签切换「群聊」或「私聊」（包含未明与自创 AI 伙伴），点击任意对话即可开演。
              </p>
            </div>
          ),
        },
      ];
    }

    if (isTablet) {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
                欢迎来到万物阁平板版
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                双栏布局兼顾沉浸阅读与高频对戏，先带您熟悉平板端核心控件。
              </p>
            </div>
          ),
          skipBeacon: true,
        },
        {
          target: '.tour-tablet-menu-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                侧滑多功能菜单
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                点击打开全功能抽屉，直达角色中心、墨香阁、商城与设置。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-tablet-persona-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                主控角色卡入口
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                随时查看并切换当前激活的角色身份，或在角色中心编辑人设与头像。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-qr-scanner',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                万物阁扫一扫
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                支持摄像头扫码、相册识图以及输入房间号/好友码快速直达。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'right',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                双栏对戏列表
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                左侧挑选群聊或私聊（含未明与自定义 AI 伙伴），右侧宽屏实时同步剧情。
              </p>
            </div>
          ),
        },
      ];
    }

    return [
      {
        target: 'body',
        placement: 'center',
        content: (
          <div className="text-left leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              欢迎来到万物阁桌面版
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-2">
              专门为桌面端对戏玩家打造的多栏协同工作台。
            </p>
            <p className="text-[11px] text-sky-700 dark:text-sky-300 font-medium bg-sky-50 dark:bg-sky-900/30 px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800/40">
              快捷键提示：随时按下 <code className="font-bold">Alt + S</code> (Mac: Option + S) 可快捷切换角色！
            </p>
          </div>
        ),
        skipBeacon: true,
      },
      {
        target: '.tour-desktop-sidebar',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              左侧全功能导航栏
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              快速访问聊天大厅、动态广场、角色中心、商城、墨香阁及系统设置。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-desktop-user-card',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              当前账号与主控角色
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              展示您的角色身份与等级，点击可前往角色中心或随时更换演绎身份。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-qr-scanner',
        placement: 'bottom',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              万物阁二维码中心
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              支持调用摄像头、相册选图及手动输入邀约码，轻松加好友或入群。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-room-list',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              群聊与私聊列表
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              切换「群聊」或「私聊」（含未明与自创 AI 伙伴），点击任意会话即可在右侧开启沉浸互动。
            </p>
          </div>
        ),
      },
    ];
  }, [isMobile, isTablet]);

  // 群内功能引导步骤
  const roomTourSteps: JoyrideStep[] = useMemo(
    () => [
      {
        target: 'body',
        placement: 'center',
        content: (
          <div className="text-left leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              进入角色扮演聊群
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              接下来为您介绍群内的核心对戏工具：顶栏管理、角色切换、AI 共演与动作描写。
            </p>
          </div>
        ),
        skipBeacon: true,
      },
      {
        target: '.tour-room-header',
        placement: 'bottom',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              聊群顶栏与设置入口
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              顶栏可搜索聊天记录、查看群成员、设置群内 AI 共演伙伴以及群聊配置。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-persona-btn',
        placement: 'top',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              自由切换发言角色
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              点击角色头像可在您名下的多张角色卡间无缝切换；输入条上方还能随时切换「角色说 / 本人说」。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-ai-suggest-btn',
        placement: 'top',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              灵感回复助手
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              结合上文与当前身份（角色说 / 本人说）一键生成自然回复；输入 @AI角色名 还能直接召唤群内 AI 伙伴接戏！
            </p>
          </div>
        ),
      },
      {
        target: '.tour-emoji-standard-btn',
        placement: 'top',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              表情与自定义贴纸
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              支持标准表情及在贴纸工坊裁剪制作的专属角色表情包。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-chat-input-container',
        placement: 'top',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              剧本输入与动作模式 (/me)
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              输入 <code>/me 动作描写...</code> 即可进入斜体剧本描写模式，也可直接 @ 群内成员或 AI 伙伴。
            </p>
          </div>
        ),
      },
    ],
    []
  );

  const startAdaptiveLobbyTour = useCallback(() => {
    const visible = filterVisibleJoyrideSteps(lobbyTourSteps);
    if (visible.length === 0) return;
    setActiveLobbySteps(visible);
    setRunRoomTour(false);
    setRunLobbyTour(true);
  }, [filterVisibleJoyrideSteps, lobbyTourSteps]);

  const startAdaptiveRoomTour = useCallback(() => {
    const visible = filterVisibleJoyrideSteps(roomTourSteps);
    if (visible.length === 0) return;
    setActiveRoomSteps(visible);
    setRunLobbyTour(false);
    setRunRoomTour(true);
  }, [filterVisibleJoyrideSteps, roomTourSteps]);

  // 0. 检查账号是否需要触发统一 Onboarding 弹窗（未完成引导不允许跳过）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || !userInfo || userInfo._id === 'guest') return;
    if (userInfo.onboarded === false) {
      onboardingTriggeredRef.current = userInfo._id;
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        setRunLobbyTour(false);
        setRunRoomTour(false);
        setShowOnboardingModal(true);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [isInitialized, isAuthenticated, userInfo]);

  // 1. 大厅/导航引导（仅在认证与数据就绪且 Onboarding 完成后触发）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || loading) return;
    if (showOnboardingModal) return;
    if (userInfo && userInfo.onboarded === false) return;
    if (!roomId && uKey && uKey !== 'guest') {
      const hasSeenLobby =
        userInfo?.isTourCompleted ||
        localStorage.getItem(`hasSeenLobbyTour_${uKey}`) ||
        localStorage.getItem('hasSeenLobbyTour');
      if (!hasSeenLobby) {
        localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenLobbyTour', 'true');
        const timer = setTimeout(() => {
          startAdaptiveLobbyTour();
        }, 900);
        return () => clearTimeout(timer);
      }
    }
  }, [
    isInitialized,
    isAuthenticated,
    loading,
    roomId,
    uKey,
    userInfo,
    showOnboardingModal,
    startAdaptiveLobbyTour,
  ]);

  // 2. 群内功能引导（当认证就绪且进入具体聊群时触发）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || loading) return;
    if (showOnboardingModal) return;
    if (userInfo && userInfo.onboarded === false) return;
    if (roomId && selectedRoom && uKey && uKey !== 'guest') {
      const hasSeenRoom =
        userInfo?.isTourCompleted ||
        localStorage.getItem(`hasSeenRoomTour_${uKey}`) ||
        localStorage.getItem('hasSeenRoomTour');
      if (!hasSeenRoom) {
        localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenRoomTour', 'true');
        localStorage.setItem('hasSeenChatTour', 'true');
        const timer = setTimeout(() => {
          startAdaptiveRoomTour();
        }, 1000);
        return () => clearTimeout(timer);
      }
    }
  }, [
    isInitialized,
    isAuthenticated,
    loading,
    roomId,
    selectedRoom,
    uKey,
    userInfo,
    showOnboardingModal,
    startAdaptiveRoomTour,
  ]);

  // 3. 监听三端「重温新手导览」自定义事件
  useEffect(() => {
    const handleReplayTour = () => {
      if (uKey && uKey !== 'guest') {
        localStorage.removeItem(`hasSeenLobbyTour_${uKey}`);
        localStorage.removeItem(`hasSeenRoomTour_${uKey}`);
      }
      localStorage.removeItem('hasSeenLobbyTour');
      localStorage.removeItem('hasSeenRoomTour');
      localStorage.removeItem('hasSeenChatTour');
      setShowOnboardingModal(false);
      setTimeout(() => {
        if (selectedRoom && (!isMobile || showChatWindow)) {
          startAdaptiveRoomTour();
        } else {
          startAdaptiveLobbyTour();
        }
      }, 150);
    };

    window.addEventListener('omnige:replay-tour', handleReplayTour);
    return () => window.removeEventListener('omnige:replay-tour', handleReplayTour);
  }, [uKey, selectedRoom, isMobile, showChatWindow, startAdaptiveLobbyTour, startAdaptiveRoomTour]);

  // 4. 视口尺寸跨断点切换时刷新 Joyride 目标步骤，防止定位错位
  const prevViewportModeRef = useRef(viewportMode);
  useEffect(() => {
    if (prevViewportModeRef.current === viewportMode) return;
    prevViewportModeRef.current = viewportMode;
    let cancelled = false;
    if (runLobbyTour) {
      queueMicrotask(() => {
        if (!cancelled) setRunLobbyTour(false);
      });
      const timer = setTimeout(() => startAdaptiveLobbyTour(), 220);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
    if (runRoomTour) {
      queueMicrotask(() => {
        if (!cancelled) setRunRoomTour(false);
      });
      const timer = setTimeout(() => startAdaptiveRoomTour(), 220);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
  }, [viewportMode, runLobbyTour, runRoomTour, startAdaptiveLobbyTour, startAdaptiveRoomTour]);

  const handleOnboardingClose = useCallback(() => {
    if (userInfo?.onboarded) {
      clearDraft(ONBOARDING_DRAFT_KEY);
      setShowOnboardingModal(false);
    }
  }, [userInfo?.onboarded, clearDraft]);

  const handleOnboardingComplete = useCallback(async () => {
    setShowOnboardingModal(false);
    await refreshUserInfo().catch(() => {});
    if (uKey && uKey !== 'guest') {
      localStorage.removeItem(`hasSeenLobbyTour_${uKey}`);
      localStorage.removeItem(`hasSeenRoomTour_${uKey}`);
    }
    localStorage.removeItem('hasSeenLobbyTour');
    localStorage.removeItem('hasSeenRoomTour');
    setTimeout(() => {
      if (selectedRoom && (!isMobile || showChatWindow)) {
        startAdaptiveRoomTour();
      } else {
        startAdaptiveLobbyTour();
      }
    }, 450);
  }, [
    refreshUserInfo,
    uKey,
    selectedRoom,
    isMobile,
    showChatWindow,
    startAdaptiveLobbyTour,
    startAdaptiveRoomTour,
  ]);

  const handleLobbyTourCallback = useCallback(
    (data: EventData) => {
      const { status, type, action } = data;
      if (
        status === 'finished' ||
        status === 'skipped' ||
        type === 'tour:end' ||
        action === 'skip' ||
        action === 'close'
      ) {
        setRunLobbyTour(false);
        if (uKey && uKey !== 'guest') {
          localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
        }
        localStorage.setItem('hasSeenLobbyTour', 'true');
        if (status === 'skipped' || action === 'skip') {
          userApi.updateProfile({ isTourCompleted: true }).catch(() => {});
        }
        if (status === 'finished') {
          toast.success('已完成大厅导览，点击任意群聊或 AI 伙伴开始吧');
        }
      }
    },
    [uKey]
  );

  const handleRoomTourCallback = useCallback(
    (data: EventData) => {
      const { status, type, action } = data;
      if (
        status === 'finished' ||
        status === 'skipped' ||
        type === 'tour:end' ||
        action === 'skip' ||
        action === 'close'
      ) {
        setRunRoomTour(false);
        if (uKey && uKey !== 'guest') {
          localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
        }
        localStorage.setItem('hasSeenRoomTour', 'true');
        localStorage.setItem('hasSeenChatTour', 'true');
        userApi.updateProfile({ isTourCompleted: true }).catch(() => {});
        if (status === 'finished') {
          toast.success('全套新手导览已完成，祝你玩得开心！');
        }
      }
    },
    [uKey]
  );

  return {
    showOnboardingModal,
    setShowOnboardingModal,
    runLobbyTour,
    runRoomTour,
    activeLobbySteps,
    activeRoomSteps,
    lobbyTourSteps,
    roomTourSteps,
    handleOnboardingClose,
    handleOnboardingComplete,
    handleLobbyTourCallback,
    handleRoomTourCallback,
  };
}
